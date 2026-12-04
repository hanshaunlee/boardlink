// The sample and file picker both pass decoded images to runPictureSearch.
let pictureJob, pictureImage, pickedMoment, pictureURL, imageRequest=0;
let earliestGroup, markingForSearch=false;
function resetMatches() {
  pickedMoment=null; earliestGroup=null;
  el('firstMatch').hidden=el('matchContext').hidden=true;
  el('queryHits').replaceChildren();
  el('replayMatch').hidden=el('traceMatch').hidden=true;
}
function clearVisualSearch() {
  imageRequest++; markingForSearch=false;
  pictureJob?.abort();
  pictureJob=null;
  pictureImage=null;
  if(pictureURL) URL.revokeObjectURL(pictureURL);
  pictureURL=null;
  el('queryPreview').hidden=true;
  el('queryPreview').removeAttribute('src');
  el('queryStop').hidden=el('searchAgain').hidden=true;
  message('queryStatus','');
  resetMatches();
}

function searchTimes(duration,dense) {
  const step=dense ? .125 : Math.max(.125,duration/480);
  const times=[],end=clipEnd(duration);
  for(let at=0;at<end-.01;at+=step) times.push(at);
  times.push(end);
  return {step,times};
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

function activateResult(source, group, card) {
  if(source!==active) return;
  pickedMoment={source,...group};
  source.box=[...group.peak.box];
  jump(group.peak.time);
  syncArea(); closeArea();
  for(const other of el('queryHits').children) other.setAttribute('aria-pressed',String(other===card));
  el('replayMatch').hidden=el('traceMatch').hidden=false;
  const context=el('matchContext');
  context.hidden=false;
  const caption=captionAt(source,group.peak.time);
  context.textContent='Matched area at '+clock(group.peak.time)
    +(group.end-group.start>1 ? ' · Similar views sampled from '+clock(group.start)+' to '+clock(group.end) : '')
    +(caption ? ' · “'+caption+'”' : '. Replay for the surrounding explanation.');
}

function showSearchResults(source,groups) {
  resetMatches();
  const holder=el('queryHits');
  for(const group of groups.slice(0,5)) {
    const peak=group.peak;
    const card=button('',()=>activateResult(source,group,card));
    card.className='match-card';
    const thumb=document.createElement('canvas');
    const label=document.createElement('span');
    const time=document.createElement('strong');
    time.textContent=group.end-group.start>.1 ? clock(group.start)+' – '+clock(group.end) : clock(group.start);
    const note=document.createElement('small');
    note.textContent=captionAt(source,peak.time) || 'View source at '+clock(peak.time);
    label.append(time,note); card.append(thumb,label);
    card.setAttribute('aria-pressed','false'); holder.append(card);
    queuedStill(source,peak.time,240).then(still=>drawComparison(thumb,still,peak.box,false)).catch(()=>{});
  }
  if(groups.length) {
    activateResult(source,groups[0],holder.children[0]);
    earliestGroup=groups.reduce((a,b)=>a.start<b.start?a:b);
    el('firstMatch').hidden=false;
  }
}

async function runPictureSearch(dense=false) {
  const source=active, image=pictureImage;
  if(!source || !image) return;
  pictureJob?.abort();
  const job=new AbortController(),reader=makeReader();
  pictureJob=job;
  resetMatches();
  el('queryStop').hidden=false;
  el('searchAgain').hidden=true;
  const {times,step}=searchTimes(source.duration,dense);
  const rows=[];
  let seen=0,completed=false;
  try {
    const query=prepareVisualQuery(image), reference=prepareVerifier(image);
    if(!query.usable) {
      message('queryStatus','This image has too little visible detail. Include some writing, an object, or a distinct edge.');
      return;
    }
    await mediaEvent(reader,'loadeddata',()=>{reader.src=source.url;},job.signal);
    for(const time of times) {
      await seek(reader,time,job.signal);
      const still=snap(reader,256);
      const rgba=still.getContext('2d',{willReadFrequently:true}).getImageData(0,0,still.width,still.height);
      const frame=prepareVideoFrame({data:rgba.data,width:still.width,height:still.height});
      const coarse=matchVisualQuery(query,frame);
      const verified=verifyVisualMatch(reference,frame,coarse);
      if(coarse && Math.max(coarse.score,verified?.score ?? 0)>=MATCH_FLOOR) {
        const score=verified ? coarse.score*.45+verified.score*.55 : coarse.score;
        const box=verified && verified.score>=coarse.score-.1 ? verified.box : coarse.box;
        rows.push({time,score,box});
      }
      seen++;
      if(seen===1 || seen%3===0) message('queryStatus','Searching '+clock(time)+' of '+clock(source.duration)+' · '+Math.round(seen/times.length*100)+'%');
      if(seen%3===0) await new Promise(resolve=>setTimeout(resolve,0));
      if(job.signal.aborted) throw new DOMException('Stopped','AbortError');
    }
    completed=true;
  } catch(error) {
    if(error.name!=='AbortError' && job===pictureJob) {
      message('queryStatus',error.message || 'Image search could not finish.');
      return;
    }
  } finally {
    unload(reader);
    if(job===pictureJob) el('queryStop').hidden=true;
  }
  if(job!==pictureJob || active!==source) return;
  const groups=intervalList(rows,step);
  showSearchResults(source,groups);
  const result=groups.length ? groups.length+' matching '+(groups.length===1?'interval':'intervals')+(groups.length>5?' · showing the closest five':'')
    : 'No close match';
  message('queryStatus',result+' · '+(completed?'sampled every '+Number(step.toFixed(3))+' s':'stopped after '+seen+' frames')
    +(groups.length ? '. The outline marks the matched area.' : '. Try a larger crop from the recording.'));
  el('searchAgain').hidden=completed && (dense || step<=.125);
  message('searchAgain',dense && !completed?'Restart finer search':'Search every ⅛ second');
}
async function setPicture(url, owned=false) {
  if(!active) {if(owned) URL.revokeObjectURL(url);return;}
  const source=active, request=++imageRequest;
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
    await runPictureSearch();
  } catch(error) {
    if(request===imageRequest) message('queryStatus','Could not open that image. Choose a PNG, JPEG, or WebP screenshot.');
  } finally { if(previous) URL.revokeObjectURL(previous); }
}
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
el('queryStop').onclick=()=>pictureJob?.abort();
el('searchAgain').onclick=()=>runPictureSearch(true);
el('replayMatch').onclick=()=>{
  if(!pickedMoment) return;
  const t=pickedMoment.peak.time;
  return playClip({before:Math.max(0,t-4),after:Math.min(active.duration,t+4)});
};
el('traceMatch').onclick=()=>{
  if(!pickedMoment) return;
  const {peak}=pickedMoment;
  active.box=[...peak.box]; syncArea(); jump(peak.time);
  return runScan(true,peak.time,true);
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
  video.pause(); markingForSearch=true;
  if(el('drawArea').hidden) el('region').click();
  message('queryStatus','Draw around the detail in the player. Search starts when you release.');
  el('region').focus();
};
function completeMarkedSearch() {
  if(!markingForSearch) return;
  markingForSearch=false;
  return el('searchMarked').onclick();
}
el('querySample').onclick=async()=>{
  const source=await openSample(SEARCH_VIDEO,'MIT 18.06 · Finding the pivots.mp4',null);
  if(active===source && source) return setPicture(SEARCH_IMAGE);
};
