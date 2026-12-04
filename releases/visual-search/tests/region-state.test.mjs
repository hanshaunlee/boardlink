import {test} from 'node:test';
import assert from 'node:assert/strict';
import {regionReference, regionObservation, corroborateRegionPair} from '../src/region-state.mjs';
import {appearanceBracket} from '../src/trace.mjs';

function simulated(time, state, background = 20) {
  const width = 64, height = 48;
  const bytes = new Uint8Array(width * height * 4).fill(background);
  for (let y=16; y<28; y++) {
    for (let x=20; x<36; x++) {
      bytes.set(state, (y*width+x)*4);
    }
  }
  return {time,width,height,bytes};
}

const red = [110,30,30,255], green = [30,70,30,255], blue = [30,30,120,255];
const box = [20/64,16/48,36/64,28/48];

function trace(states) {
  const reference = regionReference(simulated(3,green),box);
  const rows = states.map((state,i) => regionObservation(reference,simulated(i/2,state)));
  return corroborateRegionPair(reference,rows,appearanceBracket(rows));
}
test('finds a persistent selected color change in the same context', () => {
  const pair = trace([red,red,red,green,green,green]);
  assert.equal(pair.before,1);
  assert.equal(pair.after,1.5);
});

test('declines a moving obstruction instead of treating two different earlier colors as agreement', () => {
  assert.equal(trace([green,red,blue,green,green,green]), null);
});

test('rejects context change and a one-frame flash', () => {
  const reference = regionReference(simulated(3,green),box);
  assert.equal(regionObservation(reference,simulated(1,red,150)).state,'unaligned');
  assert.equal(trace([green,red,green,green,green]),null);
});
