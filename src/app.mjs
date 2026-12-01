import {EditScan} from './detector.mjs';
import {checkMath} from './math.mjs';
import {validatedSteps, makeChallenge, readChallenge} from './records.mjs';
import {moveBracket, probeTime, startBracket} from './bracket.mjs';
import {appearanceBracket, traceFrame, traceReference, tracePixels} from './trace.mjs';
import {evidenceReference} from './evidence-features.mjs';
import {refineEvidence, verifyFrame} from './evidence.mjs';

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

function queuedStill(source, at, size) {
  const work = source.stills.then(async () => {
    await seek(source.reader, at, source.life.signal);
    return snap(source.reader, size);
  });
  source.stills = work.catch(() => {});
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
      active.life.abort();
      active.scan?.abort();
      unload(active.reader);
      URL.revokeObjectURL(active.url);
    }
    video.pause();
    active = {file, url, reader, duration, key, life, sample, stills: Promise.resolve(), box: [...full], cues: [], steps: [], dirty: false};
    video.src = url;
    video.load();
    el('workspace').hidden = false;
    el('empty').hidden = true;
    el('filmstrip').hidden = true;
    stripRequest++;
    closeArea();
    syncArea();
    setPair({});
    el('captionQuery').value = '';
    renderSaved();
    renderCaptions();
    message('sourceTitle', file.name.replace(/\.[^.]+$/, ''));
    message('notice', 'Open any moment or scan for a change. Everything runs locally in this browser.');
    message('sessionStatus', '');
    message('scanStatus', '');
    el('suggestions').replaceChildren();
    el('scan').disabled = el('trace').disabled = el('traceExample').disabled = false;
    el('traceTimeline').hidden = true;
    el('traceExample').hidden = !sample;
    if (sample) message('traceExample',sample.label);
    el('cancel').hidden = true;
    if (pendingChallenge) showChallenge();
  } catch (error) {
    unload(reader);
    URL.revokeObjectURL(url);
    if (request === loadRequest) message('notice', error.message);
  }
}

el('videoFile').onchange = event => {
  const [file] = event.target.files;
  event.target.value = '';
  void openRecording(file);
};
function openSample(bytes,name,sample){
  const content=Uint8Array.from(atob(bytes),character=>character.charCodeAt(0));
  return openRecording(new File([content],name,{type:'video/mp4'}),{sample});
}
el('sample').onclick = ()=>openSample(SAMPLE_MP4,'Original board exercise.mp4',
  {box:[.147,.58,.408,.78],time:12,label:'Trace the new equation'});
el('codeExample').onclick = ()=>openSample(CODE_MP4,'Original code walkthrough.mp4',
  {box:[.19,.456,.495,.592],time:13,label:'Trace the new code'});
window.addEventListener('beforeunload', event => {
  if (active?.dirty) { event.preventDefault(); event.returnValue = ''; }
});

function jump(at, focus = false) {
  if (!active) return;
  video.pause();
  video.currentTime = clamp(at, 0, clipEnd(active.duration));
  if (focus) { video.scrollIntoView({block: 'nearest'}); video.focus({preventScroll: true}); }
}
el('back').onclick = () => jump(video.currentTime - 5);
el('forward').onclick = () => jump(video.currentTime + 5);

function videoBounds() {
  const rect = video.getBoundingClientRect();
  const scale = Math.min(rect.width / video.videoWidth, rect.height / video.videoHeight);
  const width = video.videoWidth * scale, height = video.videoHeight * scale;
  return {left: (rect.width - width) / 2, top: (rect.height - height) / 2, width, height, rect};
}

function paintOutline() {
  const area = el('outline');
  const box = drawBox ?? active?.box;
  const editing = el('region').getAttribute('aria-pressed') === 'true';
  area.hidden = !editing || !box || (box.every((v, i) => v === full[i]) && !drawBox);
  if (area.hidden || !video.videoWidth) return;
  const {left, top, width, height} = videoBounds();
  const [x0, y0, x1, y1] = box;
  Object.assign(area.style, {left: left + width * x0 + 'px', top: top + height * y0 + 'px',
    width: width * (x1 - x0) + 'px', height: height * (y1 - y0) + 'px'});
}

function syncArea() {
  const [x0, y0, x1, y1] = active.box;
  for (const [id, value] of [['left', x0], ['top', y0], ['right', 1 - x1], ['bottom', 1 - y1]]) {
    el(id).value = Math.round(value * 100);
  }
  const cropped = active.box.some((value, i) => Math.abs(value - full[i]) > .0001);
  message('region', cropped ? 'Edit scan area' : 'Select scan area');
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
  if (el('region').getAttribute('aria-pressed') === 'true') { closeArea(); return; }
  video.pause();
  el('region').setAttribute('aria-pressed', 'true');
  el('areaForm').hidden = el('drawArea').hidden = false;
  paintOutline();
};
el('resetArea').onclick = () => { active.box = [...full]; syncArea(); closeArea(); };
el('areaForm').onsubmit = event => {
  event.preventDefault();
  const [a, b, c, d] = ['left', 'top', 'right', 'bottom'].map(id => Number(el(id).value) / 100);
  if (a + c > .96 || b + d > .96) { message('scanStatus', 'Leave at least 4% of the frame on each axis.'); return; }
  active.box = [a, b, 1 - c, 1 - d];
  syncArea(); closeArea();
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
    active.box = drawBox;
    syncArea(); closeArea();
  } else {
    drawStart = drawBox = null;
    paintOutline();
  }
};
el('drawArea').onpointercancel = () => { drawStart = drawBox = null; paintOutline(); };
window.addEventListener('resize', paintOutline);
window.addEventListener('keydown', event => { if (event.key === 'Escape' && !el('drawArea').hidden) closeArea(); });

el('scan').onclick = () => runScan(false);
el('trace').onclick = () => runScan(true);
el('traceExample').onclick = () => {
  if (!active?.sample) return;
  const {box,time}=active.sample;
  active.box=[...box];
  syncArea();
  jump(time);
  return runScan(true,time);
};

function paintTrace(rows) {
  const panel = el('traceTimeline'), tray = document.createElement('div'), title = document.createElement('h3');
  panel.hidden = false;
  title.textContent = 'Evidence timeline';
  tray.className = 'timeline';
  const stride = Math.max(1, Math.ceil(rows.length / 48));
  const labels = {matches:'Complete selected strokes', earlier:'Earlier appearance', occluded:'Partial, obscured or uncertain', unaligned:'Could not align scene'};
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

function tracePresentation(rows, reference, crop, hit, coarse) {
  paintTrace(rows);
  const shifted = ([dx,dy,scale]) => crop.map((x,i) => {
    const center = (crop[i%2] + crop[i%2+2]) / 2;
    return clamp(center + (x-center)*scale + (i%2 ? dy/reference.frame.height : dx/reference.frame.width),0,1);
  });
  const compare = (pair, label, verified) => button(label, () => {
    setPair({before:pair.before,after:pair.after,beforeBox:shifted(pair.earlierShift),
      afterBox:shifted(pair.laterShift),origin:verified?'trace':'review'},true);
  });
  if (!hit) {
    message('scanStatus','Could not confirm both appearances. Check a frame manually or browse nearby.');
    if(coarse) el('suggestions').append(compare(coarse,'Inspect unverified interval',false));
    el('suggestions').append(button('Browse nearby frames', () => openStrip(video.currentTime)));
    return;
  }
  message('scanStatus','Found a '+hit.gap.toFixed(1)+'-second evidence interval. Check the original frames.');
  el('suggestions').append(compare(hit,clock(hit.before)+' → '+clock(hit.after)+' · Compare evidence',true));
}

async function runScan(tracing, referenceTime = video.currentTime) {
  const source = active;
  if (!source || source.scan) return;
  closeArea();
  const length = Math.min(source.duration, Number(el('scanLength').value));
  const at = clamp(referenceTime, 0, clipEnd(source.duration));
  const start = tracing ? Math.max(0, at - length) : clamp(at - length / 2, 0, source.duration - length);
  const stop = tracing ? at : Math.min(start + length, clipEnd(source.duration));
  const crop = [...source.box];
  if (tracing && (crop[2] - crop[0]) * (crop[3] - crop[1]) > .24) {
    message('scanStatus', 'Pause where the ink is visible. Select a small area around the exact strokes to trace.');
    el('region').focus();
    return;
  }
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
      return tracePixels(bytes, frame.width, frame.height, time);
    };
    let reference, signature;
    if (tracing) {
      const selected = await readFrame(at,full,320);
      reference = traceReference(selected,crop);
      signature = evidenceReference(selected,crop);
      if (!reference || !signature) {
        if (active === source) message('scanStatus', 'The selected region needs more visible strokes and background. Try a clearer frame or a slightly larger area.');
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
      if (tracing) {
        const coarse = traceFrame(reference,pixels);
        coarseRows.push(coarse);
        rows.push(verifyFrame(signature,pixels,coarse));
      }
      else scanner.push(pixels);
      if (index % 6 === 0 && active === source) message('scanStatus', (tracing ? 'Tracing ' : 'Scanning ') + (index + 1) + ' of ' + samples + ' frames…');
    }
    if (active !== source || ctrl.signal.aborted) return;
    if (tracing) {
      const hit=appearanceBracket(rows), coarse=appearanceBracket(coarseRows);
      const result=await refineEvidence(hit,async time=>{
        const frame=await readFrame(time,full,320);
        return verifyFrame(signature,frame,traceFrame(reference,frame));
      });
      if(active===source && !ctrl.signal.aborted){
        tracePresentation([...rows,...result.probes].sort((a,b)=>a.time-b.time),reference,crop,result.hit,coarse);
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
    if (!results.length) el('suggestions').append(button('Browse nearby frames', () => openStrip(video.currentTime)));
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

async function openStrip(center, moveFocus = true) {
  const source = active;
  if (!source) return;
  const id = ++stripRequest;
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
  el('saveStep').disabled = el('makeChallenge').disabled = !valid;
  el('pinpoint').disabled = !valid || pair.after - pair.before <= .5;
  message('saveStep', pair.id ? 'Update step' : 'Save step');
  const label = pair.origin === 'scan' ? 'Scan suggestion. Review the outlined region against both full source frames.' : pair.origin === 'trace' ? 'Trace suggestion. Compare the marked regions in their original frames.' : pair.origin === 'review' ? 'Unverified comparison. Check both source frames before keeping this pair.' : 'Frames selected by you.';
  message('pairStatus', !visible ? '' : valid ? label : 'Mark two frames in chronological order.');
  for (const side of ['before', 'after']) {
    const canvas = el(side + 'Frame'), empty = el(side + 'Empty');
    const jumpButton = el(side === 'before' ? 'jumpBefore' : 'jumpAfter');
    const at = pair[side], box = pair[side + 'Box'] ?? pair.box;
    jumpButton.disabled = !Number.isFinite(at);
    jumpButton.textContent = Number.isFinite(at) ? 'Jump to ' + clock(at) : 'Jump';
    jumpButton.onclick = () => jump(at, true);
    canvas.hidden = true;
    empty.hidden = false;
    empty.textContent = Number.isFinite(at) ? 'Loading ' + clock(at) + '…' : 'Choose the ' + side + ' frame';
    if (!Number.isFinite(at)) continue;
    queuedStill(source, at, 880).then(still => {
      if (request !== pairRequest || source !== active) return;
      canvas.width = still.width; canvas.height = still.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(still, 0, 0);
      if (box) {
        const [a, b, c, d] = box, w = canvas.width, h = canvas.height;
        ctx.lineWidth = Math.max(2, w / 200);
        ctx.strokeStyle = '#10221b';
        ctx.strokeRect(a * w - 2, b * h - 2, (c - a) * w + 4, (d - b) * h + 4);
        ctx.strokeStyle = '#ffda72';
        ctx.strokeRect(a * w, b * h, (c - a) * w, (d - b) * h);
      }
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', (side === 'before' ? 'Before' : 'After') + ' source frame at ' + clock(at));
      canvas.hidden = false;
      empty.hidden = true;
    }).catch(error => { if (request === pairRequest && active === source) empty.textContent = error.message; });
  }
}

function mark(side, focus) {
  video.pause();
  setPair({...pair, [side]: clamp(video.currentTime, 0, clipEnd(active.duration)),
    origin: 'manual', box: undefined, beforeBox: undefined, afterBox: undefined, prompt: el('prompt').value, notes: el('notes').value}, focus);
  if (!focus) message('stripStatus', (side === 'before' ? 'Before' : 'After') + ' marked at ' + clock(video.currentTime) + '.');
}
el('markBefore').onclick = () => mark('before', true);
el('markAfter').onclick = () => mark('after', true);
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
  setPair({...pair, before: bracket.before, after: bracket.after, origin: 'manual', box: undefined, beforeBox: undefined, afterBox: undefined,
    prompt: el('prompt').value, notes: el('notes').value}, true);
};

el('savePair').onsubmit = event => {
  event.preventDefault();
  if (!active || el('saveStep').disabled) return;
  const step = {...pair, id: pair.id ?? crypto.randomUUID(), prompt: el('prompt').value.trim(), notes: el('notes').value.trim()};
  const index = active.steps.findIndex(item => item.id === step.id);
  if (index < 0) active.steps.push(step);
  else active.steps[index] = step;
  active.dirty = true;
  renderSaved();
  updatePair(step);
  message('pairStatus', 'Step saved in this workspace. Use Save session to keep it after closing the tab.');
};

function renderSaved() {
  const list = el('saved');
  list.replaceChildren();
  message('numSaved', active.steps.length ? '(' + active.steps.length + ')' : '');
  el('export').disabled = !active.steps.length;
  for (const step of [...active.steps].sort((a, b) => a.before - b.before)) {
    const row = document.createElement('div');
    row.className = 'saved-row';
    row.append(button(step.prompt || clock(step.before) + ' → ' + clock(step.after), () => openRecall(step)),
      button('Edit', () => setPair(step, true)));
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
    if (source.dirty && !confirm('Replace unsaved workspace steps with this session?')) return;
    source.steps = steps;
    source.dirty = false;
    setPair({});
    renderSaved();
    message('sessionStatus', 'Reopened ' + steps.length + (steps.length === 1 ? ' saved step.' : ' saved steps.'));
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
  const matches = active.cues.filter(cue => cue.line.toLowerCase().includes(query));
  for (const cue of matches.slice(0, 40)) {
    const li = document.createElement('li');
    li.append(button(clock(cue.a) + ' · ' + cue.line, () => jump(cue.a)));
    list.append(li);
  }
  if (query && !matches.length) message('captionResults', 'No matching caption.');
  if (matches.length > 40) {
    const li = document.createElement('li');
    li.textContent = 'Showing the first 40 matches. Search to narrow the list.';
    list.append(li);
  }
  updateCaption();
}
function updateCaption() {
  const t = video.currentTime;
  const cue = active?.cues.find(c => c.a <= t && c.b > t);
  message('liveCaption', cue?.line ?? '');
}
el('captionQuery').oninput = renderCaptions;
video.addEventListener('timeupdate', updateCaption);
el('captions').onchange = async event => {
  const [file] = event.target.files, source = active;
  event.target.value = '';
  if (!file || !source) return;
  try {
    if (file.size > 5000000) throw new Error('Caption file is too large.');
    const cues = captionsFrom(await file.text(), source.duration);
    if (source !== active) return;
    if (!cues.length) throw new Error('No valid captions fall inside the recording.');
    source.cues = cues;
    el('captionQuery').value = '';
    renderCaptions();
  } catch (error) {
    if (source === active) message('captionResults', error.message);
  }
};

function mathView(isMath) {
  el('study').hidden = isMath;
  el('math').hidden = !isMath;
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
  row:['Earlier augmented rows','Proposed augmented row','2, 1, 5; 1, -1, 4','3, 0, 9',
    'Use comma-separated entries and semicolons between earlier rows. Put the right-hand side last. For 2x + y = 5, enter 2, 1, 5.'],
};
el('mathMode').onchange = () => {
  const [left,right,a,b,help]=mathFields[el('mathMode').value];
  el('leftMathLabel').querySelector('span').textContent=left;
  el('rightMathLabel').querySelector('span').textContent=right;
  el('rightMathLabel').hidden=!right;
  el('mathA').placeholder=a;
  el('mathB').placeholder=b;
  message('mathHelp',help);
  message('mathResult','');
};
el('mathForm').onsubmit = event => {
  event.preventDefault();
  try {
    message('mathResult', checkMath(el('mathMode').value, el('mathA').value, el('mathB').value));
  } catch (error) {
    message('mathResult', error.message);
  }
};
