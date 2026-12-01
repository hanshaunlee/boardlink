import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inkFrame, EditScan} from '../src/detector.mjs';
import {scanNeutralAblation} from '../src/baseline.mjs';

function sequence({paper = [235, 213, 112], ink = [89, 82, 33], event = 'write', diagonal = false} = {}) {
  const width = 160, height = 100;
  return Array.from({length: 30}, (_, index) => {
    const time = index / 2;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const put = (x, y, c) => rgba.set([...c, 255], (y * width + x) * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let color = paper;
        if (event === 'cut' && time >= 6) color = [92, 104, 123];
        const on = x > 39 && x < 68 && (diagonal ? Math.abs(y - (x - 13)) < 2 : y >= 40 && y < 43);
        if (on && (event === 'erase' ? time < 6 : event === 'write' && time >= 6)) color = ink;
        if (event === 'point' && time >= 5.5 && time < 6.5 && on) color = ink;
        if (event === 'occlusion' && time >= 6 && time < 10 && x > 31 && x < 104 && y > 24 && y < 73) color = ink;
        put(x, y, color);
      }
    }
    return {time, width, height, rgba};
  });
}

function scan(frames) {
  const scan = new EditScan();
  for (const {rgba, width, height, time} of frames) scan.push({...inkFrame(rgba, width, height), time});
  return scan.results();
}

test('chromatic ink can be eliminated entirely by the frozen neutral gate', () => {
  const frames = sequence();
  assert.equal(scanNeutralAblation(frames).length, 0);
  const edits = scan(frames);
  assert.equal(edits.length, 1);
  assert.ok(Math.abs(edits[0].time - 6) <= 1);
  assert.equal(edits[0].kind, 'added ink');
});

test('neutral pen on white paper works with either gate', () => {
  const frames = sequence({paper: [242, 242, 242], ink: [38, 38, 38]});
  assert.equal(scanNeutralAblation(frames).length, 1);
  assert.equal(scan(frames).length, 1);
});

test('erasure yields a before/after pair with the ink in the before frame', () => {
  const [edit, extra] = scan(sequence({event: 'erase', diagonal: true}));
  assert.equal(extra, undefined);
  assert.equal(edit.kind, 'removed ink');
  assert.ok(edit.before < 6 && edit.after >= 6);
});

for (const event of ['point', 'occlusion', 'cut', 'still']) {
  test(`rejects the ${event} control with both gates`, () => {
    const frames = sequence({event});
    assert.deepEqual(scanNeutralAblation(frames), []);
    assert.deepEqual(scan(frames), []);
  });
}

test('light chalk can be added on a dark surface', () => {
  const [edit, extra] = scan(sequence({paper: [34, 62, 49], ink: [224, 223, 194], diagonal: true}));
  assert.equal(extra, undefined);
  assert.equal(edit.kind, 'added ink');
});
