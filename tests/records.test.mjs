import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeChallenge, readChallenge, validatedSteps} from '../src/records.mjs';

const source = {key: 'a'.repeat(64), duration: 15, file: {name: 'Private workshop.mp4'}, transcript: 'Private caption'};
const step = {id: 'A', before: 2.5, after: 8, origin: 'manual', prompt: 'What changed?', notes: 'A row was added.'};

test('default challenge exports the question and anchors without explanation or source filename', () => {
  const card = makeChallenge(source, step, false, 'B');
  const encoded = JSON.stringify(card);
  assert.equal(encoded.includes('Private'), false);
  assert.equal(encoded.includes(step.notes), false);
  assert.deepEqual(readChallenge(JSON.parse(encoded), source), {...step, box: undefined, id: 'B', notes: ''});
});

test('a challenge can include reviewed text and refuses a different recording', () => {
  const card = makeChallenge(source, step, true, 'B');
  assert.equal(readChallenge(card, source).notes, step.notes);
  assert.throws(() => readChallenge(card, {...source, key: 'b'.repeat(64)}), /same original recording/);
});

test('session data is validated for bounds, finite duration, valid regions, and duplicate IDs', () => {
  const session = {version: 14, key: source.key, duration: source.duration, steps: [step]};
  assert.equal(validatedSteps(session, source)[0].notes, step.notes);
  assert.throws(() => validatedSteps({...session, duration: null}, source), /different recording/);
  assert.throws(() => validatedSteps({...session, steps: [step, step]}, source), /Duplicate/);
  assert.throws(() => validatedSteps({...session, steps: [{...step, box: [.9, .9, .1, 1]}]}, source), /region/);
  assert.throws(() => validatedSteps({...session, steps: [{...step, after: 18}]}, source), /Invalid/);
});
