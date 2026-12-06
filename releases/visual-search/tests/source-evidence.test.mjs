import assert from 'node:assert/strict';
import {test} from 'node:test';
import {findSourceEvidence} from '../src/source-evidence.mjs';

test('pairs related technical cues and keeps the quoted source unchanged',()=>{
  const cues=[
    {a:0,b:3,line:'Start with the matrix.'},
    {a:12,b:15,line:'We divide both sides by x.'},
    {a:15,b:19,line:'That is valid here because x is nonzero.'},
    {a:67,b:71,line:'The denominator in the separate example is a constant.'}
  ];
  const items=findSourceEvidence({cues},'What assumption allows dividing by non-zero x?');
  assert.ok(items.length>0);
  assert.ok(items[0].start>=12&&items[0].end<=19);
  for(const item of items)
    assert.equal(item.text,cues.find(cue=>cue.a===item.start).line);
  assert.equal(findSourceEvidence({cues},'Where are the orbital angular momenta mentioned?').length,0);
});

test('keeps explicit numbers and source rectangles in visual evidence',()=>{
  const exact=[.5,.3,.57,.36], number=[.58,.3,.65,.36];
  const line=(value,confidence=.98)=>({text:'Cutoff '+value,words:['cutoff',value],confidence,
    box:[.5,.3,.65,.36],wordBoxes:[exact,number]});
  const samples=[
    {time:1,lines:[line('52')]},
    {time:9,lines:[line('25')]},
    {time:10,lines:[line('25')]},
    {time:16,lines:[line('25',.2)]}
  ];
  const found=findSourceEvidence({samples},'Where is cutoff 25?');
  assert.equal(found.length,1);
  assert.equal(found[0].start,9);
  assert.equal(found[0].kind,'screen');
  assert.deepEqual(found[0].focusBoxes,[exact,number]);
  assert.deepEqual(findSourceEvidence({samples},'Where is cutoff 2.5?'),[]);
});
