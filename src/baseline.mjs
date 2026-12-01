// Frozen ablation of v14's absolute chroma gate. The exact v13 code was unavailable.
import {EditScan, inkFrame} from './detector.mjs';

export function scanNeutralAblation(frames) {
  const scan = new EditScan();
  for (const {rgba, width, height, time} of frames) {
    scan.push({...inkFrame(rgba, width, height, {neutral: true}), time});
  }
  return scan.results();
}
