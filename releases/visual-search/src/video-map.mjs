// Equal spacing covers the whole source with a bounded decode budget.
export function sampleTimes(duration) {
  const end = Math.max(0, duration - .05);
  const count = Math.min(181, Math.max(2, Math.ceil(end / .65) + 1));
  return end ? Array.from({length: count}, (_, i) => i * end / (count - 1)) : [0];
}

export function frameSignature(pixels, width, height) {
  const bins = new Float32Array(64);
  const tiles = new Float32Array(48);
  const counts = new Uint32Array(16);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = (y * width + x) * 4;
      const tile = Math.floor(y * 4 / height) * 4 + Math.floor(x * 4 / width);
      const r = pixels[pixel], g = pixels[pixel + 1], b = pixels[pixel + 2];
      bins[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]++;
      counts[tile]++;
      tiles[tile * 3] += r;
      tiles[tile * 3 + 1] += g;
      tiles[tile * 3 + 2] += b;
    }
  }
  for (let i = 0; i < bins.length; i++) bins[i] /= width * height;
  for (let i = 0; i < tiles.length; i++) tiles[i] /= Math.max(1, counts[Math.floor(i / 3)]) * 255;
  return {bins, tiles};
}

function distance(a, b) {
  const color = a.bins.reduce((sum, value, i) => sum + Math.abs(value - b.bins[i]), 0) / 2;
  const layout = a.tiles.reduce((sum, value, i) => sum + Math.abs(value - b.tiles[i]), 0) / a.tiles.length;
  return {layout, score: .45 * color + .55 * layout};
}

export function findVisualChanges(frames) {
  const candidates = [];
  for (let i = 1; i < frames.length - 1; i++) {
    const previous = frames[i - 1], current = frames[i], next = frames[i + 1];
    const change = distance(previous, current);
    if (change.layout < .09 || change.score < .24) continue;
    // A flash returns to the earlier appearance rather than persisting.
    if (distance(previous, next).score < change.score * .55) continue;
    // Avoid reporting the other side of a one-sample flash as another cut.
    if (i > 1 && distance(frames[i - 2], current).score < change.score * .55) continue;
    candidates.push({time:current.time, kind:'change', score:change.score, previous, current});
  }
  const selected = [];
  for (const item of candidates.sort((a,b) => b.score - a.score)) {
    if (selected.every(other => Math.abs(other.time - item.time) >= 2)) selected.push(item);
    if (selected.length === 16) break;
  }
  return selected.sort((a,b) => a.time - b.time);
}

export function videoChapters(duration) {
  const count = Math.min(12, Math.max(duration >= 8 ? 2 : 1, Math.ceil(duration / 30)));
  return Array.from({length:count}, (_, i) => ({
    time: duration * i / count, end: duration * (i + 1) / count, kind:'chapter'
  }));
}

export async function refineVisualChange(change, inspect) {
  const {previous, current} = change;
  let start = previous.time, end = current.time;
  for (let step = 0; step < 5 && end - start > .2; step++) {
    const time = (start + end) / 2;
    const frame = await inspect(time);
    const toPrevious = distance(frame, previous).score;
    const toCurrent = distance(frame, current).score;
    // Avoid refining a candidate across an ambiguous blend or continuous move.
    if (Math.abs(toPrevious - toCurrent) < .04) break;
    if (toPrevious < toCurrent) start = time;
    else end = time;
  }
  return {...change, time:end};
}
