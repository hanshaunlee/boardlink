// The browser bundle supplies BoardLinkMP4 from the local, MPL-2.0 vendor file.
// A missing bundle, unsupported container, or decoder failure resumes at the
// first unreturned timestamp using the same HTMLVideo display path as playback.

function checkSampleAbort(signal) {
  if (signal?.aborted) throw new DOMException('Sampling stopped', 'AbortError');
}

function sampleDimensions(width, height) {
  if (!(width > 0 && height > 0)) throw new Error('Unknown video dimensions');
  const factor = Math.min(1, 256 / Math.max(width, height));
  return {width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor))};
}

function boxHeader(view, start, boundary) {
  if (start + 8 > boundary || start + 8 > view.byteLength) return null;
  let size = view.getUint32(start), header = 8;
  const type = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + start + 4, 4));
  if (size === 1) {
    if (start + 16 > view.byteLength) return null;
    size = Number(view.getBigUint64(start + 8));
    header = 16;
  } else if (size === 0) size = boundary - start;
  if (!Number.isSafeInteger(size) || size < header || start + size > boundary) return null;
  return {type, size, header};
}

// An HTML player can apply multiple edit-list segments or rate changes.
// Mediabunny 1.66 supports a single normal-speed edit. Reject other timelines
// before exposing any sample, including fragmented inputs and malformed boxes.
function simpleMovieTimeline(view, start, end, depth = 0) {
  if (depth > 3) return false;
  for (let p = start; p < end;) {
    const box = boxHeader(view, p, end);
    if (!box || box.type === 'mvex') return false;
    const body = p + box.header, next = p + box.size;
    if (box.type === 'trak' && !regularVideoTimes(view,{start:body,end:next})) return false;
    if (box.type === 'trak' || box.type === 'edts') {
      if (!simpleMovieTimeline(view, body, next, depth + 1)) return false;
    } else if (box.type === 'elst') {
      if (next - body < 8) return false;
      const version = view.getUint8(body), count = view.getUint32(body + 4);
      if (version > 1 || count > 1) return false;
      if (count) {
        const entrySize = version ? 20 : 12;
        if (next - body < 8 + entrySize || view.getInt32(body + 8 + entrySize - 4) !== 65536) return false;
        const mediaTime = version ? view.getBigInt64(body + 16) : BigInt(view.getInt32(body + 12));
        if (mediaTime < 0n) return false;
      }
    }
    p = next;
  }
  return true;
}

// Only accelerate a track when both decoding and presentation timestamps
// describe a regular grid. B-frames may permute that grid in decoding order.
function timingChild(view, parent, type) {
  if (!parent) return null;
  for (let p=parent.start; p<parent.end;) {
    const child=boxHeader(view,p,parent.end);
    if (!child) return null;
    if (child.type===type) return {start:p+child.header,end:p+child.size};
    p+=child.size;
  }
  return null;
}

function regularVideoTimes(view, track) {
  const media=timingChild(view,track,'mdia');
  const handler=timingChild(view,media,'hdlr');
  if (!handler || handler.end-handler.start<12) return false;
  if (view.getUint32(handler.start+8)!==0x76696465) return true; // non-video track
  const table=timingChild(view,timingChild(view,media,'minf'),'stbl');
  const decode=timingChild(view,table,'stts');
  if (!decode || decode.end-decode.start!==16 || view.getUint32(decode.start+4)!==1) return false;
  const count=view.getUint32(decode.start+8), delta=view.getUint32(decode.start+12);
  if (!count || !delta || count>2000000) return false;
  const compose=timingChild(view,table,'ctts');
  if (!compose) return true;
  if (compose.end-compose.start<8) return false;
  const version=view.getUint8(compose.start), entries=view.getUint32(compose.start+4);
  if (version>1 || compose.end-compose.start!==8+entries*8) return false;
  let samples=0, origin=Infinity, residue;
  const offsets=[];
  for (let i=0;i<entries;i++) {
    const p=compose.start+8+i*8, length=view.getUint32(p);
    const offset=version===1 ? view.getInt32(p+4) : view.getUint32(p+4);
    const phase=((offset%delta)+delta)%delta;
    if (!length || samples+length>count || (residue!==undefined && phase!==residue)) return false;
    residue=phase;
    const first=samples+Math.floor(offset/delta);
    offsets.push([first,length]); origin=Math.min(origin,first); samples+=length;
  }
  if (samples!==count) return false;
  const occupied=new Uint8Array(count);
  for (const [first,length] of offsets) {
    const start=first-origin;
    if (start+length>count) return false;
    for (let j=start;j<start+length;j++) {
      if (occupied[j]) return false;
      occupied[j]=1;
    }
  }
  return true;
}

async function hasSimpleMovieTimeline(file, signal) {
  // Skip media payloads by length. Bound metadata work before falling back.
  for (let pos = 0, count = 0; pos < file.size && count < 128; count++) {
    checkSampleAbort(signal);
    const buf = await file.slice(pos, pos + 16).arrayBuffer();
    const box = boxHeader(new DataView(buf), 0, file.size - pos);
    if (!box || box.type === 'moof' || (count === 0 && !['ftyp','wide','free','moov','mdat'].includes(box.type))) return false;
    if (box.type === 'moov') {
      if (box.size > 32 * 1024 * 1024) return false;
      const metadata = new DataView(await file.slice(pos + box.header, pos + box.size).arrayBuffer());
      return simpleMovieTimeline(metadata, 0, metadata.byteLength);
    }
    pos += box.size;
  }
  return false;
}

function waitForSampleEvent(video, type, change, signal) {
  return new Promise((resolve, reject) => {
    function settle(error) {
      clearTimeout(timer);
      video.removeEventListener(type, ready);
      video.removeEventListener('error', failed);
      signal?.removeEventListener('abort', aborted);
      if (error) reject(error);
      else resolve();
    }
    const ready = () => settle();
    const failed = () => settle(new Error('The browser could not decode the recording.'));
    const aborted = () => settle(new DOMException('Sampling stopped', 'AbortError'));
    const timer = setTimeout(() => settle(new Error('Timed out reading a video frame.')), 15000);
    video.addEventListener(type, ready);
    video.addEventListener('error', failed);
    signal?.addEventListener('abort', aborted, {once:true});
    try { checkSampleAbort(signal); change(); } catch (error) { settle(error); }
  });
}

// A seek can complete before Chromium has presented the replacement frame.
// A detached decoder may never receive a frame callback, so bound the wait.
function settlePresentation(video, signal) {
  return new Promise(resolve=>{
    let frame;
    const finish=()=>{
      clearTimeout(timer);
      if(frame!==undefined) video.cancelVideoFrameCallback(frame);
      signal?.removeEventListener('abort',finish);
      resolve();
    };
    const timer=setTimeout(finish,36);
    if(typeof video.requestVideoFrameCallback==='function') frame=video.requestVideoFrameCallback(finish);
    signal?.addEventListener('abort',finish,{once:true});
    if(signal?.aborted) finish();
  });
}

async function* playerPictures(file, times, signal) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  try {
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    await waitForSampleEvent(video, 'loadeddata', () => { video.src = url; }, signal);
    const canvas = document.createElement('canvas');
    Object.assign(canvas, sampleDimensions(video.videoWidth, video.videoHeight));
    const context = canvas.getContext('2d', {willReadFrequently: true});
    for (const time of times) {
      checkSampleAbort(signal);
      if (time > video.duration + .001) throw new RangeError('Frame time exceeds video duration');
      if (Math.abs(video.currentTime - time) > .00001 || video.seeking || video.readyState < 2) {
        await waitForSampleEvent(video, 'seeked', () => { video.currentTime = time; }, signal);
        await settlePresentation(video,signal);
        checkSampleAbort(signal);
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      yield {time, pixels: context.getImageData(0, 0, canvas.width, canvas.height), path: 'htmlvideo'};
    }
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

// Browser rendering and the hardware decoder can differ even with regular
// timestamps. Compare presentation pixels before emitting accelerated frames.
async function matchesPlayer(sink,file,times,signal) {
  const count=Math.min(7,times.length);
  const probes=Array.from({length:count},(_,i)=>times[Math.round(i*(times.length-1)/Math.max(1,count-1))]);
  const displayed=playerPictures(file,probes,signal);
  let compared=0;
  try {
    for await (const picture of sink.canvasesAtTimestamps(probes)) {
      checkSampleAbort(signal);
      const {value:actual}=await displayed.next();
      if (!actual || !picture) return false;
      const {canvas,timestamp,duration}=picture;
      if (timestamp>actual.time+.0001 || actual.time>=timestamp+duration+.0001 ||
          canvas.width!==actual.pixels.width || canvas.height!==actual.pixels.height) return false;
      const fast=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      const shown=actual.pixels.data;
      let error=0;
      for (let i=0;i<fast.length;i+=4) {
        error+=Math.abs(fast[i]-shown[i])+Math.abs(fast[i+1]-shown[i+1])+Math.abs(fast[i+2]-shown[i+2]);
      }
      if (error/(fast.length*.75)>=3) return false;
      compared++;
    }
    return compared===probes.length;
  } finally {await displayed.return();}
}

export async function* sampledPictures(file, timestamps, signal) {
  const times = Array.from(timestamps);
  if (times.some(t => !Number.isFinite(t) || t < 0)) throw new RangeError('Invalid video sample time');
  checkSampleAbort(signal);
  if (!times.length) return;
  let completed = 0;
  if (typeof BoardLinkMP4 !== 'undefined' && typeof VideoDecoder !== 'undefined' && await hasSimpleMovieTimeline(file, signal)) {
    const {Input, MP4, BlobSource, CanvasSink} = BoardLinkMP4;
    const input = new Input({formats:[MP4], source:new BlobSource(file)});
    const dispose = () => input.dispose();
    signal?.addEventListener('abort', dispose, {once:true});
    try {
      checkSampleAbort(signal);
      const tracks = await input.getVideoTracks();
      if (tracks.length === 1) {
        const track = tracks[0];
        const [readable, hdr, first, width, height] = await Promise.all([
          track.canDecode(), track.hasHighDynamicRange(), track.getFirstTimestamp(),
          track.getDisplayWidth(), track.getDisplayHeight(),
        ]);
        if (readable && !hdr && Math.abs(first) <= .001 && await track.getRotation() === 0) {
          const sink = new CanvasSink(track, {...sampleDimensions(width, height), fit:'contain', poolSize:1});
          if (await matchesPlayer(sink,file,times,signal)) {
            for await (const picture of sink.canvasesAtTimestamps(times)) {
              checkSampleAbort(signal);
              if (!picture) break;
              const {canvas, timestamp, duration} = picture, time = times[completed];
              // A gap or a timestamp before the first sample needs player semantics.
              if (timestamp > time + .0001 || time >= timestamp + duration + .0001) break;
              const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
              completed++;
              yield {time, frameTime:timestamp, pixels, path:'webcodecs'};
            }
          }
        }
      }
    } catch (error) {
      checkSampleAbort(signal);
      // A decodable HTMLVideo track may lack a usable WebCodecs configuration.
    } finally {
      signal?.removeEventListener('abort', dispose);
      dispose();
    }
  }
  checkSampleAbort(signal);
  if (completed < times.length) yield* playerPictures(file, times.slice(completed), signal);
}
