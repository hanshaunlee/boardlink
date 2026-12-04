const minimum = .5;
const fractions = [.5, .25, .75];

export function startBracket(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after) || before < 0 || after - before <= minimum) {
    throw new Error('Choose a before and after frame at least half a second apart.');
  }
  return {before, after, index: 0, history: []};
}

export function probeTime(bracket) {
  if (bracket.after - bracket.before <= minimum || bracket.index >= fractions.length) return null;
  return bracket.before + (bracket.after - bracket.before) * fractions[bracket.index];
}

export function moveBracket(bracket, action) {
  const at = probeTime(bracket);
  if (action === 'undo') {
    const previous = bracket.history.at(-1);
    return previous ? {...previous, history: bracket.history.slice(0, -1)} : bracket;
  }
  if (at === null) return bracket;
  const {before, after, index, history} = bracket;
  const prior = [...history, {before, after, index}];
  if (action === 'blocked') return {...bracket, index: index + 1, history: prior};
  if (action === 'later') return {before: at, after, index: 0, history: prior};
  if (action === 'earlier') return {before, after: at, index: 0, history: prior};
  throw new Error('Unrecognized frame choice.');
}
