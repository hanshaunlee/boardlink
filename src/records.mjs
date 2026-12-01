function recordingMatches(value, source) {
  return [14, 15, 16].includes(value?.version) && /^[a-f0-9]{64}$/.test(value.key) && value.key === source.key
    && Number.isFinite(value.duration) && Math.abs(value.duration - source.duration) <= .25;
}

function validateStep(item, duration) {
  if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 80 ||
    !Number.isFinite(item.before) || !Number.isFinite(item.after) || item.before < 0 ||
    item.after <= item.before || item.after > duration || !['manual', 'scan', 'trace', 'review'].includes(item.origin) ||
    typeof item.prompt !== 'string' || item.prompt.length > 180 ||
    typeof item.notes !== 'string' || item.notes.length > 2000) throw new Error('Invalid step.');
  for (const box of [item.box, item.beforeBox, item.afterBox]) {
    if (box !== undefined && (!Array.isArray(box) || box.length !== 4 ||
      !box.every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
      box[0] >= box[2] || box[1] >= box[3])) throw new Error('Invalid step region.');
  }
  const {id, before, after, origin, box, beforeBox, afterBox, prompt, notes} = item;
  return {id, before, after, origin, box, ...(beforeBox && {beforeBox}), ...(afterBox && {afterBox}), prompt, notes};
}

export function validatedSteps(value, source) {
  if (!recordingMatches(value, source)) throw new Error('That session belongs to a different recording or version.');
  if (!Array.isArray(value.steps) || value.steps.length > 2000) throw new Error('Invalid session steps.');
  const steps = value.steps.map(item => validateStep(item, source.duration));
  if (new Set(steps.map(step => step.id)).size !== steps.length) throw new Error('Duplicate session steps.');
  return steps;
}

export function makeChallenge(source, step, includeNotes, id) {
  const {before, after, origin, box, beforeBox, afterBox} = step;
  const prompt = step.prompt.trim() || 'What changed between these two frames?';
  return {
    version: 16, kind: 'boardlink-challenge', key: source.key, duration: source.duration,
    step: {id, before, after, origin, box, beforeBox, afterBox, prompt, notes: includeNotes ? step.notes : ''},
  };
}

export function readChallenge(value, source = null) {
  if (value?.kind !== 'boardlink-challenge' || ![14, 15, 16].includes(value.version) ||
    !/^[a-f0-9]{64}$/.test(value.key) || !Number.isFinite(value.duration) || value.duration <= 0) {
    throw new Error('Choose a Boardlink challenge file.');
  }
  if (source && !recordingMatches(value, source)) throw new Error('Open the same original recording to view this challenge.');
  return validateStep(value.step, source?.duration ?? value.duration);
}
