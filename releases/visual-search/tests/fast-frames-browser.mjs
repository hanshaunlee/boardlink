// Run with npm's playwright-core dev dependency and a local Chromium binary.
// Checks WebCodecs sampling against the ordinary HTMLVideo presentation path.
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright-core';

const scratch = await mkdtemp(join(tmpdir(), 'boardlink-frames-'));
const source = path => readFile(new URL(path, import.meta.url), 'utf8');
const ffmpeg = args => execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args]);
const executablePath = process.env.BOARDLINK_CHROME || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
let browser;
try {
  const vendor = await source('../vendor/mediabunny-mp4.js');
  const samplers = await Promise.all([source('../src/player-frames.mjs'),source('../src/fast-frames.mjs')]);
  const sampler = samplers.join('\n').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
  const testPage = join(scratch, 'test.html');
  await writeFile(testPage,'<!doctype html><input id="file" type="file">' +
    '<script>' + (vendor + '\n' + sampler).replace(/<\/script/gi,'<\\/script') + '</script>');
  // VFR source uses unambiguous image changes and B-frame reordering.
  const cfr = join(scratch,'cfr.mp4');
  ffmpeg(['-f','lavfi','-i','testsrc2=size=320x180:duration=4:rate=12','-c:v','libx264','-bf','2','-pix_fmt','yuv420p',cfr]);
  const vfr = join(scratch, 'vfr.mp4'), portrait = join(scratch, 'rotated.mp4');
  ffmpeg(['-f','lavfi','-i','testsrc2=size=320x180:duration=3:rate=12',
    '-vf',"setpts='if(lt(N,12),N,12+(N-12)*3)'",'-fps_mode','vfr',
    '-c:v','libx264','-bf','2','-g','24','-pix_fmt','yuv420p',vfr]);
  // New FFmpeg writes display side data with -display_rotation. Older Ubuntu
  // builds accept the equivalent rotate metadata on stream copy.
  try {
    ffmpeg(['-display_rotation:v:0','90','-i',cfr,'-c','copy',portrait]);
  } catch {
    ffmpeg(['-i',cfr,'-c','copy','-metadata:s:v:0','rotate=90',portrait]);
  }
  const rotation = execFileSync('ffprobe',['-v','error','-select_streams','v:0',
    '-show_entries','stream_side_data=rotation','-of','default=nw=1:nk=1',portrait],{encoding:'utf8'});
  assert.equal(Math.abs(Number(rotation.trim())),90,'Rotation fixture must contain a display matrix');
  browser = await chromium.launch({executablePath});
  const page = await browser.newPage();
  await page.goto(pathToFileURL(testPage).href);
  const fixture = fileURLToPath(new URL('../fixtures/mit-visual-search.mp4', import.meta.url));
  for (const [file,times] of [
    [cfr,[.013,.26,.934,1.11,1.41,2.32,3.4]],
    [vfr,[.013,.26,.934,1.11,1.41,2.32,3.4]],
    [portrait,[.013,.26,.934,1.11,1.41,2.32,3.4]],
    [fixture, Array.from({length:40},(_,i)=>i+.009)],
  ]) {
    await page.locator('#file').setInputFiles(file);
    const result = await page.evaluate(async times => {
      const file = document.querySelector('#file').files[0], samples = [];
      const start = performance.now();
      for await (const frame of sampledPictures(file,times)) samples.push(frame);
      const fastMs = performance.now()-start, errors = [], dimensions = [];
      const slowStart = performance.now();
      let i = 0;
      for await (const frame of playerPictures(file,times)) {
        const a = samples[i++], b = frame.pixels;
        dimensions.push([a.pixels.width,a.pixels.height,b.width,b.height]);
        if(a.pixels.data.length !== b.data.length) throw Error('Wrong sample dimensions');
        let total=0;
        for(let p=0;p<b.data.length;p+=4) for(let c=0;c<3;c++) total+=Math.abs(a.pixels.data[p+c]-b.data[p+c]);
        errors.push(total/(b.data.length*.75));
      }
      return {fastMs:Math.round(fastMs), slowMs:Math.round(performance.now()-slowStart), count:samples.length,
        paths:[...new Set(samples.map(s=>s.path))], dimensions:dimensions[0], maxMeanError:Math.max(...errors),
        correctTimes: samples.every((sample,index)=>sample.time===times[index] && (sample.path==='htmlvideo' || sample.frameTime<=sample.time+.0001))};
    },times);
    console.log(file.split('/').at(-1), JSON.stringify(result));
    const fallbackExpected=file===vfr || file===portrait || file===cfr;
    assert.deepEqual(result.paths,[fallbackExpected?'htmlvideo':'webcodecs']);
    if(fallbackExpected) assert.equal(result.maxMeanError,0);
    assert.equal(result.count,times.length);
    assert.equal(result.dimensions[0],result.dimensions[2]);
    assert.equal(result.dimensions[1],result.dimensions[3]);
    if (file === portrait) assert.ok(result.dimensions[1] > result.dimensions[0]);
    assert.ok(result.maxMeanError<5, 'Unexpected difference from displayed source');
    assert.ok(result.correctTimes);
  }
  const cancelled = await page.evaluate(async () => {
    const controller = new AbortController();
    const output = sampledPictures(document.querySelector('#file').files[0],[0,1,2],controller.signal);
    const first = await output.next();
    controller.abort();
    try { await output.next(); } catch(error) { return [first.value.path,error.name]; }
  });
  assert.equal(cancelled[1], 'AbortError');
  const fallback = await page.evaluate(async () => {
    const saved = BoardLinkMP4;
    try {
      BoardLinkMP4 = undefined;
      const result = [];
      for await (const sample of sampledPictures(document.querySelector('#file').files[0],[.27, 4.31])) {
        result.push([sample.path,sample.time,sample.pixels.width]);
      }
      return result;
    } finally {
      BoardLinkMP4 = saved;
    }
  });
  assert.deepEqual(fallback, [['htmlvideo',.27,256],['htmlvideo',4.31,256]]);
  console.log('Cancellation and unsupported-decoder recovery passed.');
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  await page.locator('#videoFile').setInputFiles(vfr);
  await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
  const png=await page.locator('#player').evaluate(async video=>{
    await new Promise(resolve=>{
      video.addEventListener('seeked',resolve,{once:true});
      video.currentTime=2.32;
    });
    const image=document.createElement('canvas');
    image.width=video.videoWidth; image.height=video.videoHeight;
    image.getContext('2d').drawImage(video,0,0);
    return image.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#visualQuery').setInputFiles({name:'moment.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('sampled every'));
  assert.equal(await page.locator('#queryStatus').getAttribute('data-decoder'),'htmlvideo');
  const found=await page.locator('#player').evaluate(video=>video.currentTime);
  assert.ok(Math.abs(found-2.32)<.38,'Variable-rate recording returned '+found);
  console.log('Imported VFR recording, screenshot at 2.32 s, top source time:',found);

} finally {
  await browser?.close();
  await rm(scratch,{recursive:true,force:true});
}
