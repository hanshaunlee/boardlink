import {EditScan} from './detector.mjs';
import {checkMath} from './math.mjs';
import {validatedSteps, makeChallenge, readChallenge} from './records.mjs';
import {moveBracket, probeTime, startBracket} from './bracket.mjs';
import {appearanceBracket, traceFrame, traceReference, tracePixels} from './trace.mjs';
import {evidenceReference} from './evidence-features.mjs';
import {refineEvidence, verifyFrame} from './evidence.mjs';
import {sampleTimes, frameSignature, findVisualChanges, refineVisualChange, videoChapters} from './video-map.mjs';

import {regionReference, regionObservation, corroborateRegionPair} from './region-state.mjs';

const el = id => document.getElementById(id);
const video = el('player');
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const clock = seconds => {
  const s = Math.round(seconds * 10) / 10;
  return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0');
};
const clipEnd = duration => Math.max(0, duration - .05);
const full = [0, 0, 1, 1];
const message = (id, text) => { el(id).textContent = text; };
const button = (label, action) => {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.onclick = action;
  return node;
};

let active = null, loadRequest = 0, pairRequest = 0, stripRequest = 0;
let pair = {}, stripCenter = 0, recallStep, pendingChallenge;
let zoomComparison = false;
let clipPlayback, mapView = 'chapter';
let recovery;
let drawStart = null, drawBox = null;
let bracket, probeRequest = 0, recallRequest = 0;

function mediaEvent(media, event, start, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('The browser could not decode this frame in time.')), 10000);
    const ready = () => finish();
    const failed = () => finish(new Error('This video could not be opened. Try an MP4 encoded with H.264.'));
    const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
    function finish(error) {
      clearTimeout(timer);
      media.removeEventListener(event, ready);
      media.removeEventListener('error', failed);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    }
    media.addEventListener(event, ready, {once: true});
    media.addEventListener('error', failed, {once: true});
    signal?.addEventListener('abort', abort, {once: true});
    if (signal?.aborted) { abort(); return; }
    try { start(); } catch (error) { finish(error); }
  });
}

function makeReader() {
  const media = document.createElement('video');
  media.muted = true;
  media.preload = 'auto';
  return media;
}

function unload(media) {
  media.removeAttribute('src');
  media.load();
}

async function seek(media, at, signal) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (Math.abs(media.currentTime - at) < .001 && media.readyState >= 2 && !media.seeking) return;
  await mediaEvent(media, 'seeked', () => { media.currentTime = at; }, signal);
}

function snap(media, limit, box = full) {
  const [x0, y0, x1, y1] = box;
  const sw = (x1 - x0) * media.videoWidth;
  const sh = (y1 - y0) * media.videoHeight;
  const scale = Math.min(1, limit / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  canvas.getContext('2d', {willReadFrequently: limit === 240}).drawImage(media,
    x0 * media.videoWidth, y0 * media.videoHeight, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function queuedStill(source, at, size, signal=source.life.signal, box=full) {
  const work = source.stills.then(async () => {
    await seek(source.reader, at, signal);
    if(source.reader.videoHeight>source.reader.videoWidth) await waitForPresentation(source.reader,signal);
    if(signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    return snap(source.reader, size, box);
  });
  source.stills = work.then(() => {}, () => {});
  return work;
}

async function fingerprint(file) {
  // Match ordinary session reopens without reading the entire recording into memory.
  const span = 65536;
  const blocks = [0, Math.max(0, Math.floor((file.size - span) / 2)), Math.max(0, file.size - span)];
  const data = new Blob([String(file.size) + ':', ...blocks.map(offset => file.slice(offset, offset + span))]);
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
}

async function openRecording(file, {sample = null} = {}) {
  if (!file) return;
  if (active?.dirty && !confirm('Open a different recording and discard this session’s unsaved changes?')) return;
  const request = ++loadRequest;
  const url = URL.createObjectURL(file), reader = makeReader();
  const life = new AbortController();
  message('notice', 'Opening ' + file.name + '…');
  try {
    await mediaEvent(reader, 'loadeddata', () => { reader.src = url; }, life.signal);
    const duration = reader.duration;
    if (!Number.isFinite(duration) || duration <= 0 || !reader.videoWidth) throw new Error('Choose a playable video with a known duration.');
    const key = await fingerprint(file);
    if (request !== loadRequest) { unload(reader); URL.revokeObjectURL(url); return; }
    if (active) {
      clearVisualSearch();
      clearScreenText();
      clearSourceEvidence();
      clearRecordingMath();
      el('mathSourceReferences').hidden=true;
      clearRevision();
      active.life.abort();
      active.pictureFrames?.clear();
      active.scan?.abort();
      active.mapScan?.abort();
      unload(active.reader);
      URL.revokeObjectURL(active.url);
    }
    video.pause();
    clipPlayback = undefined;
    active = {file, url, reader, duration, key, life, sample, stills: Promise.resolve(), box: [...full], cues: [], steps: [], dirty: false};
    active.steps = reopenLocalClips(active);
    video.src = url;
    video.load();
    el('workspace').hidden = false;
    el('empty').hidden = true;
    el('filmstrip').hidden = true;
    closeRecovery();
    stripRequest++;
    closeArea();
    syncArea();
    setPair({});
    el('captionQuery').value = '';
    el('captionQuery').placeholder = 'Search captions';
    resetCaptionGenerator();
    switchFindMode('screen');
    renderSaved();
    renderCaptions();
    mapView = 'chapter';
    active.chapters = videoChapters(duration);
    active.changes = [];
    el('traceMode').value = 'ink';
    renderMap(active);
    updatePlayback();
    if(el('videoMap').open) void indexVideo(active);
    message('sourceTitle', file.name.replace(/\.[^.]+$/, ''));
    message('notice', 'Recording opened. Search this video or play it to review.');
    message('sessionStatus', '');
    message('scanStatus', '');
    el('suggestions').replaceChildren();
    el('scan').disabled = el('trace').disabled = el('traceExample').disabled = false;
    el('traceTimeline').hidden = true;
    el('traceExample').hidden = !sample;
    if (sample) message('traceExample',sample.label);
    el('taskPrompt').hidden = !sample?.task;
    message('taskPrompt', sample?.task ?? '');
    for (const id of ['lectureAlgebra', 'lectureCalculus', 'lectureCooling']) {
      el(id).setAttribute('aria-pressed', String(sample?.lectureId === id));
    }
    el('cancel').hidden = true;
    if (pendingChallenge) showChallenge();
    return active;
  } catch (error) {
    unload(reader);
    URL.revokeObjectURL(url);
    if (request === loadRequest) message('notice', error.message);
  }
}

async function openLocalFiles(list) {
  const files=Array.from(list);
  const file=files.find(f=>f.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|ogv|mkv)$/i.test(f.name));
  if(!file) {message('notice','Choose a video recording. You can include its captions and a screenshot.');return;}
  const source=await openRecording(file);
  if(!source || source!==active) return;
  const captions=files.find(f=>/\.(srt|vtt)$/i.test(f.name));
  if(captions) await importCaptionFile(captions,source);
  const query=files.find(f=>f.type.startsWith('image/'));
  if(query && active===source) await choosePicture(query);
}
el('videoFile').onchange = event => {
  const files=Array.from(event.target.files);
  event.target.value='';
  return openLocalFiles(files);
};
el('lectureDemo').ondragover=event=>event.preventDefault();
el('lectureDemo').ondrop=event=>{event.preventDefault();return openLocalFiles(event.dataTransfer.files);};
function openSample(bytes,name,sample){
  const content=Uint8Array.from(atob(bytes),character=>character.charCodeAt(0));
  return openRecording(new File([content],name,{type:'video/mp4'}),{sample});
}
const openAlgebra = () => openSample(ELIMINATION_MP4, 'MIT 18.06 · Elimination with matrices.mp4',
  {box:[.23,.326,.38,.41],time:6,label:'Trace the new matrix row',lectureId:'lectureAlgebra'});
el('lectureAlgebra').onclick = openAlgebra;
const openCooling = () => openSample(COOLING_MP4, 'MIT 18.03 · Newton’s law of cooling.mp4',
  {box:[.472,.277,.557,.388],time:10.5,label:'Find when dt appears',lectureId:'lectureCooling',
    task:'What goes under the fraction bar? Find a clear frame on each side of the edit.'});
el('lectureCooling').onclick = openCooling;

function switchFindMode(mode) {
  for(const [kind,panel,buttonID] of [
    ['evidence','evidenceTools','modeEvidence'],['screen','screenTools','modeScreen'],
    ['caption','captionTools','modeCaption'],['picture','queryPanel','modePicture'],
  ]) {
    el(panel).hidden=kind!==mode;
    el(buttonID).setAttribute('aria-pressed',String(kind===mode));
  }
}
el('modeEvidence').onclick=()=>switchFindMode('evidence');
el('modeScreen').onclick=()=>switchFindMode('screen');
el('modeCaption').onclick=()=>switchFindMode('caption');
el('modePicture').onclick=()=>switchFindMode('picture');
el('tryChange').onclick=async()=>{
  const source=await openSample(CODE_MP4,'Original code walkthrough.mp4',null);
  if(!source||active!==source) return;
  switchFindMode('screen');
  el('screenExampleTask').hidden=false;
  el('screenQuery').focus({preventScroll:true});
};
el('tryWords').onclick=async()=>{
  const source=await openSample(SEARCH_VIDEO,'MIT 18.06 · Elimination with matrices.mp4',null);
  if(!source || active!==source) return;
  source.cues=captionsFrom(SEARCH_CAPTIONS,source.duration);
  el('queryPhraseRow').hidden=false;
  switchFindMode('caption');
  el('captionQuery').value='';
  el('captionQuery').placeholder='Try “second pivot”';
  renderCaptions();
  el('captionQuery').focus({preventScroll:true});
};
el('lectureCalculus').onclick = () => openSample(DERIVATIVES_MP4, 'MIT 18.01 · Derivatives.mp4',
  {box:[.854,.157,.918,.259],time:5,label:'Trace the point label P',lectureId:'lectureCalculus'});
el('sample').onclick = ()=>openSample(SAMPLE_MP4,'Original board exercise.mp4',
  {box:[.147,.58,.408,.78],time:12,label:'Trace the new equation'});
const openCode = () => openSample(CODE_MP4,'Original code walkthrough.mp4',
  {box:[.19,.456,.495,.592],time:13,label:'Rewind the code change'});
el('codeExample').onclick = openCode;
async function startExample(open) {
  const source = await open();
  if (source && active === source) return traceSample(true);
}
el('startDemo').onclick = () => startExample(openCode);
el('startBoard').onclick = () => startExample(openAlgebra);
window.addEventListener('beforeunload', event => {
  if (active?.dirty) { event.preventDefault(); event.returnValue = ''; }
});

function jump(at, focus = false) {
  if (!active) return;
  clipPlayback = undefined;
  video.pause();
  video.currentTime = clamp(at, 0, clipEnd(active.duration));
  if (focus) { video.scrollIntoView({block: 'nearest'}); video.focus({preventScroll: true}); }
}
el('back').onclick = () => jump(video.currentTime - 5);
el('forward').onclick = () => jump(video.currentTime + 5);

function updatePlayback() {
  el('keepRecent').disabled = !active || video.currentTime < .1;
  if (!clipPlayback || clipPlayback.source !== active || video.currentTime < clipPlayback.end) return;
  const {end} = clipPlayback;
  clipPlayback = undefined;
  video.pause();
  if (video.currentTime > end) video.currentTime = end;
}
video.addEventListener('timeupdate', updatePlayback);
video.addEventListener('loadeddata', updatePlayback);
video.addEventListener('seeking', () => {
  if (clipPlayback && video.currentTime < clipPlayback.start - .05) clipPlayback = undefined;
});

async function playClip(step) {
  const source = active;
  if (!source || !Number.isFinite(step.before) || !(step.after > step.before)) return;
  video.pause();
  const playback = {source, start:step.before, end:step.after};
  clipPlayback = playback;
  try {
    await seek(video, step.before, source.life.signal);
    if (clipPlayback !== playback) return;
    video.scrollIntoView({block:'nearest'});
    await video.play();
  } catch (error) {
    if (clipPlayback !== playback) return;
    clipPlayback = undefined;
    message('notice', error.message || 'Playback could not start.');
  }
}

el('keepRecent').onclick = () => {
  if (!active || video.currentTime < .1) return;
  video.pause();
  clipPlayback = undefined;
  const after = clamp(video.currentTime, 0, active.duration);
  setPair({before:Math.max(0,after-15),after,origin:'manual'}, true);
  el('prompt').focus({preventScroll:true});
};
el('playClip').onclick = () => playClip(pair);

function renderMap(source) {
  el('mapChapters').setAttribute('aria-pressed', String(mapView === 'chapter'));
  el('mapChanges').setAttribute('aria-pressed', String(mapView === 'change'));
  const items = mapView === 'chapter' ? source.chapters : source.changes;
  for (const item of items) {
    if (item.card) continue;
    item.card = button('', () => jump(item.time, true));
    item.card.className = 'moment-card';
    const label = document.createElement('span');
    label.textContent = item.kind === 'chapter'
      ? clock(item.time) + ' – ' + clock(item.end) : 'Near ' + clock(item.time);
    if (item.preview) item.card.append(item.preview);
    item.card.append(label);
  }
  el('mapCards').replaceChildren(...items.map(item => item.card));
  message('mapStatus', mapView === 'chapter'
    ? items.length + (items.length === 1 ? ' section' : ' sections') + ' across the whole video'
    : source.mapMessage ?? 'Scanning for visual changes…');
}
for (const [id, view] of [['mapChapters','chapter'], ['mapChanges','change']]) {
  el(id).onclick = () => {
    if (!active) return;
    mapView = view;
    renderMap(active);
  };
}
el('cancelMap').onclick = () => active?.mapScan?.abort();
el('videoMap').ontoggle=()=>{
  if(el('videoMap').open && active && !active.mapScan && !active.mapMessage) void indexVideo(active);
};

async function indexVideo(source) {
  const controller = new AbortController();
  const {signal} = controller;
  source.mapScan = controller;
  const reader = makeReader();
  const times = sampleTimes(source.duration);
  el('cancelMap').hidden = false;
  async function addPreview(item) {
    await seek(reader, Math.min(item.time, clipEnd(source.duration)), signal);
    const canvas = snap(reader, 220);
    canvas.setAttribute('aria-hidden', 'true');
    if (item.card) item.card.prepend(canvas);
    else item.preview = canvas;
  }

  try {
    await mediaEvent(reader, 'loadeddata', () => { reader.src = source.url; }, signal);
    for (const chapter of source.chapters) await addPreview(chapter);

    async function inspect(time) {
      await seek(reader, time, signal);
      const canvas = snap(reader, 64);
      const data = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      return {time, ...frameSignature(data, canvas.width, canvas.height)};
    }
    const frames = [];
    for (const time of times) {
      frames.push(await inspect(time));
      if (active === source && mapView === 'change' && frames.length % 20 === 0) {
        message('mapStatus', 'Scanning · ' + Math.round(frames.length / times.length * 100) + '%');
      }
    }
    if (active !== source || signal.aborted) return;
    const changes = findVisualChanges(frames);
    for (const change of changes) source.changes.push(await refineVisualChange(change, inspect));
    const count = source.changes.length;
    source.mapMessage = count ? count + (count === 1 ? ' likely change' : ' likely changes') + ' · approximate times'
      : 'No strong cuts found. Browse chapters or search imported captions.';
    if (mapView === 'change') renderMap(source);
    for (const change of source.changes) await addPreview(change);
  } catch (error) {
    if (active === source) source.mapMessage = signal.aborted ? 'Scan stopped. Chapters remain available.'
      : 'Visual scan unavailable. Use chapters and the player.';
  } finally {
    unload(reader);
    source.mapScan = undefined;
    if (active === source) {
      el('cancelMap').hidden = true;
      if (mapView === 'change') renderMap(source);
    }
  }
}


function videoBounds() {
  const rect = video.getBoundingClientRect();
  const scale = Math.min(rect.width / video.videoWidth, rect.height / video.videoHeight);
  const width = video.videoWidth * scale, height = video.videoHeight * scale;
  return {left: (rect.width - width) / 2, top: (rect.height - height) / 2, width, height, rect};
}

function paintOutline() {
  const area=el('outline'), marks=el('focusMarks');
  const box=drawBox??active?.box;
  const editing=el('region').getAttribute('aria-pressed')==='true';
  const selected=active?.boxOrigin==='result' && pickedMoment?.source===active && pickedMoment?.peak;
  const atMatch=selected && video.paused && Math.abs(video.currentTime-selected.time)<=.25;
  const dimensions=video.videoWidth?videoBounds():null;
  if(atMatch && selected.focusBoxes?.length && !editing && dimensions) {
    const {left,top,width,height}=dimensions;
    while(marks.children.length!==selected.focusBoxes.length) {
      marks.replaceChildren(...selected.focusBoxes.map(()=>document.createElement('span')));
    }
    selected.focusBoxes.forEach(([l,t,r,b],index)=>{
      Object.assign(marks.children[index].style,{left:left+width*l+'px',top:top+height*b+'px',width:width*(r-l)+'px'});
    });
    marks.hidden=false;
  } else marks.hidden=true;
  const isFull=box?.every((v,i)=>v===full[i]);
  const broad=box && (box[2]-box[0])*(box[3]-box[1])>.36;
  area.hidden=!box||!dimensions||Boolean(isFull&&!drawBox)
    || (!editing&&!drawBox&&((selected&&(!atMatch||selected.kind==='screen'))||broad));
  area.className=editing?'':'selection-kept';
  if(area.hidden) return;
  const {left,top,width,height}=dimensions;
  const [x0,y0,x1,y1]=box;
  Object.assign(area.style,{left:left+width*x0+'px',top:top+height*y0+'px',
    width:width*(x1-x0)+'px',height:height*(y1-y0)+'px'});
}

function syncArea() {
  const [x0, y0, x1, y1] = active.box;
  for (const [id, value] of [['left', x0], ['top', y0], ['right', 1 - x1], ['bottom', 1 - y1]]) {
    el(id).value = Math.round(value * 100);
  }
  const cropped = active.box.some((value, i) => Math.abs(value - full[i]) > .0001);
  message('region', cropped ? 'Adjust mark' : 'Mark a detail');
  paintOutline();
}

function closeArea() {
  el('region').setAttribute('aria-pressed', 'false');
  el('areaForm').hidden = true;
  el('drawArea').hidden = true;
  drawStart = drawBox = null;
  paintOutline();
}
el('region').onclick = () => {
  if (el('region').getAttribute('aria-pressed') === 'true') { markingForSearch=false; traceAfterMark=false; cancelRevisionMark(); closeArea(); return; }
  video.pause();
  el('region').setAttribute('aria-pressed', 'true');
  el('areaForm').hidden = el('drawArea').hidden = false;
  paintOutline();
};
el('resetArea').onclick = () => { markingForSearch=false; traceAfterMark=false; cancelRevisionMark(); active.box = [...full]; active.boxOrigin=null; syncArea(); closeArea(); };
el('areaForm').onsubmit = event => {
  event.preventDefault();
  const [a, b, c, d] = ['left', 'top', 'right', 'bottom'].map(id => Number(el(id).value) / 100);
  if (a + c > .96 || b + d > .96) { message('scanStatus', 'Leave at least 4% of the frame on each axis.'); return; }
  active.box = [a, b, 1 - c, 1 - d]; active.boxOrigin='user';
  syncArea(); closeArea(); void completeMarkedSearch();
};

function pointerPoint(event) {
  const {left, top, width, height, rect} = videoBounds();
  return [clamp((event.clientX - rect.left - left) / width, 0, 1),
    clamp((event.clientY - rect.top - top) / height, 0, 1)];
}
el('drawArea').onpointerdown = event => {
  if (event.button !== 0 || !video.videoWidth) return;
  el('drawArea').setPointerCapture(event.pointerId);
  drawStart = pointerPoint(event);
};
el('drawArea').onpointermove = event => {
  if (!drawStart) return;
  const [a, b] = drawStart, [c, d] = pointerPoint(event);
  drawBox = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
  paintOutline();
};
el('drawArea').onpointerup = () => {
  if (drawBox && drawBox[2] - drawBox[0] >= .04 && drawBox[3] - drawBox[1] >= .04) {
    active.box = drawBox; active.boxOrigin='user';
    syncArea(); closeArea(); void completeMarkedSearch();
  } else {
    drawStart = drawBox = null;
    paintOutline();
  }
};
el('drawArea').onpointercancel = () => { drawStart = drawBox = null; paintOutline(); };
window.addEventListener('resize', paintOutline);
window.addEventListener('keydown', event => { if (event.key === 'Escape' && !el('drawArea').hidden) { markingForSearch=false; traceAfterMark=false; cancelRevisionMark(); closeArea(); } });

el('scan').onclick = () => runScan(false);
el('trace').onclick = () => {
  if (active?.box.every((value,i) => value === full[i])) {
    if (el('drawArea').hidden) el('region').click();
    message('scanStatus','Draw a box around the detail you see now, then rewind.');
    return;
  }
  video.pause();
  return runScan(true, video.currentTime, true);
};
function traceSample(showComparison = false) {
  if (!active?.sample) return;
  const {box,time}=active.sample;
  active.box=[...box];
  el('traceMode').value = active.sample.mode ?? 'ink';
  syncArea();
  jump(time);
  return runScan(true,time,showComparison);
}
el('traceExample').onclick = () => traceSample();

function paintTrace(rows, graphic) {
  const panel = el('traceTimeline'), tray = document.createElement('div'), title = document.createElement('h3');
  panel.hidden = false;
  title.textContent = 'Evidence timeline';
  tray.className = 'timeline';
  const stride = Math.max(1, Math.ceil(rows.length / 48));
  const labels = {matches:graphic ? 'Matches marked appearance' : 'Complete selected strokes', earlier:'Earlier appearance', occluded:'Partial, obscured or uncertain', unaligned:'Could not align scene'};
  for (const [index, row] of rows.entries()) {
    if (index % stride && index !== rows.length - 1) continue;
    const name = clock(row.time) + ' · ' + labels[row.state] + (row.why ? ' · ' + row.why : '');
    const cell = button('', () => jump(row.time));
    cell.className = row.state;
    cell.title = name;
    cell.setAttribute('aria-label', name);
    tray.append(cell);
  }
  const key = document.createElement('p');
  key.className = 'trace-key';
  key.textContent = 'Gold: earlier appearance. Green: match. Striped: uncertain. Gray: scene mismatch.';
  panel.replaceChildren(title, tray, key);
}

async function tracePresentation(rows, reference, crop, hit, coarse, start, stop, showComparison, graphic = false) {
  paintTrace(rows, graphic);
  const shifted = ([dx,dy,scale]) => crop.map((x,i) => {
    const center = (crop[i%2] + crop[i%2+2]) / 2;
    return clamp(center + (x-center)*scale + (i%2 ? dy/reference.frame.height : dx/reference.frame.width),0,1);
  });
  const compare = (pair, label, verified) => button(label, () => {
    setPair({before:pair.before,after:pair.after,beforeBox:shifted(pair.earlierShift),
      afterBox:shifted(pair.laterShift),origin:verified && !graphic?'trace':'review'},true);
    el('zoomPair').click();
    el('wipe').open = true;
  });
  if (!hit) {
    const action = () => openRecovery({start, stop, coarse, crop, rows, shifted});
    message('scanStatus', 'The trace could not verify both sides of this edit.');
    el('suggestions').append(button('Review candidate frames', action));
    if (coarse) el('suggestions').append(compare(coarse, 'Inspect unverified pair', false));
    return action();
  }
  message('scanStatus',(graphic ? 'Found two recurring appearances across ' : 'Found an evidence interval of ') + hit.gap.toFixed(1) + ' s. Check the original frames.');
  const action = compare(hit,clock(hit.before)+' → '+clock(hit.after)+' · Compare evidence',true);
  el('suggestions').append(action);
  if (showComparison) action.click();
}

async function runScan(tracing, referenceTime = video.currentTime, showComparison = false) {
  const source = active;
  if (!source || source.scan) return;
  closeArea();
  closeRecovery();
  const length = Math.min(source.duration, Number(el('scanLength').value));
  const at = clamp(referenceTime, 0, clipEnd(source.duration));
  const start = tracing ? Math.max(0, at - length) : clamp(at - length / 2, 0, source.duration - length);
  const stop = tracing ? at : Math.min(start + length, clipEnd(source.duration));
  const crop = [...source.box];
  if (tracing && (crop[2] - crop[0]) * (crop[3] - crop[1]) > .24) {
    message('scanStatus', 'Pause where the detail is visible and mark a smaller area.');
    el('region').focus();
    return;
  }
  const graphic = tracing && el('traceMode').value === 'graphic';
  const ctrl = new AbortController();
  const media = makeReader(), scanner = new EditScan();
  source.scan = ctrl;
  el('scan').disabled = el('trace').disabled = el('traceExample').disabled = true;
  el('traceTimeline').hidden = true;
  el('cancel').hidden = false;
  el('suggestions').replaceChildren();
  message('scanStatus', (tracing ? 'Tracing ' : 'Scanning ') + clock(start) + '–' + clock(stop) + '…');
  try {
    await mediaEvent(media, 'loadeddata', () => { media.src = source.url; }, ctrl.signal);
    const readFrame = async (time, area, limit) => {
      await seek(media, time, ctrl.signal);
      const frame = snap(media, limit, area);
      const bytes = frame.getContext('2d').getImageData(0, 0, frame.width, frame.height).data;
      const {width, height} = frame;
      return graphic ? {bytes,width,height,time} : tracePixels(bytes,width,height,time);
    };
    let reference, signature;
    if (tracing) {
      const selected = await readFrame(at,full,320);
      reference = graphic ? regionReference(selected,crop) : traceReference(selected,crop);
      signature = graphic ? reference : evidenceReference(selected,crop);
      if (!reference || !signature) {
        if (active === source) {
          message('scanStatus', 'This selection has too little text evidence. Try Color & graphics or compare frames yourself.');
          el('suggestions').append(button('Review candidate frames', () =>
            openRecovery({start, stop, crop, rows:[], shifted:() => crop})));
        }
        return;
      }
    }
    const rows = [], coarseRows = [];
    const samples = Math.floor((stop - start) * 2) + 1;
    // Align the trace sample grid to the reference so that the final two samples
    // test the visual state near exactly where the student paused.
    for (let index = 0; index < samples; index++) {
      const time = tracing ? stop - (samples - 1 - index) / 2 : start + index / 2;
      const pixels = await readFrame(time, tracing ? full : crop, tracing ? 320 : 240);
      if (graphic) rows.push(regionObservation(reference, pixels));
      else if (tracing) {
        const coarse = traceFrame(reference,pixels);
        coarseRows.push(coarse);
        rows.push(verifyFrame(signature,pixels,coarse));
      }
      else scanner.push(pixels);
      if (index % 6 === 0 && active === source) message('scanStatus', (tracing ? 'Tracing ' : 'Scanning ') + (index + 1) + ' of ' + samples + ' frames…');
    }
    if (active !== source || ctrl.signal.aborted) return;
    if (graphic) {
      const hit = corroborateRegionPair(reference, rows, appearanceBracket(rows));
      await tracePresentation(rows,reference,crop,hit,null,start,stop,showComparison,true);
      return;
    }
    if (tracing) {
      const hit=appearanceBracket(rows), coarse=appearanceBracket(coarseRows);
      const result=await refineEvidence(hit,async time=>{
        const frame=await readFrame(time,full,320);
        return verifyFrame(signature,frame,traceFrame(reference,frame));
      });
      if(active===source && !ctrl.signal.aborted){
        await tracePresentation([...rows,...result.probes].sort((a,b)=>a.time-b.time),reference,crop,result.hit,coarse,start,stop,showComparison);
      }
      return;
    }
    const results = scanner.results();
    const shown = results.length > 12
      ? [...results].sort((a, b) => b.score - a.score).slice(0, 12).sort((a, b) => a.time - b.time) : results;
    message('scanStatus', results.length
      ? (shown.length < results.length ? 'Showing 12 of ' : '') + results.length +
        (results.length === 1 ? ' possible change' : ' possible changes') + '. Compare the frames to confirm.'
      : 'No stable edit found in ' + clock(start) + '–' + clock(stop) + '. Browse nearby frames to choose your own pair.');
    if (!results.length) el('suggestions').append(button('Check frames from this scan', () =>
      openRecovery({start, stop, crop, rows:[]})));
    for (const result of shown) {
      const [cx0, cy0, cx1, cy1] = crop, [x0, y0, x1, y1] = result.box;
      const box = [cx0 + x0 * (cx1 - cx0), cy0 + y0 * (cy1 - cy0), cx0 + x1 * (cx1 - cx0), cy0 + y1 * (cy1 - cy0)];
      el('suggestions').append(button(clock(result.time) + ' · Possible ' + result.kind, () => {
        setPair({before: result.before, after: result.after, box, origin: 'scan'}, true);
      }));
    }
  } catch (error) {
    if (active === source) message('scanStatus', ctrl.signal.aborted
      ? 'Scan stopped. Browse nearby frames to choose your own pair.' : error.message + ' You can still mark frames from playback.');
  } finally {
    unload(media);
    source.scan = null;
    if (active === source) {
      el('scan').disabled = el('trace').disabled = el('traceExample').disabled = false;
      el('cancel').hidden = true;
    }
  }
}
el('cancel').onclick = () => active?.scan?.abort();

function closeRecovery() {
  recovery = undefined;
  el('recovery').hidden = true;
}

async function openRecovery({start, stop, coarse, crop, rows, shifted}) {
  const grid = Array.from({length:5}, (_, i) => stop - Math.round((stop-start)*(4-i)/2)/2);
  const aroundHint = coarse ? [coarse.before, (coarse.before+coarse.after)/2, coarse.after] : [];
  const state = {source:active, start, stop, crop, rows, shifted, cards:[], selected:null, before:null, after:null};
  recovery = state;
  el('recoveryFrames').replaceChildren();
  el('recovery').hidden = false;
  el('recovery').scrollIntoView({block:'nearest'});
  el('recoveryTitle').focus({preventScroll:true});
  await loadRecoveryFrames(state,[...grid,...aroundHint]);
}

function newRecoveryTimes(state,times) {
  const possibilities=times.map(t=>Math.round(clamp(t,state.start,state.stop)*1000)/1000);
  return [...new Set(possibilities)].sort((a,b)=>a-b)
    .filter(time=>!state.cards.some(card=>Math.abs(card.time-time)<.001))
    .slice(0,18-state.cards.length);
}

function nearbyRecoveryTimes(state) {
  if(!state.selected) return [];
  const time=state.selected.time;
  return newRecoveryTimes(state,[-1.5,-.5,.5,1.5].map(delta=>time+delta));
}

async function loadRecoveryFrames(state,times) {
  const {source,rows,crop,shifted}=state;
  const tray=el('recoveryFrames');
  state.loading=true;
  updateRecovery(state);
  try {
    for(const time of newRecoveryTimes(state,times)) {
      if(recovery!==state || source!==active) return;
      const row=rows.find(r=>Math.abs(r.time-time)<.001);
      const box=shifted && (row?.state==='earlier' || row?.state==='matches')
        ? shifted([row.dx??0,row.dy??0,row.scale??1]) : crop;
      const still=await queuedStill(source,time,880);
      if(recovery!==state || source!==active) return;
      const canvas=document.createElement('canvas');
      drawComparison(canvas,still,box,true);
      canvas.setAttribute('aria-hidden','true');
      const label=document.createElement('span');
      const card={time,box,label};
      card.button=button('',()=>{
        state.selected=card;
        jump(time);
        updateRecovery(state);
      });
      card.button.append(canvas,label);
      state.cards.push(card);
      if(state.cards.length===1 || state.cards.at(-2).time<=time) tray.append(card.button);
      else {
        state.cards.sort((a,b)=>a.time-b.time);
        tray.replaceChildren(...state.cards.map(item=>item.button));
      }
      updateRecovery(state);
    }
  } catch(error) {
    if(recovery===state && source===active) state.error=error.message;
  } finally {
    state.loading=false;
    if(recovery===state && source===active) updateRecovery(state);
  }
}

el('recoveryMore').onclick=()=>{
  if(!recovery || recovery.loading) return;
  return loadRecoveryFrames(recovery,nearbyRecoveryTimes(recovery));
};

function updateRecovery(state) {
  const {selected, before, after} = state;
  for (const card of state.cards) {
    card.button.setAttribute('aria-pressed', String(selected === card));
    card.label.textContent = clock(card.time) + (before === card ? ' · Before' : after === card ? ' · After' : '');
  }
  el('recoveryBefore').disabled = !selected || Boolean(after && selected.time >= after.time);
  el('recoveryAfter').disabled = !selected || Boolean(before && selected.time <= before.time);
  el('recoveryCompare').disabled = !before || !after;
  el('recoveryMore').disabled = state.loading || !nearbyRecoveryTimes(state).length;
  message('recoveryStatus', [before && 'Before ' + clock(before.time), after && 'After ' + clock(after.time)]
    .filter(Boolean).join(' · ') || state.error || (state.loading ? 'Loading source frames…' : 'Choose a frame to inspect its spot in the recording.'));
  const caption = selected && captionAt(state.source, selected.time);
  if (caption) message('recoveryStatus', el('recoveryStatus').textContent + ' · ' + caption);
}

for (const side of ['before', 'after']) {
  el('recovery' + (side === 'before' ? 'Before' : 'After')).onclick = () => {
    if (!recovery?.selected) return;
    recovery[side] = recovery.selected;
    updateRecovery(recovery);
  };
}
el('recoveryCompare').onclick = () => {
  const {before, after, source} = recovery ?? {};
  if (source !== active || !before || !after || before.time >= after.time) return;
  setPair({before:before.time, after:after.time, beforeBox:before.box, afterBox:after.box,
    origin:'manual'}, true);
  el('zoomPair').click();
};

async function openStrip(center, moveFocus = true) {
  const source = active;
  if (!source) return;
  const id = ++stripRequest;
  const selection = source.box.some((value,i) => value !== full[i]) ? [...source.box] : null;
  video.pause();
  stripCenter = clamp(center, 0, clipEnd(source.duration));
  el('filmstrip').hidden = false;
  if (moveFocus) {
    el('filmstrip').scrollIntoView({block: 'nearest'});
    el('browseTitle').focus({preventScroll: true});
  }
  el('frames').replaceChildren();
  el('stripBefore').disabled = el('stripAfter').disabled = true;
  const times = [...new Set([-6, -3, 0, 3, 6].map(dt => clamp(stripCenter + dt, 0, clipEnd(source.duration))))];
  el('earlier').disabled = stripCenter <= 0;
  el('later').disabled = stripCenter >= clipEnd(source.duration);
  message('stripStatus', 'Loading frames around ' + clock(stripCenter) + '…');
  function select(at, choice) {
    jump(at);
    for (const node of el('frames').children) node.setAttribute('aria-current', String(choice === node));
    message('stripStatus', 'Previewing ' + clock(at) + '. Use the player controls or the mark buttons.');
    el('stripBefore').disabled = el('stripAfter').disabled = false;
  }
  for (const at of times) {
    try {
      if (id !== stripRequest || source !== active) return;
      const still = await queuedStill(source, at, 360);
      if (id !== stripRequest || source !== active) return;
      if (selection) outlineFrame(still, selection);
      const pick = button('', () => select(at, pick));
      const time = document.createElement('span');
      time.textContent = clock(at);
      pick.append(still, time);
      el('frames').append(pick);
    } catch (error) {
      if (id === stripRequest && source === active) message('stripStatus', error.message);
      return;
    }
  }
  if (id === stripRequest) message('stripStatus', 'Frames around ' + clock(stripCenter));
}
el('nearby').onclick = () => openStrip(video.currentTime);
el('earlier').onclick = () => openStrip(stripCenter - 9, false);
el('later').onclick = () => openStrip(stripCenter + 9, false);
el('hideFrames').onclick = () => {
  stripRequest++;
  el('filmstrip').hidden = true;
  el('nearby').focus();
};

function setPair(next, focus = false) {
  zoomComparison = false;
  el('prompt').value = next.prompt ?? '';
  el('notes').value = next.notes ?? '';
  updatePair(next);
  if (focus) {
    el('comparison').scrollIntoView({block: 'nearest'});
    el('compareTitle').focus({preventScroll: true});
  }
}

function updatePair(next) {
  pair = {...next};
  const request = ++pairRequest;
  const source = active;
  const visible = Number.isFinite(pair.before) || Number.isFinite(pair.after);
  const valid = Number.isFinite(pair.before) && Number.isFinite(pair.after) && pair.before < pair.after;
  el('comparison').hidden = !visible;
  el('clipStrip').hidden = !visible;
  el('reviewClip').disabled = !valid;
  message('clipBounds', (Number.isFinite(pair.before) ? 'In ' + clock(pair.before) : 'Set in')
    + ' · ' + (Number.isFinite(pair.after) ? 'Out ' + clock(pair.after) : 'Set out'));
  el('saveStep').disabled = el('makeChallenge').disabled = el('playClip').disabled = !valid;
  el('pinpoint').disabled = !valid || pair.after - pair.before <= .5;
  el('zoomPair').disabled = !valid || !(pair.box || (pair.beforeBox && pair.afterBox));
  el('zoomPair').setAttribute('aria-pressed', String(zoomComparison));
  message('zoomPair', zoomComparison ? 'Show full frames' : 'Zoom to highlight');
  message('saveStep', pair.id ? 'Update clip' : 'Save clip');
  const label = pair.origin === 'scan' ? 'Scan suggestion. Review the outlined region against both full source frames.' : pair.origin === 'trace' ? 'Trace suggestion. Compare the marked regions in their original frames.' : pair.origin === 'review' ? 'Unverified comparison. Check both source frames before keeping this pair.' : 'Frames selected by you.';
  message('pairStatus', !visible ? '' : valid ? label : 'Set the start and end of the clip in chronological order.');
  const wipe = el('wipe'), wipeStills = {};
  wipe.hidden = true;
  for (const side of ['before', 'after']) {
    const canvas = el(side + 'Frame'), empty = el(side + 'Empty');
    const jumpButton = el(side === 'before' ? 'jumpBefore' : 'jumpAfter');
    const at = pair[side], box = pair[side + 'Box'] ?? pair.box;
    showPairCaption(side, at);
    jumpButton.disabled = !Number.isFinite(at);
    jumpButton.textContent = Number.isFinite(at) ? 'Jump to ' + clock(at) : 'Jump';
    jumpButton.onclick = () => jump(at, true);
    canvas.hidden = true;
    empty.hidden = false;
    empty.textContent = Number.isFinite(at) ? 'Loading ' + clock(at) + '…' : 'Choose the ' + side + ' frame';
    if (!Number.isFinite(at)) continue;
    queuedStill(source, Math.min(at, clipEnd(source.duration)), 880).then(still => {
      if (request !== pairRequest || source !== active) return;
      drawComparison(canvas, still, box, zoomComparison);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', (side === 'before' ? 'Before' : 'After') + ' source frame at ' + clock(at));
      canvas.hidden = false;
      empty.hidden = true;
      if (box && valid) {
        wipeStills[side] = {still,box};
        if (wipeStills.before && wipeStills.after) {
          renderWipe(wipeStills);
          wipe.hidden = false;
        }
      }
    }).catch(error => { if (request === pairRequest && active === source) empty.textContent = error.message; });
  }
}

function renderWipe(stills) {
  const {still,box} = stills.after;
  const x = (box[2] - box[0]) * still.width, y = (box[3] - box[1]) * still.height;
  const scale = Math.min(2, 600 / Math.max(x,y));
  for (const [side,id] of [['before','wipeBefore'],['after','wipeAfter']]) {
    const {still,box} = stills[side], canvas = el(id);
    const [left, top, right, bottom] = box;
    canvas.width = Math.max(1,Math.round(x * scale));
    canvas.height = Math.max(1,Math.round(y * scale));
    canvas.getContext('2d').drawImage(still,left*still.width,top*still.height,
      (right-left)*still.width,(bottom-top)*still.height,0,0,canvas.width,canvas.height);
  }
}

el('wipeAmount').oninput = event => {
  el('wipeAfter').style.clipPath = 'inset(0 ' + (100 - Number(event.target.value)) + '% 0 0)';
};

function drawComparison(canvas, still, box, zoom) {
  const view = zoom && box ? paddedBox(box) : full;
  const [left,top,right,bottom] = view;
  const width = (right-left) * still.width, height = (bottom-top) * still.height;
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  canvas.getContext('2d').drawImage(still, left * still.width, top * still.height, width, height, 0, 0, canvas.width, canvas.height);
  if (box) {
    outlineFrame(canvas, box.map((value,i) => (value-view[i%2])/(view[i%2+2]-view[i%2])));
  }
}

function paddedBox([left,top,right,bottom]) {
  const horizontal = Math.max(.045,(right-left)*.35), vertical = Math.max(.045,(bottom-top)*.45);
  return [Math.max(0,left-horizontal),Math.max(0,top-vertical),Math.min(1,right+horizontal),Math.min(1,bottom+vertical)];
}

function outlineFrame(canvas, [left,top,right,bottom]) {
  const ctx = canvas.getContext('2d'), {width,height} = canvas;
  ctx.lineWidth = Math.max(2,width/200);
  ctx.strokeStyle = '#10221b';
  ctx.strokeRect(left*width-2,top*height-2,(right-left)*width+4,(bottom-top)*height+4);
  ctx.strokeStyle = '#ffda72';
  ctx.strokeRect(left*width,top*height,(right-left)*width,(bottom-top)*height);
}

el('zoomPair').onclick = () => {
  zoomComparison = !zoomComparison;
  updatePair(pair);
};

function mark(side, focus) {
  video.pause();
  clipPlayback = undefined;
  const box = active.box.some((value,i) => value !== full[i]) ? [...active.box] : undefined;
  setPair({...pair, [side]: clamp(video.currentTime, 0, active.duration),
    origin: 'manual', box, beforeBox: undefined, afterBox: undefined, prompt: el('prompt').value, notes: el('notes').value}, focus);
  if (!focus) message('stripStatus', (side === 'before' ? 'Before' : 'After') + ' marked at ' + clock(video.currentTime) + '.');
}
el('markBefore').onclick = () => mark('before', false);
el('markAfter').onclick = () => mark('after', false);
el('reviewClip').onclick = () => {
  el('comparison').scrollIntoView({block:'nearest'});
  el('prompt').focus({preventScroll:true});
};
el('stripBefore').onclick = () => mark('before', false);
el('stripAfter').onclick = () => mark('after', true);
el('resetPair').onclick = () => { setPair({}); el('markBefore').focus(); };

el('pinpoint').onclick = () => {
  video.pause();
  bracket = startBracket(pair.before, pair.after);
  el('pinpointDialog').showModal();
  void renderProbe();
};
el('pinpointDialog').addEventListener('close', () => { probeRequest++; });
const probeChoices = ['probeLater', 'probeEarlier', 'probeBlocked'];
async function renderProbe() {
  const source = active, request = ++probeRequest, at = probeTime(bracket);
  const frame = el('probeFrame');
  const area = 'Between ' + clock(bracket.before) + ' and ' + clock(bracket.after) + '. ';
  el('probeUndo').disabled = !bracket.history.length;
  el('useBracket').disabled = bracket.before === pair.before && bracket.after === pair.after;
  frame.hidden = true;
  for (const id of probeChoices) el(id).disabled = true;
  if (at === null) {
    message('bracketStatus', area + (bracket.after - bracket.before <= .5
      ? 'Narrowed to half a second or less.' : 'Candidate frames are obscured. Keep the current pair or undo.'));
    return;
  }
  message('bracketStatus', area + 'Loading ' + clock(at) + '…');
  try {
    const still = await queuedStill(source, clamp(at, 0, clipEnd(source.duration)), 880);
    if (request !== probeRequest || !el('pinpointDialog').open) return;
    frame.width = still.width; frame.height = still.height;
    frame.getContext('2d').drawImage(still, 0, 0);
    frame.setAttribute('aria-label', 'Candidate source frame at ' + clock(at));
    frame.hidden = false;
    message('bracketStatus', area + 'Candidate at ' + clock(at) + '.');
    for (const id of probeChoices) el(id).disabled = false;
  } catch (error) {
    if (request === probeRequest) message('bracketStatus', area + error.message);
  }
}
for (const [id, choice] of [...probeChoices.map((id, i) => [id, ['later', 'earlier', 'blocked'][i]]), ['probeUndo', 'undo']]) {
  el(id).onclick = () => {
    bracket = moveBracket(bracket, choice);
    void renderProbe();
  };
}
el('useBracket').onclick = () => {
  el('pinpointDialog').close();
  setPair({...pair, before: bracket.before, after: bracket.after, origin: 'manual', box: pair.box ?? (active.box.some((x, i) => x !== full[i]) ? [...active.box] : undefined),
    beforeBox: bracket.before === pair.before ? pair.beforeBox : undefined,
    afterBox: bracket.after === pair.after ? pair.afterBox : undefined,
    prompt: el('prompt').value, notes: el('notes').value}, true);
};

el('savePair').onsubmit = event => {
  event.preventDefault();
  if (!active || el('saveStep').disabled) return;
  const step = {...pair, id: pair.id ?? crypto.randomUUID(), prompt: el('prompt').value.trim(), notes: el('notes').value.trim()};
  const index = active.steps.findIndex(item => item.id === step.id);
  if (index < 0 && active.steps.length >= 2000) {
    message('pairStatus', 'This video already has 2,000 clips.');
    return;
  }
  if (index < 0) active.steps.push(step);
  else active.steps[index] = step;
  persistLocalClips(active);
  renderSaved();
  updatePair(step);
  message('pairStatus', active.dirty ? 'Clip kept for this session. Export the session to keep it after closing.'
    : 'Clip saved in this browser. Reopen the same video to retrieve it.');

};

function localClipKey(source) {
  return 'boardlink:clips:' + source.key;
}
function reopenLocalClips(source) {
  try {
    const entry = localStorage.getItem(localClipKey(source));
    return entry ? validatedSteps(JSON.parse(entry), source) : [];
  } catch {
    return [];
  }
}
function persistLocalClips(source) {
  try {
    const {key, duration, steps} = source;
    localStorage.setItem(localClipKey(source), JSON.stringify({version:16, key, duration, steps}));
    source.dirty = false;
  } catch {
    source.dirty = true;
  }
}

function renderSaved() {
  const list = el('saved');
  list.replaceChildren();
  message('numSaved', active.steps.length ? '(' + active.steps.length + ')' : '');
  el('export').disabled = !active.steps.length;
  for (const step of [...active.steps].sort((a, b) => a.before - b.before)) {
    const row = document.createElement('div');
    row.className = 'saved-row';
    const name = step.prompt || clock(step.before) + ' – ' + clock(step.after);
    const edit = button(name, () => setPair(step, true));
    edit.className = 'saved-name';
    const range = document.createElement('span');
    range.className = 'saved-range';
    range.textContent = clock(step.before) + ' – ' + clock(step.after);
    if (step.prompt) edit.append(range);
    row.append(edit, button('Play clip', () => playClip(step)), button('Recall', () => openRecall(step)));
    list.append(row);
  }
}

function openRecall(step) {
  recallStep = step;
  recallRequest++;
  message('recallPrompt', step.prompt || 'What changed between these frames?');
  message('recallAnswer', step.notes || 'Use the source frames to check your prediction.');
  message('recallContext', 'Predict what changes, then compare your answer with the source.');
  el('prediction').value = '';
  for (const id of ['recallAnswer', 'openRecallPair', 'recallBefore', 'recallAfter', 'recallAfterFigure', 'replayStep', 'stepReplay']) el(id).hidden = true;
  el('reveal').hidden = false;
  el('recall').showModal();
  void paintRecall('Before', step.before);
}
async function paintRecall(side, at) {
  const source = active, request = recallRequest, canvas = el('recall' + side);
  try {
    const still = await queuedStill(source, clamp(at, 0, clipEnd(source.duration)), 420);
    if (request !== recallRequest || !el('recall').open || active !== source) return;
    canvas.width = still.width; canvas.height = still.height;
    canvas.getContext('2d').drawImage(still, 0, 0);
    canvas.setAttribute('aria-label', side + ' source frame at ' + clock(at));
    canvas.hidden = false;
  } catch (error) {
    if (request === recallRequest && el('recall').open) message('recallContext', error.message);
  }
}
const stepReplay = el('stepReplay');
el('recall').addEventListener('close', () => {
  recallRequest++;
  el('prediction').value = '';
  stepReplay.pause();
  unload(stepReplay);
});
stepReplay.addEventListener('timeupdate', () => {
  if (recallStep && stepReplay.currentTime >= recallStep.after) stepReplay.pause();
});
el('replayStep').onclick = async () => {
  const request = recallRequest;
  try {
    stepReplay.hidden = false;
    if (stepReplay.src !== active.url) {
      await mediaEvent(stepReplay,'loadeddata',() => { stepReplay.src = active.url; },active.life.signal);
    }
    if (!el('recall').open || request !== recallRequest) return;
    await seek(stepReplay,recallStep.before,active.life.signal);
    if (!el('recall').open || request !== recallRequest) return;
    await stepReplay.play();
  } catch {
    if (request === recallRequest) message('recallContext','Playback could not start. The two source frames and source jumps remain available.');
  }
};
el('reveal').onclick = () => {
  el('recallAnswer').hidden = el('openRecallPair').hidden = el('recallAfterFigure').hidden = el('replayStep').hidden = false;
  el('reveal').hidden = true;
  el('openRecallPair').focus();
  void paintRecall('After', recallStep.after);
};
el('openRecallPair').onclick = () => {
  el('recall').close();
  setPair(recallStep, true);
};

function downloadJson(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

el('export').onclick = () => {
  const {key, duration, file, steps} = active;
  downloadJson({version: 16, key, duration, steps}, file.name.replace(/\.[^.]+$/, '') + '.boardlink.json');
  active.dirty = false;
  message('sessionStatus', 'Session file prepared. Reopen it with this video to continue.');
};

el('makeChallenge').onclick = () => {
  message('challengePreview', el('prompt').value.trim() || 'What changed between these two frames?');
  el('includeAnswer').checked = false;
  el('includeAnswer').disabled = !el('notes').value.trim();
  el('challengeDialog').showModal();
};
el('downloadChallenge').onclick = () => {
  const draft = {...pair, prompt: el('prompt').value.trim(), notes: el('notes').value.trim()};
  const card = makeChallenge(active, draft, el('includeAnswer').checked, crypto.randomUUID());
  downloadJson(card, 'Boardlink challenge.json');
  el('challengeDialog').close();
  message('pairStatus', 'Challenge file prepared.');
};
function showChallenge() {
  if (!active || pendingChallenge.key !== active.key) {
    message('notice', 'Challenge loaded. Open your copy of the same original recording to review it.');
    return;
  }
  try {
    const step = readChallenge(pendingChallenge, active);
    pendingChallenge = null;
    message('notice', 'Challenge opened against your local recording.');
    openRecall(step);
  } catch (error) {
    pendingChallenge = null;
    message('notice', error.message);
  }
}
el('challengeFile').onchange = async event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 16000) throw new Error('This challenge file is too large.');
    const value = JSON.parse(await file.text());
    readChallenge(value);
    pendingChallenge = value;
    showChallenge();
  } catch (error) {
    message('notice', error instanceof SyntaxError ? 'Choose a Boardlink challenge JSON file.' : error.message);
  }
};

el('restore').onchange = async event => {
  const [file] = event.target.files, source = active;
  event.target.value = '';
  if (!file || !source) return;
  try {
    if (file.size > 5000000) throw new Error('This session file is too large.');
    const steps = validatedSteps(JSON.parse(await file.text()), source);
    if (source !== active) return;
    const known = new Set(source.steps.map(step => step.id));
    const fresh = steps.filter(step => !known.has(step.id));
    if (source.steps.length + fresh.length > 2000) throw new Error('This import would exceed 2,000 clips.');
    source.steps.push(...fresh);
    persistLocalClips(source);
    renderSaved();
    message('sessionStatus', fresh.length ? 'Imported ' + fresh.length + (fresh.length === 1 ? ' clip.' : ' clips.')
      : 'These clips are already saved.');
  } catch (error) {
    if (source === active) message('sessionStatus', error instanceof SyntaxError ? 'Choose a Boardlink session JSON file.' : error.message);
  }
};

const seconds = text => text.replace(',', '.').split(':').reduce((sum, value) => sum * 60 + Number(value), 0);
function captionsFrom(text, duration) {
  return text.replace(/\r/g, '').split(/\n\s*\n/).flatMap(block => {
    const match = block.match(/(?:^|\n)\s*((?:\d+:)?\d{2}:\d{2}[.,]\d+)\s+-->\s+((?:\d+:)?\d{2}:\d{2}[.,]\d+)[^\n]*\n([\s\S]+)/);
    if (!match) return [];
    const a = seconds(match[1]), b = seconds(match[2]);
    const line = match[3].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    return a < duration && b > a && line ? [{a, b, line}] : [];
  }).sort((a, b) => a.a - b.a);
}

function renderCaptions() {
  const list = el('captionResults');
  list.replaceChildren();
  const query = el('captionQuery').value.trim().toLowerCase();
  const source=active;
  const matches = source.cues.filter(cue => cue.line.toLowerCase().includes(query));
  if(!source.cues.length) message('captionResults','Open a caption file to search this recording.');
  for (const cue of matches.slice(0, query?40:8)) {
    const li = document.createElement('li');
    const row=button('',()=>activateResult(source,{start:cue.a,end:Math.min(source.duration,cue.b),
      peak:{time:cue.a,box:full,kind:'caption',text:cue.line}},row,true));
    row.className='screen-hit';
    const time=document.createElement('time');time.textContent=clock(cue.a);
    const text=document.createElement('span');text.textContent=cue.line;
    row.append(time,text);li.append(row);
    list.append(li);
  }
  if (query && !matches.length) message('captionResults', 'No matching caption.');
  if (matches.length > (query?40:8)) {
    const li = document.createElement('li');
    li.textContent = query?'Showing the first 40 matches. Search to narrow the list.':'Search to find a later caption.';
    list.append(li);
  }
  updateCaption();
}
function captionAt(source, time) {
  return source?.cues.filter(cue => cue.a <= time && cue.b > time).map(cue => cue.line).join(' ') ?? '';
}
function showPairCaption(side, at) {
  const text = captionAt(active, at);
  const caption = el(side + 'Caption');
  caption.hidden = !text;
  caption.textContent = text;
}
function updateCaption() {
  const text=captionAt(active,video.currentTime);
  const caption=el('liveCaption');
  el('captionReader').hidden=!active?.cues.length;
  if(active?.cues.length) {
    const now=video.currentTime;
    el('previousCue').disabled=!active.cues.some(cue=>cue.b<=now);
    el('nextCue').disabled=!active.cues.some(cue=>cue.a>now+.03);
    el('playCue').disabled=!active.cues.some(cue=>cue.a<=now && now<cue.b);
  }
  if(caption.textContent!==text) caption.textContent=text;
  if(pickedMoment?.source===active && active) paintOutline();
}
function goToCaption(direction) {
  if(!active?.cues.length) return;
  const now=video.currentTime;
  const target=direction>0 ? active.cues.find(cue=>cue.a>now+.03) : active.cues.findLast(cue=>cue.b<=now);
  if(target) jump(Math.min(target.b-.005,target.a+.04));
}
el('previousCue').onclick=()=>goToCaption(-1);
el('nextCue').onclick=()=>goToCaption(1);
el('playCue').onclick=()=>{
  const now=video.currentTime;
  const cue=active?.cues.findLast(item=>item.a<=now && now<item.b);
  if(cue) return playClip({before:cue.a,after:Math.min(active.duration,cue.b)});
};
el('captionQuery').oninput = renderCaptions;
video.addEventListener('timeupdate', updateCaption);
el('captions').onchange = event => {
  const [file]=event.target.files;
  event.target.value='';
  return importCaptionFile(file,active);
};
function applySourceCaptions(source,cues,generated=false) {
  if(source!==active) return;
  if(!cues.length) throw new Error('No valid captions fall inside the recording.');
  source.cues=cues;
  el('queryPhraseRow').hidden=false;
  for (const side of ['before', 'after']) showPairCaption(side, pair[side]);
  refreshRevisionCaptions();
  if (recovery?.source===source) updateRecovery(recovery);
  el('captionQuery').value='';
  const origin=el('captionOriginStatus');
  origin.hidden=!generated;
  origin.textContent=generated?'Generated on this device. Check technical terms against the recording.':'';
  renderCaptions();
}

async function importCaptionFile(file,source) {
  if(!file||!source) return;
  try {
    if(file.size>5000000) throw new Error('Caption file is too large.');
    const cues=captionsFrom(await file.text(),source.duration);
    if(captionJob?.source===source) resetCaptionGenerator();
    applySourceCaptions(source,cues);
  } catch(error) {
    if(source===active) message('captionResults',error.message);
  }
}

function mathView(isMath) {
  el('study').hidden = isMath;
  el('math').hidden = !isMath;
  el('collection').hidden=true;
  el('showCollection').setAttribute('aria-pressed','false');
  el('showMath').setAttribute('aria-pressed', String(isMath));
  el('showStudy').setAttribute('aria-pressed', String(!isMath));
  if (isMath) video.pause();
}
el('showStudy').onclick = () => mathView(false);
el('showMath').onclick = () => mathView(true);
const mathFields = {
  relation:['Original relation','Proposed relation','(x^2-1)/(x-1) = 2','x+1 = 2',
    'Use x, ^, *, /, parentheses, and explicit multiplication. Supported relations are =, !=, <, <=, >, >=.'],
  derivative:['Original function','Proposed derivative','1/(x-2)','-1/(x-2)^2',
    'Use x, ^, *, /, parentheses, and explicit multiplication. The checker tracks the domain.'],
  convex:['Hessian matrix, rows separated by semicolons','','2, 1; 1, 2','',
    'Enter a symmetric matrix up to 4 × 4. Entries may be exact fractions or finite decimals.'],
  schur:['Full symmetric block matrix','Proposed complement (optional)','2, 1; 1, 3','5/2',
    'Split the matrix after the chosen leading block. The check uses exact fractions and verifies the positive-definiteness condition.'],
  row:['Earlier augmented rows','Proposed augmented row','2, 1, 5; 1, -1, 4','3, 0, 9',
    'Use comma-separated entries and semicolons between earlier rows. Put the right-hand side last. For 2x + y = 5, enter 2, 1, 5.'],
};
el('mathMode').onchange = () => {
  const [left,right,a,b,help]=mathFields[el('mathMode').value];
  el('leftMathLabel').querySelector('span').textContent=left;
  el('rightMathLabel').querySelector('span').textContent=right;
  el('rightMathLabel').hidden=!right;
  el('mathAssumptionsLabel').hidden=!['relation','derivative'].includes(el('mathMode').value);
  el('mathBlockLabel').hidden=el('mathMode').value!=='schur';
  el('mathSourceReferences').hidden=true;
  el('mathA').placeholder=a;
  el('mathB').placeholder=b;
  message('mathHelp',help);
  message('mathResult','');
};
el('mathForm').onsubmit = event => {
  event.preventDefault();
  try {
    message('mathResult', checkMath(el('mathMode').value, el('mathA').value, el('mathB').value, el('mathAssumptions').value, Number(el('mathBlock').value)));
  } catch (error) {
    message('mathResult', error.message);
  }
};
