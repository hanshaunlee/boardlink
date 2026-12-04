import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sampleTimes, frameSignature, findVisualChanges, refineVisualChange, videoChapters} from '../src/video-map.mjs';

function solid(time, color) {
  const pixels = Uint8Array.from({length:16 * 16 * 4}, (_, i) => color[i % 4]);
  return {time, ...frameSignature(pixels, 16, 16)};
}
test('bounded sampling covers the final section of a long video', () => {
  const times = sampleTimes(3600);
  assert.equal(times.length, 181);
  assert.equal(times[0], 0);
  assert.equal(times.at(-1), 3599.95);
  const chapters = videoChapters(3600);
  assert.equal(chapters.length, 12);
  assert.equal(chapters.at(-1).end, 3600);
  assert.equal(videoChapters(2).length, 1);
});

test('strong persistent edits surface; a one-frame flash and a static shot do not', () => {
  const dark = time => solid(time, [12, 26, 33, 255]);
  const light = time => solid(time, [229, 221, 210, 255]);
  assert.deepEqual(findVisualChanges([dark(0), dark(1), light(2), dark(3), dark(4)]), []);
  assert.deepEqual(findVisualChanges([dark(0), dark(1), dark(2)]), []);
  assert.deepEqual(findVisualChanges([dark(0), dark(1), light(2), light(3)]).map(x => x.time), [2]);
});

test('recover the splice between real lecture footage and a screen walkthrough', () => {
  const inputs = ['mit-cooling.mp4', 'Original code walkthrough.mp4']
    .map(name => fileURLToPath(new URL('../fixtures/' + name, import.meta.url)));
  const video = execFileSync('ffmpeg', ['-v','error',...inputs.flatMap(path => ['-i',path]),
    '-filter_complex','[0:v]trim=start=0:end=4,setpts=PTS-STARTPTS,fps=2,scale=64:48,setsar=1[a];[1:v]trim=start=0:end=4,setpts=PTS-STARTPTS,fps=2,scale=64:48,setsar=1[b];[a][b]concat=n=2:v=1:a=0,format=rgba[out]',
    '-map','[out]','-f','rawvideo','-'], {maxBuffer:1_000_000});
  const rows = [], frameBytes = 64 * 48 * 4;
  for (let offset = 0; offset < video.length; offset += frameBytes) {
    rows.push({time: .5 * offset/frameBytes, ...frameSignature(video.subarray(offset, offset + frameBytes), 64, 48)});
  }
  assert.ok(findVisualChanges(rows).some(point => Math.abs(point.time - 4) <= .5));
});


test('refines an observed cut without a preset timestamp', async () => {
  const frame = time => solid(time, time < 1.3 ? [12,26,33,255] : [229,221,210,255]);
  const [rough] = findVisualChanges([frame(0), frame(2), frame(3)]);
  const refined = await refineVisualChange(rough, frame);
  assert.ok(refined.time >= 1.3 && refined.time - 1.3 <= .2);
});
