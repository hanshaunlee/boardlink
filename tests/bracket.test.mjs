import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startBracket, moveBracket, probeTime} from '../src/bracket.mjs';

test('24-second bracket narrows to half a second with six visible decisions', () => {
  let range = startBracket(2, 26);
  const editTime = 17.35;
  let choices = 0, at;
  while ((at = probeTime(range)) !== null) {
    range = moveBracket(range, at < editTime ? 'later' : 'earlier');
    choices++;
  }
  assert.equal(choices, 6);
  assert.ok(range.before < editTime && editTime <= range.after);
  assert.ok(range.after - range.before <= .5);
});

test('occlusion offers quarter frames while preserving both anchors; undo restores the prior probe', () => {
  const original = startBracket(2, 10);
  const left = moveBracket(original, 'blocked');
  const right = moveBracket(left, 'blocked');
  const none = moveBracket(right, 'blocked');
  assert.deepEqual([probeTime(original), probeTime(left), probeTime(right), probeTime(none)], [6, 4, 8, null]);
  assert.deepEqual([none.before, none.after], [2, 10]);
  assert.deepEqual(moveBracket(none, 'undo'), right);
});

test('replays the developer’s six judgments on the missed MIT zeros', () => {
  let range = startBracket(117.5, 123.5);
  const walkthrough = [
    [120.5, 'blocked'],
    [119, 'later'],
    [121.25, 'earlier'],
    [120.125, 'later'],
    [120.6875, 'blocked'],
    [120.40625, 'later'],
  ];
  for (const [expectedTime, choice] of walkthrough) {
    assert.equal(probeTime(range), expectedTime);
    range = moveBracket(range, choice);
  }
  assert.deepEqual([range.before, range.after], [120.40625, 121.25]);
});
