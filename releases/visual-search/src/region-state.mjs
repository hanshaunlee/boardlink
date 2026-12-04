// Fixed-camera visual comparison for color and graphics that an ink mask drops.
export function regionReference(frame, box) {
  const {width, height} = frame;
  const target = [], context = [];
  const [left, top, right, bottom] = box.map((v, i) => v * (i % 2 ? height : width));
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const index = (y * width + x) * 4;
      if (x >= left && x < right && y >= top && y < bottom) target.push(index);
      else if ((x + 2 * y) % 11 === 0) context.push(index);
    }
  }
  return {frame, target, context};
}

function changedShare(a, b, indices) {
  if (!indices.length) return 1;
  let changed = 0;
  for (const i of indices) {
    const delta = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2]));
    if (delta > 24) changed++;
  }
  return changed / indices.length;
}

export function regionObservation(reference, frame) {
  const {target, context, frame: current} = reference;
  const result = {time:frame.time, state:'unaligned'};
  if (frame.width !== current.width || frame.height !== current.height) return result;
  if (changedShare(current.bytes, frame.bytes, context) > .10) return result;
  const change = changedShare(current.bytes, frame.bytes, target);
  const state = change <= .035 ? 'matches' : change >= .13 ? 'earlier' : 'occluded';
  return {time:frame.time, state, bytes:frame.bytes};
}

export function corroborateRegionPair(reference, rows, pair) {
  if (!pair) return null;
  const index = rows.findIndex(row => row.time === pair.before);
  const a = rows[index], b = rows.slice(0,index).reverse()
    .find(row => row.state !== 'occluded');
  // The old state must itself recur. A cursor passing or a shifting hand can
  // obscure the target but should not become a workstep.
  if (!a?.bytes || b?.state !== 'earlier' || a.time - b.time > 1.5 ||
    changedShare(a.bytes, b.bytes, reference.target) > .07) return null;
  return pair;
}
