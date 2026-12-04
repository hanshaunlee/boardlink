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
  const strokes = [], background = [], anchor = [], context = [];
  const margin = Math.floor(Math.min(width, height) * .16);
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
        anchor.push([x, y, i]);
        if (nearby) context.push([x, y, i]);
      }
    }
  }
  if (strokes.length < 15 || background.length < 16) return null;
  return {frame, strokes, background, anchor, context, box};
}

function warp(index, center, scale, translation) {
  return Math.round(center + (index - center) * scale + translation);
}

function alignment(reference, current) {
  const {width, height, gray} = current, [left, top, right, bottom] = reference.box;
  const cx = (left + right) * width / 2, cy = (top + bottom) * height / 2;
  const previous = reference.frame.gray;
  function cost(dx, dy, scale, points, maxPoints = 150) {
    let loss = 0, valid = 0, good = 0;
    const stride = Math.max(1, Math.ceil(points.length / maxPoints));
    for (let i = 0; i < points.length; i += stride) {
      const [x,y,index] = points[i];
      const u = warp(x,cx,scale,dx), v = warp(y,cy,scale,dy);
      if (u < 1 || u >= width - 1 || v < 1 || v >= height - 1) continue;
      const at = v * width + u;
      const original = previous[index], currentValue = gray[at];
      const nearby = Math.min(Math.abs(original - gray[at-1]), Math.abs(original - gray[at+1]),
        Math.abs(original - gray[at-width]), Math.abs(original - gray[at+width]));
      const change = Math.min(Math.abs(original - currentValue), nearby + 9);
      valid++;
      if (change <= 22) good++;
      loss += Math.min(change, 57);
    }
    return {dx,dy,scale,cx,cy,loss:valid ? loss/valid + .05*(Math.abs(dx)+Math.abs(dy)) + 5*Math.abs(1-scale) : Infinity,
      fit:valid ? good/valid : 0, coverage: valid / Math.ceil(points.length/stride)};
  }
  const points = reference.context.length >= 32 ? reference.context : reference.anchor;
  if (points.length < 18) return {dx:0,dy:0,scale:1,cx,cy,fit:null,coverage:1};
  let best = cost(0,0,1,points);
  if (best.loss < 9 && best.fit >= .84) return best;
  const reach = Math.min(18, Math.round(width*.06));
  for (const scale of [.82,.91,1,1.1,1.2]) {
    for (let dy = -reach; dy <= reach; dy += 3) {
      for (let dx = -reach; dx <= reach; dx += 3) {
        const next = cost(dx,dy,scale,points,100);
        if (next.coverage >= .72 && next.loss < best.loss) best = next;
      }
    }
  }
  const {dx,dy,scale} = best;
  best = cost(dx,dy,scale,points);
  for (const z of [scale-.04,scale,scale+.04]) {
    for (let y = dy-2; y <= dy+2; y++) {
      for (let x = dx-2; x <= dx+2; x++) {
        const next = cost(x,y,z,points);
        if (next.coverage >= .72 && next.loss < best.loss) best = next;
      }
    }
  }
  // Reject a local coincidence where the surrounding video does not support
  // the same geometry. A person can obscure the target without matching it.
  if (reference.anchor.length > 90) {
    const distant = cost(best.dx,best.dy,best.scale,reference.anchor,220);
    if (distant.fit < .40) return {...best,fit:0};
  }
  return best;
}

export function traceFrame(reference, current, {register = true} = {}) {
  const {width, height, gray, mask} = current;
  const source = reference.frame;
  if (source.width !== width || source.height !== height) return {state: cut, time: current.time};
  const {dx,dy,scale,cx,cy,fit,coverage} = register ? alignment(reference,current) :
    {dx:0,dy:0,scale:1,cx:0,cy:0,fit:null,coverage:1};
  const shifted = ([x,y]) => {
    const u = warp(x,cx,scale,dx), v = warp(y,cy,scale,dy);
    return u > 0 && u < width - 1 && v > 0 && v < height - 1 ? v * width + u : -1;
  };
  if (fit !== null && (fit < .66 || coverage < .72)) return {state:cut,time:current.time,fit};
  let bgMatches = 0;
  for (const point of reference.background) {
    const i = shifted(point);
    if (i >= 0 && Math.abs(gray[i] - source.gray[point[2]]) <= 19 && !mask[i]) bgMatches++;
  }
  const visibility = bgMatches / reference.background.length;
  if (visibility < .76 || current.polarity !== source.polarity) {
    return {state: unclear, time: current.time, visibility, dx, dy, scale};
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
  return {state, time: current.time, support, visibility, dx, dy, scale};
}

export function appearanceBracket(rows) {
  // Two observations per side can straddle brief occlusion. A contradictory
  // visible state resets half-confirmed evidence; an unaligned shot stops the trace.
  let match = null, latestMatch = null, latestEarlier = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.state === cut) break;
    if (row.state === present) {
      if (latestMatch && latestMatch.time - row.time <= 2.5) match = row;
      latestMatch = row;
      latestEarlier = null;
    } else if (row.state === earlier) {
      if (latestEarlier && match && latestEarlier.time - row.time <= 1.5) {
        if (match.time - latestEarlier.time > 6) return null;
        return {before:latestEarlier.time,after:match.time,gap:match.time-latestEarlier.time,
          earlierShift:[latestEarlier.dx ?? 0,latestEarlier.dy ?? 0,latestEarlier.scale ?? 1],
          laterShift:[match.dx ?? 0,match.dy ?? 0,match.scale ?? 1]};
      }
      latestEarlier = row;
      latestMatch = null;
    }
  }
  return null;
}

export function tracePixels(rgba, width, height, time) {
  return {...inkFrame(rgba, width, height), time};
}
