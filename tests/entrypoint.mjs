// Exercise the built file's actual script without launching a browser.
// The media adapter supplies real FFmpeg-decoded MP4 pixels and deterministic seeks.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const clipUrl = new URL('../fixtures/Original board exercise.mp4', import.meta.url);
const source = readFileSync(clipUrl);
const codeUrl = new URL('../fixtures/Original code walkthrough.mp4', import.meta.url);
function decode(url) {
  return execFileSync('ffmpeg',['-v','error','-i',fileURLToPath(url),'-an',
    '-vf','fps=10,scale=320:180,format=rgba','-f','rawvideo','-'],{maxBuffer:70_000_000});
}
const output=decode(clipUrl), codeOutput=decode(codeUrl);
const width = 320, height = 180, bytesPerFrame = width * height * 4;
const html = readFileSync(new URL('../dist/Boardlink Demo.html', import.meta.url), 'utf8');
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
  replaceChildren(...children) { this.children = children; this.inner = ''; }
  setAttribute(name, value) { this.attrs.set(name, value); }
  getAttribute(name) { return this.attrs.get(name); }
  querySelector() { this.child ??= new Element(); return this.child; }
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
  frames=output;
  get duration(){return this.frames.length/bytesPerFrame/10}
  get src(){return this.media}
  readyState = 2;
  seeking = false;
  set src(key) {
    this.media = key;
    this.frames=blobs.get(key)?.name==='Original code walkthrough.mp4'?codeOutput:output;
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
      drawImage: (img, x, y, sw, sh) => {
        const data = img instanceof Video
          ? img.frames.subarray(Math.floor(img.currentTime * 10 + 1e-5) * bytesPerFrame)
          : img.data;
        const w = img instanceof Video ? width : img.width;
        const h = img instanceof Video ? height : img.height;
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
      strokeRect() {},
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
runInNewContext(script, {document, window: new EventTarget(), confirm: () => true, AbortController, DOMException,
  URL: URLAdapter, File, Blob, crypto, atob, setTimeout: limitedTimer, clearTimeout}, {filename:'Boardlink Demo.html'});

async function waitFor(test) {
  for (let i = 0; i < 120; i++) {
    if (test()) return;
    await delay(15);
  }
  throw new Error('Timed out waiting for product state. ' + el('notice').textContent);
}
const file = new File([source], 'My own recording.mp4', {type:'video/mp4'});
const choose = (id, file) => el(id).onchange({target:{files:[file]}});
const expectPair = async () => {
  await waitFor(() => !el('beforeFrame').hidden && !el('afterFrame').hidden);
  assert.notDeepEqual(el('beforeFrame').data, el('afterFrame').data);
};
assert.equal(el('workspace').hidden, true);
await el('sample').click();
await waitFor(() => el('sourceTitle').textContent === 'Original board exercise');
await el('scan').click();
assert.equal(el('suggestions').children.length, 2, el('scanStatus').textContent);
el('suggestions').children[0].click();
await expectPair();
assert.equal(el('player').currentTime, 0);
assert.match(el('pairStatus').textContent, /Scan suggestion/);

await el('traceExample').click();
assert.match(el('scanStatus').textContent,/evidence interval/);
assert.equal(el('traceTimeline').hidden,false);
assert.equal(el('suggestions').children.length,1);
el('suggestions').children[0].click();
await expectPair();
assert.match(el('pairStatus').textContent,/Trace suggestion/);
assert.equal(el('player').currentTime,12);

await el('codeExample').click();
assert.equal(el('sourceTitle').textContent,'Original code walkthrough');
await el('traceExample').click();
assert.match(el('scanStatus').textContent,/evidence interval/);
assert.match(el('suggestions').children[0].textContent,/0:07\.\d → 0:09\.\d/);
const traceTurns=el('traceTimeline').children[1].children;
assert.ok(traceTurns.some(node=>(node.getAttribute('aria-label')??'').includes('partial selected strokes')));
el('suggestions').children[0].click();
await expectPair();
assert.equal(el('player').currentTime,13);

await choose('videoFile', file);
await waitFor(() => el('sourceTitle').textContent === 'My own recording');
el('player').currentTime = 12;
el('left').value = '77';
el('areaForm').onsubmit({preventDefault(){}});
await el('scan').click();
assert.match(el('scanStatus').textContent, /^No stable edit/);
await el('suggestions').children[0].click();
assert.equal(el('frames').children.length, 5);
el('frames').children[0].click();
el('stripBefore').click();
el('frames').children[1].click();
el('stripAfter').click();
await expectPair();
el('pinpoint').click();
await waitFor(() => !el('probeFrame').hidden);
el('probeLater').click();
await waitFor(() => !el('probeFrame').hidden);
el('probeEarlier').click();
await waitFor(() => !el('probeFrame').hidden);
el('useBracket').click();
await expectPair();
el('prompt').value = 'How did the two equations combine?';
el('notes').value = 'Adding cancels y.';
el('savePair').onsubmit({preventDefault(){}});
el('export').click();
const session = downloads.get('My own recording.boardlink.json');
const parsed = JSON.parse(await session.text());
assert.equal(parsed.steps.length, 1);
assert.equal(parsed.steps[0].notes, 'Adding cancels y.');
assert.equal(parsed.steps[0].origin, 'manual');
assert.ok(parsed.steps[0].after - parsed.steps[0].before < 1);

el('makeChallenge').click();
assert.equal(el('includeAnswer').checked, false);
el('downloadChallenge').click();
const challenge = downloads.get('Boardlink challenge.json');
assert.equal(JSON.parse(await challenge.text()).step.notes, '');
await choose('challengeFile', challenge);
assert.equal(el('recall').open, true);
await waitFor(() => !el('recallBefore').hidden);
assert.equal(el('recallAfter').hidden, true);
el('reveal').click();
await waitFor(() => !el('recallAfter').hidden);
assert.notDeepEqual(el('recallBefore').data, el('recallAfter').data);
await el('replayStep').click();
assert.equal(el('stepReplay').playing,true);
assert.equal(el('stepReplay').currentTime, parsed.steps[0].before);
el('stepReplay').currentTime = parsed.steps[0].after;
await waitFor(() => !el('stepReplay').playing);
el('openRecallPair').click();
await expectPair();

const captions = new File(['WEBVTT\n\n00:00:07.000 --> 00:00:09.000\nAdd the equations.\n'], 'sample.vtt');
await choose('captions', captions);
el('captionResults').children[0].children[0].click();
assert.equal(el('player').currentTime, 7);
await choose('restore', session);
assert.match(el('sessionStatus').textContent, /Reopened 1 saved step/);

el('showMath').click();
for (const [mode, a, b, expected] of [
  ['relation','(x^2-1)/(x-1)=2','x+1=2', /Different.*x = 1/],
  ['relation','x/(x-1)>0','x*(x-1)>0', /^Equivalent/],
  ['derivative','1/(x-2)','-1/(x-2)^2', /^Correct derivative/],
  ['convex','2,1;1,2','', /^Positive definite/],
  ['row','2,1,5;1,-1,4','3,0,9', /^Exact row combination/],
]) {
  el('mathMode').value = mode;
  el('mathMode').onchange();
  el('mathA').value = a;
  el('mathB').value = b;
  el('mathForm').onsubmit({preventDefault(){}});
  assert.match(el('mathResult').textContent, expected);
}
assert.match(html, /connect-src 'none'/);
console.log('Built entry point passed in VM with real decoded frames: board and code trace with bounded refinement, local file, abstention, manual recovery, guided narrowing, session and challenge round trips, bounded replay, captions, and math.');
