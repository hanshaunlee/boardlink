import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSearchGrid,readSearchTime,captionSearchWindows,captionSearchGrid} from '../src/search-range.mjs';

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

test('limits the same image matcher to caption windows and skips the gaps',()=>{
  const cues=[{a:10,b:12,line:'Here is the second pivot.'},{a:16,b:17,line:'Second pivot!'},
    {a:108,b:110,line:'Set the second pivot to one.'},{a:150,b:152,line:'Second pivoting.'}];
  const windows=captionSearchWindows(cues,'SECOND PIVOT',7,110);
  assert.deepEqual(windows,[{start:7,end:21},{start:104,end:110}]);
  const {times,step}=captionSearchGrid(120,windows,false);
  assert.equal(step,.125);
  assert.equal(times[0],7);
  assert.equal(times.at(-1),110);
  assert.ok(times.every(time=>time<=21 || time>=104));
});
