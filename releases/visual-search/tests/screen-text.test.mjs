import assert from 'node:assert/strict';
import test from 'node:test';
import {findScreenText,screenWords,parseScreenText,trackNearbyNumbers,screenScanPlan,resolveVisibleValueTransitions,readCaptionWindowsFirst} from '../src/screen-text.mjs';
test('joins adjacent OCR samples, recovers a one-character error and retains strict short words',()=>{
  const line=(text,confidence=1)=>({text,words:screenWords(text),box:[0,.1,.5,.2],confidence});
  const samples=[{time:0,lines:[line('Observed TotaI')]},{time:2.5,lines:[line('Observed Total')]},
    {time:5,lines:[line('New result')]},{time:7.5,lines:[line('Observed Total')]},
    {time:10,lines:[line('LP relaxation')]}];
  const hits=findScreenText(samples,'observed total',2.5);
  assert.deepEqual(hits.map(hit=>[hit.start,hit.end,hit.peak.time]),[[0,2.5,2.5],[7.5,7.5,7.5]]);
  assert.equal(findScreenText(samples,'NP relaxation',2.5).length,0);
});
test('uses top-left source coordinates and ignores unusable boxes',()=>{
  const sample={blocks:[{paragraphs:[{lines:[
    {text:'Hello 23',bbox:{x0:10,y0:5,x1:50,y1:15},confidence:91},
    {text:'Bad box',bbox:{x0:80,y0:15,x1:71,y1:20},confidence:86}
  ]}]}]};
  assert.deepEqual(parseScreenText(sample,100,50),[
    {text:'Hello 23',words:['hello','23'],box:[.1,.1,.5,.3],confidence:.91}
  ]);
});

test('highlights the exact words and preserves decimal and operator distinctions',()=>{
  const text='Observed total is 9.2';
  const words=['Observed','total','is','9.2'].map((text,i)=>({text,bbox:{x0:i*20,y0:10,x1:i*20+16,y1:20}}));
  const data={blocks:[{paragraphs:[{lines:[{text,words,bbox:{x0:0,y0:10,x1:80,y1:20},confidence:98}]}]}]};
  const samples=[{time:8,lines:parseScreenText(data,100,100)}];
  const [{peak}]=findScreenText(samples,'observed total',2.5);
  assert.deepEqual(peak.focusBoxes,[[0,.1,.16,.2],[.2,.1,.36,.2]]);
  assert.deepEqual(peak.box,[0,.1,.36,.2]);
  assert.equal(findScreenText(samples,'9.3',2.5).length,0);
  assert.equal(findScreenText(samples,'9 2',2.5).length,0);
  assert.deepEqual(screenWords('x − 1 ≤ 10'),['x','-','1','<=','10']);
});


test('tracks a repeated value only at the selected label and preserves the change boundaries',()=>{
  const label=(x)=>({text:'Observed total',words:['observed','total'],
    wordBoxes:[[x,.4,x+.07,.45],[x+.08,.4,x+.13,.45]],box:[x,.4,x+.13,.45],confidence:.99});
  const number=(text,x,y)=>({text,words:screenWords(text),box:[x,y,x+.08,y+.04],confidence:.98});
  const samples=['$30','$30','$88','$23','$23'].map((value,time)=>({time,
    lines:[label(.1),number('$100',.1,.3),number(value,.1,.49),label(.6),number('$99',.6,.49)]}));
  const anchor=findScreenText(samples,'Observed total',1)[0].peak;
  const runs=trackNearbyNumbers(samples,'Observed total',anchor,1);
  assert.deepEqual(runs.map(({value,first,last})=>[value,first.time,last.time]),[['$30',0,1],['$23',3,4]]);
  const ambiguous=samples.map(frame=>({...frame,lines:[...frame.lines,number('$15',.1,.496)]}));
  assert.deepEqual(trackNearbyNumbers(ambiguous,'Observed total',anchor,1),[]);
});


test('a nearby scan samples the paused frame first and keeps crop positions in full-frame coordinates',()=>{
  assert.deepEqual(screenScanPlan(10,1),{step:.5,times:[1,.5,1.5,0,2,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7]});
  assert.deepEqual(screenScanPlan(15),{step:2.5,times:[0,2.5,5,7.5,10,12.5]});
  const sentence={text:'Total',bbox:{x0:0,y0:0,x1:50,y1:25},confidence:99,words:[
    {text:'Total',bbox:{x0:0,y0:0,x1:50,y1:25}}
  ]};
  const sample={blocks:[{paragraphs:[{lines:[sentence]}]}]};
  const [line]=parseScreenText(sample,100,50,[.25,.25,.75,.75]);
  assert.deepEqual(line.box,[.25,.25,.5,.5]);
  assert.deepEqual(line.wordBoxes,[[.25,.25,.5,.5]]);
});

test('a value-change query keeps duplicate labels independent and rejects missing or reversed states',()=>{
  const label=x=>({text:'Observed total',words:['observed','total'],box:[x,.35,x+.15,.40],
    confidence:.99,wordBoxes:[[x,.35,x+.08,.40],[x+.09,.35,x+.15,.40]]});
  const number=(text,x)=>({text,words:screenWords(text),box:[x,.42,x+.07,.46],confidence:.99});
  const pair=(earlier,later)=>[label(.12),number(earlier,.12),label(.54),number(later,.54)];
  const samples=[pair('$30','$11'),pair('$30','$11'),pair('$23','$14'),pair('$23','$14')]
    .map((lines,time)=>({time,lines}));
  const changes=resolveVisibleValueTransitions(samples,'When did observed total change?',1);
  assert.equal(changes.hits.length,2);
  assert.deepEqual(changes.choices.map(choice=>[choice.earlier,choice.later,choice.before.time,choice.after.time]),
    [['$30','$23',1,2],['$11','$14',1,2]]);
  const count=query=>resolveVisibleValueTransitions(samples,query,1).choices.length;
  assert.equal(count('When did “observed total” change from $11 to $14?'),1);
  assert.equal(count('When did observed total change from $23 to $30?'),0);
  assert.equal(count('When did expected total change?'),0);
  const gapped=samples.map(frame=>({...frame,time:frame.time+(frame.time>=2?5:0)}));
  assert.equal(resolveVisibleValueTransitions(gapped,'When did observed total change?',1).choices.length,0);
});

test('a source text query retains distinctions in common mathematical notation',()=>{
  assert.deepEqual(screenWords('x² ≠ (a/b) × √c'),['x','^','2','!=','(','a','/','b',')','*','√','c']);
  assert.notDeepEqual(screenWords('a/b'),screenWords('a*b'));
  assert.notDeepEqual(screenWords('v₁'),screenWords('v'));
});

test('long text scans read across the timeline before filling the same sample grid',()=>{
  const {times,step}=screenScanPlan(160);
  assert.equal(step,2.5);
  assert.deepEqual(times.slice(0,5),[0,157.5,77.5,37.5,117.5]);
  assert.deepEqual([...times].sort((a,b)=>a-b),Array.from({length:64},(_,i)=>i*2.5));
});

test('matching captions change the reading order while retaining every sampled timestamp',()=>{
  const plan=screenScanPlan(160);
  const early=readCaptionWindowsFirst(plan.times,[{start:99,end:108}]);
  assert.equal(early[0],102.5);
  assert.equal(early.length,new Set(early).size);
  assert.deepEqual([...early].sort((a,b)=>a-b),[...plan.times].sort((a,b)=>a-b));
  const quiet=readCaptionWindowsFirst(plan.times,[]);
  assert.deepEqual(quiet,plan.times);
});
