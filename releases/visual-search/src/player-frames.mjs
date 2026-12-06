export function checkSampleAbort(signal) {
  if (signal?.aborted) throw new DOMException('Sampling stopped', 'AbortError');
}

export function sampleDimensions(width, height) {
  if (!(width > 0 && height > 0)) throw new Error('Unknown video dimensions');
  const factor = Math.min(1, 256 / Math.max(width, height));
  return {width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor))};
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

// Canvas can briefly read a previously presented frame after seeking,
// especially with display rotation. Detached readers also may never get a
// presentation callback, so bound the wait.
export function waitForPresentation(video,signal) {
  if(video.videoHeight<=video.videoWidth) return Promise.resolve();
  return new Promise(resolve=>{
    let callback;
    function finish() {
      clearTimeout(timer);
      if(callback!==undefined) video.cancelVideoFrameCallback(callback);
      signal?.removeEventListener('abort',finish);
      resolve();
    }
    const timer=setTimeout(finish,36);
    if(typeof video.requestVideoFrameCallback==='function') {
      callback=video.requestVideoFrameCallback(finish);
    }
    signal?.addEventListener('abort',finish,{once:true});
    if(signal?.aborted) finish();
  });
}

export async function* playerPictures(file, times, signal) {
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
        await waitForPresentation(video,signal);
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
