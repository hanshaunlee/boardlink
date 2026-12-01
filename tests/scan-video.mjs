// Optional local diagnostic. Keep input videos private. Requires FFmpeg and FFprobe.
import {spawn, execFileSync} from 'node:child_process';
import {EditScan, inkFrame} from '../src/detector.mjs';

const [file, region = '0,0,1,1'] = process.argv.slice(2);
if (!file) throw new Error('Usage: node tests/scan-video.mjs VIDEO.mp4 [LEFT,TOP,RIGHT,BOTTOM]');
const [left, top, right, bottom] = region.split(',').map(Number);
if (![left, top, right, bottom].every(Number.isFinite) || left < 0 || right > 1 ||
  top < 0 || bottom > 1 || left >= right || top >= bottom) throw new Error('Invalid normalized source region.');
const input = JSON.parse(execFileSync('ffprobe', ['-v','error','-select_streams','v:0',
  '-show_entries','stream=width,height','-of','json',file], {encoding:'utf8'})).streams[0];
const w = Math.round(input.width * (right-left)), h = Math.round(input.height * (bottom-top));
const x = Math.round(input.width * left), y = Math.round(input.height * top);
const scale = Math.min(1, 240 / Math.max(w, h));
const width = Math.round(w * scale), height = Math.round(h * scale), bytes = width * height * 4;
const ffmpeg = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-an',
  '-vf', `fps=2:start_time=0,crop=${w}:${h}:${x}:${y},scale=${width}:${height},format=rgba`,
  '-f', 'rawvideo', '-'], {stdio: ['ignore', 'pipe', 'inherit']});
const done = new Promise((resolve, reject) => {
  ffmpeg.on('error', reject);
  ffmpeg.on('close', code => code === 0 ? resolve() : reject(new Error('FFmpeg exit code ' + code)));
});
const scanners = {current: new EditScan(), neutral: new EditScan()};
let remainder = Buffer.alloc(0), index = 0;
for await (const chunk of ffmpeg.stdout) {
  const raw = Buffer.concat([remainder, chunk]);
  let i = 0;
  for (; i + bytes <= raw.length; i += bytes) {
    const rgba = raw.subarray(i, i+bytes), time = index / 2;
    scanners.current.push({...inkFrame(rgba, width, height), time});
    scanners.neutral.push({...inkFrame(rgba, width, height, {neutral:true}), time});
    index++;
  }
  remainder = raw.subarray(i);
}
await done;
const results = Object.fromEntries(Object.entries(scanners).map(([name, scanner]) => [name, scanner.results().map(edit => {
  const [a,b,c,d] = edit.box;
  return {...edit, box: [left+a*(right-left),top+b*(bottom-top),left+c*(right-left),top+d*(bottom-top)]};
})]));
console.log(JSON.stringify({frames:index, region:[left,top,right,bottom], ...results}, null, 2));
