// Exercise the built file's actual script without launching a browser.
// The media adapter supplies real FFmpeg-decoded MP4 pixels and deterministic seeks.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

function decode(url) {
  const path = fileURLToPath(url);
  const result = JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0',
    '-show_entries','stream=width,height','-of','json',path],{encoding:'utf8'})).streams[0];
  const width = 320, height = Math.round(result.height * width / result.width);
  const bytes = execFileSync('ffmpeg',['-v','error','-i',path,'-an',
    '-vf','fps=10,scale='+width+':'+height+',format=rgba','-f','rawvideo','-'],{maxBuffer:70_000_000});
  return {bytes,width,height};
}
const lecturePath = fileURLToPath(new URL('../fixtures/mit-cooling.mp4', import.meta.url));
const output = decode(pathToFileURL(lecturePath));
const decoded = new Map();
const {width,height} = output;
const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const [, script] = html.match(/<script>([\s\S]+)<\/script>/);
const blobs = new Map(), downloads = new Map();
let id = 0;
const URLAdapter = {
  createObjectURL(blob) { const key = 'blob:' + ++id; blobs.set(key, blob); return key; },
  revokeObjectURL(key) { blobs.delete(key); },
};

class Element extends EventTarget {
  children = [];
  attrs = new Map();
  style = {};
  inner = '';
  value = '';
  hidden = false;
  disabled = false;
  get textContent() { return this.inner + this.children.map(c => c.textContent).join(''); }
  set textContent(value) { this.inner = value; this.children = []; }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children = children; this.inner = ''; }
  setAttribute(name, value) { this.attrs.set(name, value); }
  removeAttribute(name) { this.attrs.delete(name); }
  getAttribute(name) { return this.attrs.get(name); }
  querySelector() { this.child ??= new Element(); return this.child; }
  getBoundingClientRect() { return {width, height, left: 0, top: 0}; }
  focus() {}
  scrollIntoView() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent(new Event('close')); }
  click() {
    if (this.disabled) return;
    if (this.download) downloads.set(this.download, blobs.get(this.href));
    return this.onclick?.();
  }
}
class Video extends Element {
  time = 0;
  videoWidth = width;
  videoHeight = height;
  frames=output.bytes;
  get bytesPerFrame(){return this.videoWidth * this.videoHeight * 4}
  get duration(){return this.frames.length/this.bytesPerFrame/10}
  get src(){return this.media}
  get paused(){return !this.playing}
  readyState = 2;
  seeking = false;
  set src(key) {
    this.media = key;
    const file = blobs.get(key);
    const current = decoded.get(file?.name) ?? output;
    this.frames = current.bytes;
    this.videoWidth = current.width;
    this.videoHeight = current.height;
    this.time = 0;
    queueMicrotask(() => this.dispatchEvent(new Event('loadeddata')));
  }
  get currentTime() { return this.time; }
  set currentTime(at) {
    this.time = at;
    this.seeking = true;
    queueMicrotask(() => {
      this.seeking = false;
      this.dispatchEvent(new Event('seeked'));
      this.dispatchEvent(new Event('timeupdate'));
    });
  }
  pause() { this.playing = false; }
  play() { this.playing = true; return Promise.resolve(); }
  load() {}
  removeAttribute(name) { this.attrs.delete(name); this.media = null; }
}
class Canvas extends Element {
  width = 0;
  height = 0;
  getContext() {
    return {
      drawImage: (...argumentsForCrop) => {
        const [img, x, y, sw, sh] = argumentsForCrop;
        const data = img instanceof Video
          ? img.frames.subarray(Math.floor(img.currentTime * 10 + 1e-5) * img.bytesPerFrame)
          : img.data;
        const w = img instanceof Video ? img.videoWidth : img.width;
        const h = img instanceof Video ? img.videoHeight : img.height;
        const ix = sw ? x : 0, iy = sh ? y : 0, iw = sw ?? w, ih = sh ?? h;
        this.data = new Uint8ClampedArray(this.width * this.height * 4);
        for (let row = 0; row < this.height; row++) {
          for (let col = 0; col < this.width; col++) {
            const sx = Math.min(w - 1, Math.floor(ix + (col + .5) * iw / this.width));
            const sy = Math.min(h - 1, Math.floor(iy + (row + .5) * ih / this.height));
            this.data.set(data.subarray((sy * w + sx) * 4, (sy * w + sx + 1) * 4), (row * this.width + col) * 4);
          }
        }
      },
      getImageData: () => ({data: this.data}),
      strokeRect: () => { this.highlights = (this.highlights ?? 0) + 1; },
    };
  }
}
const elements = new Map([...html.matchAll(/<(video|canvas|[a-z][a-z0-9]*)\b[^>]*\bid="([^"]+)"[^>]*>/g)]
  .map(([tag, type, name]) => {
    const element = type === 'video' ? new Video() : type === 'canvas' ? new Canvas() : new Element();
    element.hidden = /\shidden(?:\s|>)/.test(tag);
    element.disabled = /\sdisabled(?:\s|>)/.test(tag);
    return [name, element];
  }));
const el = name => elements.get(name);
const document = {getElementById: el, createElement: type =>
  type === 'video' ? new Video() : type === 'canvas' ? new Canvas() : new Element()};
el('scanLength').value = '30';
const limitedTimer = (callback, delay) => {
  const timer = setTimeout(callback, delay);
  timer.unref();
  return timer;
};
const window = new EventTarget();
const local = new Map();
const localStorage = {getItem:key => local.get(key),setItem:(key, value) => local.set(key, value)};
runInNewContext(script, {document, window, localStorage, confirm: () => true, AbortController, DOMException,
  URL: URLAdapter, File, Blob, crypto, atob, setTimeout: limitedTimer, clearTimeout}, {filename:'Boardlink Demo.html'});

async function waitFor(test) {
  for (let i = 0; i < 120; i++) {
    if (test()) return;
    await delay(15);
  }
  throw new Error('Timed out waiting for product state. ' + el('notice').textContent);
}
const choose = (id, file) => el(id).onchange({target:{files:[file]}});
const expectPair = async () => {
  await waitFor(() => !el('beforeFrame').hidden && !el('afterFrame').hidden);
  assert.notDeepEqual(el('beforeFrame').data, el('afterFrame').data);
};

assert.equal(el('workspace').hidden, true);
await el('lectureCooling').click();
await waitFor(() => el('sourceTitle').textContent.includes('law of cooling'));
await el('traceExample').click();
assert.match(el('scanStatus').textContent, /could not verify/);
assert.equal(el('recovery').hidden, false);
assert.equal(el('recoveryCompare').disabled, true);
const cards = el('recoveryFrames').children;
const times = cards.map(c => c.textContent);
console.log('Denominator task candidates:', times.join(', '));
// Choose a clear first view and later evidence using the labeled original clip.
const before = cards.find(c => c.textContent === '0:02.0');
const after = cards.find(c => c.textContent === '0:08.0');
assert.ok(before && after, 'Expected clear anchors to be offered without seeking manually.');
assert.ok(before.children[0].highlights > 0 && after.children[0].highlights > 0);
assert.ok(before.children[0].width < width / 2, 'The assistive view magnifies the target.');
before.click();
el('recoveryBefore').click();
assert.equal(el('recoveryMore').disabled, false);
await el('recoveryMore').click();
assert.ok(el('recoveryFrames').children.some(card => card.textContent === '0:01.5'));
assert.match(el('recoveryStatus').textContent, /Before 0:02.0/);
assert.equal(el('recoveryAfter').disabled, true, 'Reject duplicate/reversed timestamps.');
assert.equal(el('saveStep').disabled, true, 'The model suggestion is not a saved answer.');
after.click();
el('recoveryAfter').click();
assert.equal(el('recoveryCompare').disabled, false);
el('recoveryCompare').click();
await expectPair();
assert.match(el('pairStatus').textContent, /selected by you/i);
assert.equal(el('zoomPair').getAttribute('aria-pressed'), 'true');
el('prompt').value = 'What changes in the denominator?';
el('savePair').onsubmit({preventDefault(){}});
el('export').click();
const session = JSON.parse(await [...downloads.values()][0].text());
assert.equal(session.steps.length, 1);
assert.equal(session.steps[0].origin, 'manual');
assert.equal(session.steps[0].before, 2);
assert.equal(session.steps[0].after, 8);
assert.ok(session.steps[0].afterBox && session.steps[0].beforeBox);
await choose('videoFile', new File([readFileSync(lecturePath)], 'Local lecture excerpt.mp4', {type:'video/mp4'}));
await waitFor(() => el('sourceTitle').textContent === 'Local lecture excerpt');
assert.equal(el('recovery').hidden, true);
el('player').currentTime = 10.5;
for (const [id, value] of Object.entries({left:47.2, top:27.7, right:44.3, bottom:61.2})) el(id).value = value;
el('areaForm').onsubmit({preventDefault(){}});
await el('trace').click();
assert.equal(el('recovery').hidden, false);
assert.deepEqual(el('recoveryFrames').children.map(c => c.textContent), times);
console.log('PASS: bundled MIT footage and the same footage imported locally both expose clear 2.0–8.0 s evidence after abstention.');


const ownCode = new URL('../fixtures/Original code walkthrough.mp4', import.meta.url);
decoded.set('Own coding video.mp4', decode(ownCode));
const clipFile = new File([readFileSync(ownCode)], 'Own coding video.mp4', {type:'video/mp4'});
await choose('videoFile', clipFile);
await waitFor(() => el('sourceTitle').textContent === 'Own coding video');
assert.equal(el('mapChapters').getAttribute('aria-pressed'), 'true');
el('videoMap').open=true; el('videoMap').ontoggle();
await waitFor(() => el('mapCards').children.every(card => card.children.length === 2));
assert.ok(el('mapCards').children.length >= 2);
el('mapCards').children[1].click();
assert.ok(el('player').currentTime > 0);
await choose('captions', new File(['WEBVTT\n\n00:05.000 --> 00:07.000\nLook at the loop condition.'], 'captions.vtt'));
el('captionQuery').value = 'loop';
el('captionQuery').oninput();
assert.match(el('captionResults').textContent, /loop condition/);
el('captionResults').children[0].children[0].click();
await waitFor(() => el('player').currentTime === 5);
el('markBefore').click();
el('player').currentTime = 7;
el('markAfter').click();
assert.equal(el('reviewClip').disabled, false);
el('prompt').value = 'Loop condition';
el('savePair').onsubmit({preventDefault(){}});
assert.match(el('saved').textContent, /Loop condition/);
await el('saved').children[0].children[1].click();
assert.equal(el('player').currentTime, 5);
assert.equal(el('player').paused, false);
el('player').currentTime = 7.2;
await waitFor(() => el('player').paused && el('player').currentTime === 7);
await el('lectureCooling').click();
await choose('videoFile', clipFile);
await waitFor(() => el('sourceTitle').textContent === 'Own coding video');
assert.match(el('saved').textContent, /Loop condition/);
console.log('PASS: screen recording chapters, caption search, clipping, bounded replay, and local reopen.');


decoded.set('Original code walkthrough.mp4', decoded.get('Own coding video.mp4'));
await el('startDemo').click();
assert.match(el('scanStatus').textContent, /Found an evidence interval/);
await expectPair();
assert.equal(el('wipe').hidden, false);
assert.notDeepEqual(el('wipeBefore').data, el('wipeAfter').data);
el('wipeAmount').oninput({target:{value:'25'}});
assert.equal(el('wipeAfter').style.clipPath, 'inset(0 75% 0 0)');
console.log('PASS: the opening code example runs the rewind and displays the synchronized source wipe.');

const algebra = new URL('../fixtures/mit-elimination.mp4', import.meta.url);
decoded.set('MIT 18.06 · Elimination with matrices.mp4', decode(algebra));
await el('startBoard').click();
assert.match(el('sourceTitle').textContent, /Elimination with matrices/);
if (el('recovery').hidden) {
  await expectPair();
} else {
  const choices = el('recoveryFrames').children;
  const earlier = choices.find(card => card.textContent === '0:01.5');
  const later = choices.find(card => card.textContent === '0:04.5');
  assert.ok(earlier && later, 'Board recovery options: ' + choices.map(card => card.textContent).join(', '));
  earlier.click();
  el('recoveryBefore').click();
  later.click();
  el('recoveryAfter').click();
  el('recoveryCompare').click();
  await expectPair();
}
assert.equal(el('wipe').hidden, false);
console.log('PASS: the board example presents before/after evidence for the matrix row.');


const temp = mkdtempSync(join(tmpdir(),'boardlink-state-'));
try {
  const graphics = join(temp,'status.mp4');
  execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','color=c=0x20242a:s=320x240:r=10:d=6',
    '-vf',"drawbox=x=112:y=72:w=96:h=72:color=0xb54646:t=fill:enable='lt(t,2)',drawbox=x=112:y=72:w=96:h=72:color=0x459b58:t=fill:enable='gte(t,2)'",
    '-c:v','libx264','-pix_fmt','yuv420p',graphics]);
  decoded.set('Status light.mp4',decode(pathToFileURL(graphics)));
  await choose('videoFile',new File([readFileSync(graphics)],'Status light.mp4',{type:'video/mp4'}));
  await waitFor(() => el('sourceTitle').textContent === 'Status light');
  await el('trace').click();
  assert.match(el('scanStatus').textContent,/Draw a box/);
  assert.equal(el('drawArea').hidden,false);
  const player = el('player');
  player.currentTime = 5;
  for (const [id, value] of Object.entries({left:35, top:30, right:35, bottom:40})) el(id).value = value;
  el('areaForm').onsubmit({preventDefault(){}});
  el('traceMode').value = 'graphic';
  await el('trace').click();
  assert.match(el('scanStatus').textContent,/Found two recurring appearances/);
  await expectPair();
  assert.match(el('jumpBefore').textContent,/0:01\.5/);
  assert.match(el('jumpAfter').textContent,/0:02\.0/);
  assert.equal(el('wipe').hidden,false);
  console.log('PASS: imported MP4, no ink, color change bracketed at 1.5–2.0 s.');
} finally {
  rmSync(temp,{recursive:true,force:true});
}
