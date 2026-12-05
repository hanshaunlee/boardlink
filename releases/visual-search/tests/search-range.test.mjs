import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSearchGrid,readSearchTime} from '../src/search-range.mjs';

test('accepts seconds, minutes and hours, rejects ambiguous time syntax',()=>{
  for (const [input,want] of [[' 210.5 ',210.5],['3:30.5',210.5],['1:04:05',3845]]) {
    assert.equal(readSearchTime(input),want);
  }
  for (const input of ['','1:9','0:60','1e3','1:02:60','-1']) assert.ok(Number.isNaN(readSearchTime(input)));
});
test('a local range recovers an appearance missed by the full-recording sample grid',()=>{
  const from=210.375,to=210.875,inside=t=>t>=from && t<to;
  const broad=makeSearchGrid(600);
  const focused=makeSearchGrid(600,{start:195,end:225});
  assert.equal(broad.times.length,481);
  assert.equal(broad.times.filter(inside).length,0);
  assert.equal(focused.times.filter(inside).length,4);
  assert.equal(focused.times[0],195);
  assert.equal(focused.times.at(-1),225);
});
