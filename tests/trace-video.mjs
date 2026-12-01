// Run the same target-trace core on a locally decoded, authorized recording.
import {spawn, execFileSync} from 'node:child_process';
import {traceReference, traceFrame, tracePixels, appearanceBracket} from '../src/trace.mjs';
import {evidenceReference} from '../src/evidence-features.mjs';
import {verifyFrame} from '../src/evidence.mjs';

const [file, ref, normalized, seconds = '30'] = process.argv.slice(2);
const box = normalized?.split(',').map(Number);
const at = Number(ref), length = Number(seconds);
if (!file || !Number.isFinite(at) || !Number.isFinite(length) || at < 0 || length <= 0 ||
  box?.length !== 4 || box.some(v => !Number.isFinite(v) || v < 0 || v > 1) || box[0] >= box[2] || box[1] >= box[3]) {
  throw new Error('Usage: node tests/trace-video.mjs VIDEO.mp4 REFERENCE_SECONDS LEFT,TOP,RIGHT,BOTTOM [WINDOW_SECONDS]');
}
const {width: w, height: h} = JSON.parse(execFileSync('ffprobe', ['-v','error','-select_streams','v:0',
  '-show_entries','stream=width,height','-of','json',file], {encoding:'utf8'})).streams[0];
const scale = Math.min(1, 320 / Math.max(w,h));
const width = Math.round(w*scale), height = Math.round(h*scale), bytes = width*height*4;
const start = at - Math.floor(Math.min(length,at)*2)/2, filter = 'scale='+width+':'+height+',format=rgba';
const rgba = execFileSync('ffmpeg',['-nostdin','-v','error','-ss',String(at),'-i',file,'-an','-vf',filter,
  '-frames:v','1','-f','rawvideo','-'],{maxBuffer:500_000});
if (rgba.length !== bytes) throw new Error('Reference frame is outside the recording.');
const selected=tracePixels(rgba,width,height,at);
const reference=traceReference(selected,box), signature=evidenceReference(selected,box);
if (!reference) {
  console.log(JSON.stringify({at, box, reason:'insufficient reference texture'}, null, 2));
  process.exit(0);
}
const proc = spawn('ffmpeg',['-nostdin','-v','error','-ss',String(start),'-i',file,'-an',
  '-vf','fps=2:start_time=0:round=up,'+filter,'-frames:v',String(Math.round((at-start)*2) + 1),'-f','rawvideo','-'],
  {stdio:['ignore','pipe','inherit']});
const done = new Promise((resolve,reject) => {
  proc.on('error',reject);
  proc.on('close',code => code === 0 ? resolve() : reject(new Error('FFmpeg exit code '+code)));
});
let tail = Buffer.alloc(0), index = 0;
const rows = [], stationary = [], verified = [];
for await (const chunk of proc.stdout) {
  const raw = Buffer.concat([tail,chunk]);
  let offset = 0;
  for (; offset+bytes <= raw.length; offset+=bytes) {
    const pixels = tracePixels(raw.subarray(offset,offset+bytes), width,height,start + (index++)/2);
    const coarse=traceFrame(reference,pixels);
    rows.push(coarse);
    verified.push(verifyFrame(signature,pixels,coarse));
    stationary.push(traceFrame(reference,pixels,{register:false}));
  }
  tail = raw.subarray(offset);
}
await done;
console.log(JSON.stringify({at,box,reference:{strokes:reference.strokes.length,background:reference.background.length,anchors:reference.anchor.length},
  registered:appearanceBracket(rows),unregistered:appearanceBracket(stationary),verified:appearanceBracket(verified),rows,verifiedRows:verified},null,2));
