// The neutral gate is an explicitly documented hypothesis, separate from detection.
export function inkFrame(rgba, width, height, {neutral = false} = {}) {
  const size = width * height;
  const gray = new Uint8Array(size);
  let brightness = 0;
  for (let i = 0; i < size; i++) {
    const j = i * 4;
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    gray[i] = (77 * r + 150 * g + 29 * b) >> 8;
    brightness += gray[i];
  }
  const stride = width + 1;
  const integral = new Int32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + row;
    }
  }
  const polarity = brightness / size < 126 ? -1 : 1;
  const mask = new Uint8Array(size);
  const radius = Math.max(3, Math.round(width / 52));
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius), bottom = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1);
      const i = y * width + x;
      const sum = integral[bottom * stride + right] - integral[top * stride + right]
        - integral[bottom * stride + left] + integral[top * stride + left];
      const mean = sum / ((right - left) * (bottom - top));
      if (polarity * (mean - gray[i]) < 20) continue;
      if (neutral) {
        const j = i * 4;
        const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 32) continue;
      }
      mask[i] = 1;
    }
  }
  return {gray, mask, width, height, polarity};
}

function intervalChange(before, after) {
  const a = before[1], b = after[1];
  const {width, height} = a;
  if (a.polarity !== b.polarity) return null;
  const size = width * height;
  let additions = 0, removals = 0, wholesale = 0, moving = 0;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  const pixels = [];
  for (let i = 0; i < size; i++) {
    const previous = a.gray[i], next = b.gray[i];
    if (Math.abs(previous - next) > 24) wholesale++;
    if (Math.abs(before[0].gray[i] - before[2].gray[i]) > 24
      || Math.abs(after[0].gray[i] - after[2].gray[i]) > 24) moving++;
    const added = before.every(f => !f.mask[i]) && after.every(f => f.mask[i]) && a.polarity * (previous - next) > 16;
    const removed = before.every(f => f.mask[i]) && after.every(f => !f.mask[i]) && a.polarity * (next - previous) > 16;
    if (!added && !removed) continue;
    if (added) additions++;
    if (removed) removals++;
    pixels.push(i);
    const x = i % width, y = Math.floor(i / width);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const count = pixels.length;
  if (count < Math.max(14, size * .00075) || count > size * .085) return null;
  if (wholesale > size * .18 || moving > size * .065 || wholesale > count * 6 + size * .008) return null;
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > size * .42) return null;

  // An ink stroke is spatially connected. Ignore sparse codec and camera jitter.
  const changed = new Uint8Array(size);
  for (const i of pixels) changed[i] = 1;
  let supported = 0;
  for (const i of pixels) {
    const x = i % width;
    if ((x && changed[i - 1]) || (x + 1 < width && changed[i + 1])
      || changed[i - width] || changed[i + width]) supported++;
  }
  if (supported < count * .72) return null;
  return {
    before: a.time, after: b.time, time: (before[2].time + after[0].time) / 2,
    kind: additions > 3 * removals ? 'added ink' : removals > 3 * additions ? 'removed ink' : 'changed ink',
    box: [x0 / width, y0 / height, (x1 + 1) / width, (y1 + 1) / height],
    score: supported / (1 + moving / size * 30),
  };
}

function overlaps(a, b) {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0;
}

export class EditScan {
  frames = [];
  candidates = [];

  push(frame) {
    this.frames.push(frame);
    if (this.frames.length < 8) return;
    const edit = intervalChange(this.frames.slice(0, 3), this.frames.slice(5));
    this.frames.shift();
    if (!edit) return;
    const match = this.candidates.findIndex(other => Math.abs(other.time - edit.time) < 2
      && overlaps(other.box, edit.box));
    if (match < 0) this.candidates.push(edit);
    else if (edit.score > this.candidates[match].score) this.candidates[match] = edit;
  }

  results() {
    return [...this.candidates].sort((a, b) => a.time - b.time);
  }
}
