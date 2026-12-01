import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evidenceClasses,evidenceExample} from '../training/scenes.mjs';
import {predictEvidence,refineEvidence} from '../src/evidence.mjs';
import {checkMath} from '../src/math.mjs';

test('exported trained weights reproduce the frozen generated test score and confusion matrix',()=>{
  const expected=JSON.parse(readFileSync(new URL('../training/metrics.json',import.meta.url))).test;
  const matrix=Array.from({length:4},()=>Array(4).fill(0));
  for(let seed=1020;seed<1120;seed++)for(const cls of evidenceClasses){
    const row=evidenceExample(seed,cls,'test');
    const scores=Object.values(predictEvidence(row.features));
    assert.ok(Math.abs(scores.reduce((a,b)=>a+b,0)-1)<1e-9);
    matrix[row.label][scores.indexOf(Math.max(...scores))]++;
  }
  assert.deepEqual(matrix,expected.confusion);
});

const hit={before:2,after:6,earlierShift:[0,0,1],laterShift:[0,0,1]};
test('refinement narrows a bracket without forcing partial frames into either state',async()=>{
  const result=await refineEvidence(hit,async time=>({time,
    state:time<4?'earlier':time>=5?'matches':'occluded'}));
  assert.equal(result.hit.before,3.5);
  assert.equal(result.hit.after,5);
  assert.ok(result.probes.length<=6);
});
test('refinement withholds an interval if a new observation contradicts the state order',async()=>{
  const result=await refineEvidence(hit,async time=>({time,state:time<=4?'matches':'earlier'}));
  assert.equal(result.hit,null);
});
test('refinement withholds an interval on scene mismatch',async()=>{
  const result=await refineEvidence(hit,async time=>({time,state:'unaligned'}));
  assert.equal(result.hit,null);
});
test('exact row combination preserves the right-hand side',()=>{
  assert.match(checkMath('row','2,1,5;1,-1,4','3,0,9'),/\(1\) × row 1 \+ \(1\) × row 2/);
  assert.match(checkMath('row','2,1,5;1,-1,4','3,0,8'),/Outside the row span/);
});
test('row witnesses handle rational and dependent inputs without floating point',()=>{
  assert.match(checkMath('row','2,0,4;4,0,8;0,3,9','1,1,5'),/\(1\/2\) × row 1 \+ \(1\/3\) × row 3/);
  assert.match(checkMath('row','0,0,0;0,0,0','0,0,0'),/coefficients can be zero/);
  assert.throws(()=>checkMath('row','2,1,5;1,-1','3,0,9'),/same number/);
});
