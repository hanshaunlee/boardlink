// The sample and file picker both pass decoded images to runPictureSearch.
let pictureJob, pictureImage, pickedMoment, pictureURL, imageRequest=0;
let nextImage=null, nextURL=null, nextRequest=0;
let resultGroups=[], range={}, captionPhrase='', samplingStep=.125, earliestGroup, markingForSearch=false, traceAfterMark=false;
function resetMatches() {
  pickedMoment=null; earliestGroup=null; resultGroups=[];
  if(active?.boxOrigin==='result') {active.box=[...full];active.boxOrigin=null;syncArea();}
  el('moreMatches').hidden=el('showFirstAnchor').hidden=el('compareAnchors').hidden=true;
  el('trackNumbers').hidden=el('numberTrail').hidden=true;
  el('firstMatch').hidden=el('matchContext').hidden=el('momentReview').hidden=el('momentProof').hidden=el('returnMoment').hidden=true;
  const holder=el('queryHits');
  for(const card of holder.children) {
    const canvas=card.children[0];
    if(canvas) canvas.width=canvas.height=0;
  }
  holder.replaceChildren();
  el('replayMatch').hidden=el('traceMatch').hidden=el('refineMatch').hidden=el('saveMatch').hidden=true;
}
function clearVisualSearch() {
  imageRequest++; markingForSearch=false; traceAfterMark=false;
  pictureJob?.abort();
  pictureJob=null;
  pictureImage=null;
  clearSecondImage();
  el('querySequence').open=false;
  range={}; captionPhrase='';
  el('queryAppearance').value='screenshot';
  el('queryPhrase').value=''; el('queryPhraseRow').hidden=true;
  el('queryFrom').value=el('queryTo').value='';
  el('queryRange').open=false;
  message('rangeSummary','Full recording');
  if(pictureURL) URL.revokeObjectURL(pictureURL);
  pictureURL=null;
  el('queryPreview').hidden=true;
  el('queryPreview').removeAttribute('src');
  el('queryStop').hidden=el('searchAgain').hidden=true;
  message('queryStatus','');
  resetMatches();
}

function intervalList(rows,step) {
  const groups=[];
  for(const row of rows) {
    const last=groups[groups.length-1];
    if(last && row.time-last.end<=step*1.02) {
      last.end=row.time;
      if(row.score>last.peak.score) last.peak=row;
    } else groups.push({start:row.time,end:row.time,first:row,peak:row});
  }
  return groups.sort((a,b)=>b.peak.score-a.peak.score);
}

async function activateResult(source, group, card, reveal=false) {
  if(source!==active) return;
  const sameMoment=pickedMoment?.source===source&&pickedMoment.peak===group.peak;
  if(!sameMoment&&!group.peak.isNumber) el('numberTrail').hidden=true;
  const selection={source,...group};
  pickedMoment=selection;
  closeArea();
  clipPlayback=undefined;
  video.pause();
  try { await seek(video,group.peak.time,source.life.signal); }
  catch(error) { if (pickedMoment===selection && active===source) message('queryStatus',error.message); return; }
  if(active!==source || pickedMoment!==selection) return;
  source.box=[...group.peak.box]; source.boxOrigin='result';
  syncArea(); updateCaption();
  if(reveal && window.matchMedia?.('(max-width: 700px)').matches) video.scrollIntoView({block:'nearest'});
  for(const id of ['queryHits','screenHits','sourceEvidenceRows']) for(const other of el(id).children) {
    if(other.getAttribute('aria-pressed')!==null) other.setAttribute('aria-pressed',String(other===card));
  }
  for(const item of el('captionResults').children) {
    item.children[0]?.setAttribute?.('aria-pressed',String(item.children[0]===card));
  }
  const kind=group.peak.kind;
  el('trackNumbers').hidden=kind!=='screen'||!group.peak.lookup||group.peak.approximate||!group.peak.focusBoxes?.length;
  el('momentReview').hidden=el('returnMoment').hidden=el('replayMatch').hidden=el('saveMatch').hidden=false;
  el('traceMatch').hidden=kind==='caption' || (kind==='screen' && !group.peak.focusBoxes?.length);
  el('refineMatch').hidden=!!kind || samplingStep<=.125 || !!group.peak.earlier;
  el('showFirstAnchor').hidden=el('compareAnchors').hidden=!group.peak.earlier;
  const context=el('matchContext');
  context.hidden=false;
  const description=group.peak.isNumber?'Visible value '+group.peak.text+' at ':kind==='screen' ? (group.peak.approximate?'Possible text at ':'Recognized text at ')
    : kind==='caption' ? 'Caption at ' : 'Matching image at ';
  context.textContent=description+clock(group.peak.time)+(kind==='caption'?' · '+group.peak.text:'');
  el('momentProof').hidden=true;
  if(kind==='screen') void renderTextProof(selection);
}

async function renderTextProof(selection) {
  const {source,peak}=selection;
  if(!peak.focusBoxes?.length) return;
  try {
    const still=await queuedStill(source,peak.time,1000);
    if(pickedMoment!==selection||active!==source) return;
    const [a,b,c,d]=peak.box;
    const paddingX=Math.max(.018,(c-a)*.14),paddingY=Math.max(.015,(d-b)*.55);
    const l=Math.max(0,a-paddingX),t=Math.max(0,b-paddingY);
    const r=Math.min(1,c+paddingX),e=Math.min(1,d+paddingY);
    const sw=(r-l)*still.width,sh=(e-t)*still.height;
    const canvas=el('momentCrop');
    canvas.width=Math.max(1,Math.round(sw));canvas.height=Math.max(1,Math.round(sh));
    canvas.getContext('2d').drawImage(still,l*still.width,t*still.height,sw,sh,0,0,canvas.width,canvas.height);
    el('momentProof').hidden=false;
    message('momentNote',peak.approximate?'Check the text in this source crop.':'Matched words in the source frame.');
  } catch { /* The original frame remains available in the player. */ }
}

el('returnMoment').onclick=()=>{
  if(!pickedMoment) return;
  const {source,peak,start,end}=pickedMoment;
  return activateResult(source,{peak,start,end},null,true);
}

function appendMatchCards(source) {
  const holder=el('queryHits');
  for(const group of resultGroups.slice(holder.children.length,holder.children.length+5)) {
    const peak=group.peak;
    const card=button('',()=>activateResult(source,group,card,true));
    card.className='match-card';
    const thumb=document.createElement('canvas');
    const label=document.createElement('span');
    const time=document.createElement('strong');
    time.textContent=peak.earlier ? clock(peak.earlier.time)+' → '+clock(peak.time)
      : group.end-group.start>.1 ? clock(group.start)+' – '+clock(group.end) : clock(group.start);
    const note=document.createElement('small');
    note.textContent=captionAt(source,peak.time) || 'View source at '+clock(peak.time);
    label.append(time,note); card.append(thumb,label);
    card.setAttribute('aria-pressed','false'); holder.append(card);
    thumb.setAttribute('aria-hidden','true');
    const pixels=source.pictureFrames?.get(Math.round(peak.time*1e6));
    if(pixels) {
      thumb.width=pixels.width; thumb.height=pixels.height;
      thumb.getContext('2d').putImageData(pixels,0,0);
      outlineFrame(thumb,peak.box);
    } else {
      queuedStill(source,peak.time,240).then(still=>{
        if(thumb.isConnected) drawComparison(thumb,still,peak.box,false);
      }).catch(()=>{});
    }
  }
  el('moreMatches').hidden=holder.children.length>=resultGroups.length;
}

function showSearchResults(source,groups) {
  resetMatches();
  resultGroups=groups;
  appendMatchCards(source);
  if(groups.length) {
    earliestGroup=groups.reduce((a,b)=>a.start<b.start?a:b);
    el('firstMatch').hidden=false;
  }
}

let pictureWork=Promise.resolve(), searchRequest=0;
function queuePictureSearch(dense=false) {
  const request=++searchRequest;
  const source=active, image=pictureImage, second=nextImage;
  message('queryStatus','Preparing image search…');
  pictureJob?.abort();
  collectionJob?.abort();
  const collectionPending=collectionWork;
  const work=pictureWork.then(()=>collectionPending).then(()=>{
    if(request===searchRequest && active===source && pictureImage===image && nextImage===second) return runPictureSearch(dense);
  });
  pictureWork=work.catch(()=>{});
  return work;
}

async function runPictureSearch(dense=false) {
  const source=active, image=pictureImage, second=nextImage;
  if(!source || !image) return;
  pictureJob?.abort();
  const job=new AbortController();
  let pictures, matcher;
  pictureJob=job;
  resetMatches();
  el('queryStop').hidden=false;
  el('searchAgain').hidden=true;
  const windows=captionPhrase ? captionSearchWindows(source.cues,captionPhrase,range.start??0,range.end??source.duration) : null;
  const {times,step}=windows ? captionSearchGrid(source.duration,windows,dense)
    : makeSearchGrid(source.duration,{...range,dense});
  if(!times.length) {
    pictureJob=null;
    el('queryStop').hidden=true;
    message('queryStatus','No captions match those words in the selected range. Edit the words or search the full recording.');
    return;
  }
  samplingStep=step;
  const fullSearch=range.start===undefined && !captionPhrase;
  const rows=[], earlierRows=[], laterRows=[];
  const maxGap=Number(el('sequenceGap').value)||60;
  let seen=0,completed=false,lastProgress=0;
  try {
    matcher=await createSearchMatcher(image,second,job.signal,el('queryAppearance').value);
    checkSampleAbort(job.signal);
    if(!matcher.usable) {
      message('queryStatus','An image has too little visible detail. Include some writing, an object, or a distinct edge.');
      return;
    }
    // Reuse decoded default-grid frames for the next query. Cache at regular
    // intervals so coverage is even, with a hard limit on retained pixels.
    const cacheLimit=8*1024*1024;
    source.pictureFrames ??= new Map();
    const dims=sampleDimensions(source.reader.videoWidth,source.reader.videoHeight);
    const bytesPerFrame=4*dims.width*dims.height;
    const cacheStride=Math.max(1,Math.ceil(times.length*bytesPerFrame/cacheLimit));
    const missing=times.filter(time=>!source.pictureFrames.has(Math.round(time*1e6)));
    // Match the same presentation frames as the player. This path can be
    // stopped repeatedly without tearing down a native WebCodecs decoder.
    pictures=playerPictures(source.file,missing,job.signal);
    let previewShown=false;
    for(const time of times) {
      const key=Math.round(time*1e6);
      let pixels=source.pictureFrames.get(key);
      if(!pixels) {
        const next=await pictures.next();
        if(next.done || next.value.time!==time) throw new Error('Video sample unavailable. Reopen the recording to retry.');
        pixels=next.value.pixels;
        el('queryStatus').setAttribute('data-decoder',next.value.path);
        if(job!==pictureJob) return;
        if(job.signal.aborted) throw new DOMException('Stopped','AbortError');
        if(fullSearch && !dense && seen%cacheStride===0 && (source.pictureBytes??0)+pixels.data.byteLength<=cacheLimit) {
          source.pictureFrames.set(key,pixels);
          source.pictureBytes=(source.pictureBytes??0)+pixels.data.byteLength;
        }
      }
      const [hit,after]=await matcher.score(pixels,time);
      if(second) {
        if(hit) earlierRows.push(hit);
        if(after) laterRows.push(after);
      } else if(hit) {
        rows.push(hit);
        if(!previewShown) {
          showSearchResults(source,intervalList(rows,step));
          previewShown=true;
        }
      }
      seen++;
      const now=performance.now();
      if(seen===1 || now-lastProgress>=1000) {
        lastProgress=now;
        message('queryStatus','Searching '+clock(time)+(windows?' in caption windows':' of '+clock(times.at(-1)))+' · '+Math.round(seen/times.length*100)+'%');
      }
      if(seen%3===0) await new Promise(resolve=>setTimeout(resolve,0));
      if(job.signal.aborted) throw new DOMException('Stopped','AbortError');
    }
    completed=true;
  } catch(error) {
    if(error.name!=='AbortError' && !job.signal.aborted && job===pictureJob) {
      message('queryStatus',error.message || 'Image search could not finish.');
      return;
    }
  } finally {
    matcher?.close();
    await pictures?.return();
    if(job===pictureJob) el('queryStop').hidden=true;
  }
  if(job!==pictureJob || active!==source) return;
  completed=completed&&!job.signal.aborted;
  const groups=intervalList(second ? pairSequence(earlierRows,laterRows,{max:maxGap}) : rows,step);
  const chosen=pickedMoment;
  showSearchResults(source,groups);
  if(chosen) {
    const index=groups.findIndex(group=>chosen.peak.time>=group.start && chosen.peak.time<=group.end);
    if(index>=0) {
      pickedMoment={source,...groups[index],peak:chosen.peak};
      source.box=[...chosen.peak.box]; source.boxOrigin='result'; syncArea();
      el('queryHits').children[index]?.setAttribute('aria-pressed','true');
      el('momentReview').hidden=el('returnMoment').hidden=el('matchContext').hidden=el('replayMatch').hidden=el('traceMatch').hidden=el('saveMatch').hidden=false;
      el('refineMatch').hidden=samplingStep<=.125 || !!chosen.peak.earlier;
      el('showFirstAnchor').hidden=el('compareAnchors').hidden=!chosen.peak.earlier;
    }
  } else if(groups.length&&completed) await activateResult(source,groups[0],el('queryHits').children[0]);
  if(job!==pictureJob || active!==source) return;
  const result=second
    ? groups.length ? groups.length+' ordered '+(groups.length===1?'match':'matches') : 'No match in that order'
    : groups.length ? groups.length+' matching '+(groups.length===1?'interval':'intervals') : 'No close match';
  message('queryStatus',result+' · '+(completed?'sampled every '+Number(step.toFixed(3))+' s':'stopped after '+seen+' frames')
    +(groups.length ? '. Open a match to inspect the source.' : '. Try a larger crop from the recording.'));
  el('searchAgain').hidden=completed && (dense || step<=.125);
  message('searchAgain',dense && !completed?'Restart finer search':'Search every ⅛ second');
}
async function setPicture(url, owned=false) {
  if(!active) {if(owned) URL.revokeObjectURL(url);return;}
  const source=active, request=++imageRequest;
  switchFindMode('picture');
  pictureJob?.abort(); pictureJob=null; pictureImage=null;
  resetMatches(); el('searchAgain').hidden=el('queryStop').hidden=true;
  const previous=pictureURL;
  pictureURL=owned?url:null;
  const img=el('queryPreview');
  img.hidden=true; message('queryStatus','Opening screenshot…');
  try {
    img.src=url;
    await img.decode();
    if(request!==imageRequest || active!==source) return;
    const ratio=Math.min(1,320/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
    const context=canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(img,0,0,canvas.width,canvas.height);
    pictureImage=context.getImageData(0,0,canvas.width,canvas.height);
    img.hidden=false;
    await queuePictureSearch();
  } catch(error) {
    if(request===imageRequest) message('queryStatus','Could not open that image. Choose a PNG, JPEG, or WebP screenshot.');
  } finally { if(previous) URL.revokeObjectURL(previous); }
}
function clearSecondImage() {
  nextRequest++;
  nextImage=null;
  if(nextURL) URL.revokeObjectURL(nextURL);
  nextURL=null;
  const preview=el('nextPreview'); preview.hidden=true; preview.removeAttribute('src');
  el('clearNextImage').hidden=true;
  message('sequenceSummary','');
}

el('nextImage').onchange=async event=>{
  const file=event.target.files[0]; event.target.value='';
  if(!file || !active) return;
  clearSecondImage();
  const request=nextRequest, source=active, preview=el('nextPreview');
  nextURL=URL.createObjectURL(file);
  try {
    preview.src=nextURL;
    await preview.decode();
    if(request!==nextRequest || active!==source) return;
    const scale=Math.min(1,320/Math.max(preview.naturalWidth,preview.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(preview.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(preview.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    ctx.drawImage(preview,0,0,canvas.width,canvas.height);
    nextImage=ctx.getImageData(0,0,canvas.width,canvas.height);
    preview.hidden=el('clearNextImage').hidden=false;
    message('sequenceSummary',pictureImage?'Two images':'Choose the first image to start');
    if(pictureImage) await queuePictureSearch();
  } catch {
    if(request===nextRequest) {clearSecondImage(); message('sequenceSummary','Could not open the second image');}
  }
};
el('clearNextImage').onclick=()=>{
  clearSecondImage();
  if(pictureImage) return queuePictureSearch();
};
el('sequenceGap').onchange=()=>{if(pictureImage && nextImage) return queuePictureSearch();};

function choosePicture(file) {
  if(!file) return;
  if(!file.type.startsWith('image/')) {message('queryStatus','Choose an image file.');return;}
  return setPicture(URL.createObjectURL(file),true);
}
el('visualQuery').onchange=event=>{
  const [file]=event.target.files; event.target.value=''; return choosePicture(file);
};
el('queryPanel').ondragover=event=>event.preventDefault();
el('queryPanel').ondrop=event=>{event.preventDefault();return choosePicture(event.dataTransfer.files[0]);};
window.addEventListener('paste',event=>{
  if(!active || el('study').hidden) return;
  const image=Array.from(event.clipboardData?.items || []).find(item=>item.type.startsWith('image/'));
  if(image) {event.preventDefault();void choosePicture(image.getAsFile());}
});
el('queryStop').onclick=()=>{
  if(!pictureJob||pictureJob.signal.aborted)return;
  pictureJob.abort();
  el('queryStop').hidden=true;
  message('queryStatus','Search stopped. Keeping any source matches found.');
};
el('queryAppearance').onchange=()=>{if(pictureImage) return queuePictureSearch();};
el('searchAgain').onclick=()=>queuePictureSearch(true);
el('moreMatches').onclick=()=>{if(active) appendMatchCards(active);};
function setSearchRange(start,end,phrase='') {
  range=start===undefined?{}:{start,end};
  captionPhrase=phrase;
  el('queryPhrase').value=phrase;
  message('rangeSummary',(start===undefined?'Full recording':clock(start)+' – '+clock(end))+(phrase?' · caption filter':''));

  if(pictureImage) return queuePictureSearch();
  message('queryStatus','Choose an image to search this range.');
}
el('queryRangeForm').onsubmit=event=>{
  event.preventDefault();
  if(!active) return;
  const from=el('queryFrom').value, to=el('queryTo').value;
  const phrase=el('queryPhrase').value.trim();
  if(!from.trim() && !to.trim()) return setSearchRange(undefined,undefined,phrase);
  const start=from.trim()?readSearchTime(from):0, end=to.trim()?readSearchTime(to):active.duration;
  if(!Number.isFinite(start) || !Number.isFinite(end) || end<=start || end>active.duration+.05) {
    message('queryStatus','Enter a valid range inside the recording. The end must follow the start.');
    return;
  }
  return setSearchRange(start,Math.min(end,active.duration),phrase);
};
function searchNearTime(time) {
  if(!active) return;
  const start=Math.max(0,time-15),end=Math.min(active.duration,time+15);
  el('queryFrom').value=start.toFixed(2); el('queryTo').value=end.toFixed(2);
  return setSearchRange(start,end);
}
el('queryNear').onclick=()=>searchNearTime(video.currentTime);
el('refineMatch').onclick=()=>{
  if(!pickedMoment) return;
  el('queryRange').open=true;
  return searchNearTime(pickedMoment.peak.time);
};
el('queryReset').onclick=()=>{
  el('queryFrom').value=el('queryTo').value='';
  return setSearchRange();
};
function matchedClip() {
  if(!pickedMoment) return null;
  const t=pickedMoment.peak.time;
  const peak=pickedMoment.peak;
  const label=peak.kind==='screen' ? peak.text : captionAt(active,t) || peak.text || 'Screenshot match at '+clock(t);
  return {before:Math.max(0,(peak.earlier?.time??t)-4),after:Math.min(active.duration,t+4),label};
}
el('replayMatch').onclick=()=>{const clip=matchedClip();if(clip) return playClip(clip);};
el('saveMatch').onclick=()=>{
  const clip=matchedClip();
  if(!clip) return;
  setPair({before:clip.before,after:clip.after,origin:'manual',prompt:clip.label.slice(0,160)},true);
};
el('traceMatch').onclick=()=>{
  if(!pickedMoment) return;
  const {peak}=pickedMoment;
  active.box=[...peak.box]; syncArea(); jump(peak.time);
  if((peak.box[2]-peak.box[0])*(peak.box[3]-peak.box[1])>.24) {
    traceAfterMark=true;
    if(el('drawArea').hidden) el('region').click();
    message('scanStatus','Mark the writing or smaller object inside this match. BoardLink will trace that detail backward.');
    message('matchContext','Mark the specific detail to trace within the matched frame at '+clock(peak.time)+'.');
    el('region').focus();
    return;
  }
  return runScan(true,peak.time,true);
};
el('compareAnchors').onclick=()=>{
  const peak=pickedMoment?.peak;
  if(!peak?.earlier) return;
  const earlier=peak.earlier;
  setPair({before:earlier.time,after:peak.time,beforeBox:earlier.box,afterBox:peak.box,
    origin:'review',prompt:'What changed between these two moments?'},true);
};
el('showFirstAnchor').onclick=()=>{
  if(!pickedMoment?.peak.earlier) return;
  const earlier=pickedMoment.peak.earlier;
  jump(earlier.time);
  active.box=[...earlier.box];
  syncArea();
  message('matchContext','First image at '+clock(earlier.time)+'. Replay shows the transition.');
};
el('firstMatch').onclick=()=>{
  if(!earliestGroup) return;
  const group=earliestGroup;
  activateResult(active,{...group,peak:group.first},null);
};
el('searchMarked').onclick=async()=>{
  if(!active) return;
  if(active.box.every((v,i)=>v===full[i])) {
    if(el('drawArea').hidden) el('region').click();
    message('queryStatus','Mark a distinctive detail on the paused video, then choose Find this detail throughout the video.');
    return;
  }
  video.pause();
  if(video.seeking) await seek(video,video.currentTime,active.life.signal).catch(()=>{});
  if(video.readyState<2) return;
  const crop=snap(video,320,active.box);
  el('queryPanel').scrollIntoView({block:'nearest'});
  return setPicture(crop.toDataURL('image/png'));
};
el('useMarkedQuery').onclick=()=>{
  if(!active) return;
  video.pause(); traceAfterMark=false; markingForSearch=true;
  if(el('drawArea').hidden) el('region').click();
  message('queryStatus','Draw around the detail in the player. Search starts when you release.');
  el('region').focus();
};
function completeMarkedSearch() {
  if(consumeRevisionMark()) return scanRevision();
  if(traceAfterMark) {
    traceAfterMark=false;
    return runScan(true,video.currentTime,true);
  }
  if(!markingForSearch) {
    const manual=el('rewindTitle').parentElement;
    if(manual) manual.open=true;
    return;
  }
  markingForSearch=false;
  return el('searchMarked').onclick();
}
el('querySample').onclick=async()=>{
  const source=await openSample(SEARCH_VIDEO,'MIT 18.06 · Finding the pivots.mp4',null);
  if(active===source && source) {
    await importCaptionFile(new File([SEARCH_CAPTIONS],'MIT 18.06.vtt',{type:'text/vtt'}),source);
    if(active===source) return setPicture(SEARCH_IMAGE);
  }
};
