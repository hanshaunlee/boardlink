import assert from 'node:assert/strict';
import test from 'node:test';
import {findScreenText,screenWords,parseScreenText} from '../src/screen-text.mjs';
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
