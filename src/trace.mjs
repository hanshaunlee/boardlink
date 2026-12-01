import {inkFrame} from './detector.mjs';

// Trace a reference region through already recorded frames. Geometry and visibility
// are separate from how much of the reference ink is supported by the current frame.
const present = 'matches', earlier = 'earlier', unclear = 'occluded', cut = 'unaligned';

function bounds(box, width, height, margin = 0) {
  return [
    Math.max(margin, Math.floor(box[0] * width)),
    Math.max(margin, Math.floor(box[1] * height)),
    Math.min(width - margin, Math.ceil(box[2] * width)),
    Math.min(height - margin, Math.ceil(box[3] * height)),
  ];
}

export function traceReference(frame, box) {
  const {width, height, gray, mask} = frame;
  const [a, b, c, d] = bounds(box, width, height, 2);
  const strokes = [], background = [], anchor = [];
  const margin = Math.floor(Math.min(width, height) * .09);
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      const inside = x >= a && x < c && y >= b && y < d;
      if (inside) {
        if (mask[i]) strokes.push([x, y, i]);
        else if (!(mask[i-1] || mask[i+1] || mask[i-width] || mask[i+width]) &&
          (x + 2*y) % 3 === 0) background.push([x, y, i]);
      } else if ((x + 2*y) % 11 === 0) {
        const variation = Math.abs(gray[i - 2] - gray[i + 2]) + Math.abs(gray[i - width*2] - gray[i + width*2]);
        if (variation < 17) continue;
        const nearby = x >= a - margin && x < c + margin && y >= b - margin && y < d + margin;
        anchor.push([x, y, i, nearby ? 2 : 1]);
      }
    }
  }
  if (strokes.length < 15 || background.length < 16) return null;
  return {frame, strokes, background, anchor, box};
}

function alignment(reference, current) {
  const {width, height, gray} = current;
  const previous = reference.frame.gray, candidates = reference.anchor;
  const stride = Math.max(1, Math.ceil(candidates.length / 420));
  function cost(dx, dy) {
    let loss = 0, valid = 0, good = 0;
    for (let i = 0; i < candidates.length; i += stride) {
      const [x, y, index, weight] = candidates[i];
      const u = x + dx, v = y + dy;
      if (u < 0 || u >= width || v < 0 || v >= height) continue;
      const change = Math.abs(previous[index] - gray[v * width + u]);
      valid += weight;
      if (change <= 22) good += weight;
      loss += weight * Math.min(change, 57);
    }
    return {dx, dy, loss: valid ? loss / valid + .07 * (Math.abs(dx) + Math.abs(dy)) : Infinity,
      fit: valid ? good / valid : 0};
  }
  if (candidates.length < 18) return {dx: 0, dy: 0, fit: null};
  let best = cost(0, 0);
  const reach = Math.min(12, Math.round(width * .045));
  for (let dy = -reach; dy <= reach; dy += 2) {
    for (let dx = -reach; dx <= reach; dx += 2) {
      const next = cost(dx, dy);
      if (next.loss < best.loss) best = next;
    }
  }
  const {dx, dy} = best;
  for (let y = dy-1; y <= dy+1; y++) {
    for (let x = dx-1; x <= dx+1; x++) {
      const next = cost(x, y);
      if (next.loss < best.loss) best = next;
    }
  }
  return best;
}

export function traceFrame(reference, current, {register = true} = {}) {
  const {width, height, gray, mask} = current;
  const source = reference.frame;
  if (source.width !== width || source.height !== height) return {state: cut, time: current.time};
  const {dx, dy, fit} = register ? alignment(reference, current) : {dx: 0, dy: 0, fit: null};
  const shifted = ([x,y]) => {
    const u = x + dx, v = y + dy;
    return u > 0 && u < width - 1 && v > 0 && v < height - 1 ? v * width + u : -1;
  };
  if (fit !== null && fit < .63) return {state: cut, time: current.time};
  let bgMatches = 0;
  for (const point of reference.background) {
    const i = shifted(point);
    if (i >= 0 && Math.abs(gray[i] - source.gray[point[2]]) <= 19 && !mask[i]) bgMatches++;
  }
  const visibility = bgMatches / reference.background.length;
  if (visibility < .76 || current.polarity !== source.polarity) {
    return {state: unclear, time: current.time, visibility, dx, dy};
  }
  let strong = 0, nearby = 0;
  for (const point of reference.strokes) {
    const i = shifted(point), ink = source.gray[point[2]];
    if (i < 0) continue;
    if (mask[i] && Math.abs(gray[i] - ink) < 45) strong++;
    else if ([i - 1, i + 1, i - width, i + width].some(k => mask[k] && Math.abs(gray[k] - ink) < 39)) nearby++;
  }
  const support = (strong + .48 * nearby) / reference.strokes.length;
  const state = support >= .78 ? present : support <= .34 ? earlier : unclear;
  return {state, time: current.time, support, visibility, dx, dy};
}

export function appearanceBracket(rows) {
  // Locate the beginning of the latest sustained match. Require two samples
  // on either side and bound the gap across ambiguous frames.
  let match = null, old = null;
  for (let i = rows.length - 1; i > 0; i--) {
    const a = rows[i], b = rows[i - 1];
    if (a.state === cut || b.state === cut) break;
    if (a.time - b.time > .76) continue;
    if (a.state === present && b.state === present) { match = b; old = null; }
    if (a.state === earlier && b.state === earlier && match) { old = a; break; }
  }
  if (!old || !match || match.time - old.time > 6) return null;
  return {before: old.time, after: match.time, gap: match.time - old.time,
    earlierShift: [old.dx ?? 0, old.dy ?? 0], laterShift: [match.dx ?? 0, match.dy ?? 0]};
}

export function tracePixels(rgba, width, height, time) {
  return {...inkFrame(rgba, width, height), time};
}
