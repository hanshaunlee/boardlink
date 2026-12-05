import test from 'node:test';
import assert from 'node:assert/strict';
import {pairSequence} from '../src/sequence.mjs';

const hit=(time,score=1)=>({time,score,box:[0,0,1,1]});
test('ignores repeated second images before the first anchor',()=>{
  const matches=pairSequence([hit(10)], [hit(3),hit(12),hit(20)],{max:5});
  assert.deepEqual(matches.map(item=>[item.earlier.time,item.time]),[[10,12]]);
});
test('does not reuse one simultaneous hit and expires out-of-window anchors',()=>{
  const matches=pairSequence([hit(0),hit(6,.9),hit(9,.8)],
    [hit(6),hit(6.125),hit(6.25),hit(10),hit(15)],{max:5});
  assert.deepEqual(matches.map(item=>[item.earlier.time,item.time]),[[6,6.25],[6,10]]);
});
