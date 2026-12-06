// Keep only user-selected File handles and small images in this tab.
let collectionFiles=[], collectionImage, collectionURL, collectionJob, collectionRequest=0;

el('showCollection').onclick=()=>{
  video.pause();
  el('study').hidden=el('math').hidden=true;
  el('collection').hidden=false;
  for(const id of ['showStudy','showMath','showCollection']) el(id).setAttribute('aria-pressed',String(id==='showCollection'));
};

function updateCollectionInputs() {
  el('collectionSearch').disabled=!collectionFiles.length || !collectionImage || !!collectionJob;
}
function invalidateCollection() {
  collectionJob?.abort();
  collectionJob=null;
  el('collectionStop').hidden=true;
  el('collectionResults').replaceChildren();
  message('collectionStatus','');
}
el('collectionFiles').onchange=event=>{
  const files=Array.from(event.target.files);
  event.target.value='';
  invalidateCollection();
  collectionFiles=files.filter(file=>file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|ogv|mkv)$/i.test(file.name)).slice(0,16);
  const count=collectionFiles.length;
  message('collectionFileCount',count?count+' '+(count===1?'recording':'recordings')+' selected': 'Choose up to 16 recordings.');
  const names=el('collectionNames');
  names.hidden=!count;
  names.textContent=collectionFiles.map(file=>file.name).join(' · ');
  if(files.length>count) message('collectionStatus','Some inputs were skipped. BoardLink accepts up to 16 videos.');
  updateCollectionInputs();
};
el('collectionImage').onchange=async event=>{
  const file=event.target.files[0];event.target.value='';
  if(!file) return;
  invalidateCollection();
  const request=++collectionRequest, preview=el('collectionPreview');
  collectionImage=null; preview.hidden=true;
  updateCollectionInputs();
  if(collectionURL) URL.revokeObjectURL(collectionURL);
  collectionURL=URL.createObjectURL(file);
  preview.src=collectionURL;
  try {
    await preview.decode();
    if(request!==collectionRequest) return;
    const scale=Math.min(1,320/Math.max(preview.naturalWidth,preview.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(preview.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(preview.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    ctx.drawImage(preview,0,0,canvas.width,canvas.height);
    collectionImage=ctx.getImageData(0,0,canvas.width,canvas.height);
    preview.hidden=false;
    message('collectionImageName',file.name);
  } catch {
    if(request===collectionRequest) message('collectionImageName','This image could not be opened.');
  }
  updateCollectionInputs();
};

async function collectionDuration(file,signal) {
  const reader=makeReader(), url=URL.createObjectURL(file);
  try {
    await mediaEvent(reader,'loadedmetadata',()=>{reader.src=url;},signal);
    if(!Number.isFinite(reader.duration) || reader.duration<=0 || !reader.videoWidth) throw new Error('Unsupported recording');
    return reader.duration;
  } finally {
    unload(reader);
    URL.revokeObjectURL(url);
  }
}

async function searchCollectionFile(file,matcher,budget,signal,progress) {
  const duration=await collectionDuration(file,signal);
  const {times,step}=makeSearchGrid(duration,{budget});
  const strongest=[];
  let group=null, count=0;
  function keep() {
    if(!group) return;
    strongest.push(group);
    strongest.sort((a,b)=>b.peak.score-a.peak.score);
    if(strongest.length>3) strongest.pop();
    group=null;
  }
  for await(const {time,pixels} of sampledPictures(file,times,signal)) {
    const [hit]=await matcher.score(pixels,time);
    if(hit) {
      if(group && time-group.end>step*1.02) keep();
      if(!group) group={file,step,start:time,end:time,first:hit,peak:hit,pixels};
      group.end=time;
      if(hit.score>group.peak.score) {group.peak=hit;group.pixels=pixels;}
    }
    count++;
    progress(count,times.length);
    if(count%8===0) await new Promise(resolve=>setTimeout(resolve,0));
  }
  keep();
  return strongest;
}

function renderCollectionMatches(groups) {
  const results=el('collectionResults');
  results.replaceChildren();
  for(const group of groups.slice(0,24)) {
    const item=document.createElement('li');
    const card=button('',async()=>{
      collectionJob?.abort();
      await collectionWork;
      const source=await openRecording(group.file);
      if(!source || active!==source) return;
      mathView(false);
      switchFindMode('picture');
      pictureImage=collectionImage;
      el('queryAppearance').value=el('collectionAppearance').value;
      const preview=el('queryPreview');
      preview.src=collectionURL; preview.hidden=false;
      samplingStep=group.step;
      showSearchResults(source,[group]);
      message('queryStatus','Result from search across recordings. Search this recording to see other occurrences.');
      await activateResult(source,group,el('queryHits').children[0],true);
      video.focus({preventScroll:true});
    });
    card.className='collection-result';
    const canvas=document.createElement('canvas');
    canvas.setAttribute('aria-hidden','true');
    canvas.width=group.pixels.width;
    canvas.height=group.pixels.height;
    canvas.getContext('2d').putImageData(group.pixels,0,0);
    outlineFrame(canvas,group.peak.box);
    const label=document.createElement('span');
    label.className='collection-result-text';
    const name=document.createElement('strong');
    name.textContent=group.file.name;
    const time=document.createElement('small');
    time.textContent='Open at '+clock(group.peak.time);
    label.append(name,time);
    card.append(canvas,label);
    item.append(card);
    results.append(item);
  }
}

let collectionWork=Promise.resolve();
el('collectionSearch').onclick=()=>{
  if(!collectionImage || !collectionFiles.length || collectionJob) return;
  const job=new AbortController(), files=collectionFiles, image=collectionImage;
  collectionJob=job;
  el('collectionStop').hidden=false;
  updateCollectionInputs();
  pictureJob?.abort();
  const searchPending=pictureWork;
  const mode=el('collectionAppearance').value;
  const run=collectionWork.then(()=>searchPending).then(()=>runCollection(job,files,image,mode));
  collectionWork=run.catch(()=>{});
  return run;
};
el('collectionStop').onclick=()=>collectionJob?.abort();

async function runCollection(job,files,image,mode) {
  let matcher, skipped=0, completed=0, lastProgress=0;
  const groups=[], budget=Math.min(480,Math.floor(1920/files.length));
  try {
    matcher=await createSearchMatcher(image,null,job.signal,mode);
    if(!matcher.usable) {
      message('collectionStatus','Choose a screenshot with more visible detail.');
      return;
    }
    enableFastFrames();
    for(const file of files) {
      message('collectionStatus','Searching '+file.name+' · '+(completed+skipped+1)+' of '+files.length);
      try {
        const hits=await searchCollectionFile(file,matcher,budget,job.signal,(count,total)=>{
          const now=performance.now();
          if(now-lastProgress>=1000) {
            lastProgress=now;
            message('collectionStatus','Searching '+file.name+' · '+count+' / '+total+' sampled frames');
          }
        });
        groups.push(...hits);
        completed++;
      } catch(error) {
        if(job.signal.aborted) throw error;
        skipped++;
      }
      if(job.signal.aborted) throw new DOMException('Stopped','AbortError');
      groups.sort((a,b)=>b.peak.score-a.peak.score);
      renderCollectionMatches(groups);
    }
  } catch(error) {
    if(!job.signal.aborted && collectionJob===job) {
      message('collectionStatus','Search could not finish. Try again with fewer files.');
      return;
    }
  } finally {
    matcher?.close();
    if(collectionJob===job) {
      collectionJob=null;
      el('collectionStop').hidden=true;
      updateCollectionInputs();
    }
  }
  if(files!==collectionFiles || image!==collectionImage) return;
  message('collectionStatus',(groups.length?groups.length+' matching '+(groups.length===1?'moment':'moments'):'No matching moments')
    +' · '+completed+' of '+files.length+' recordings searched'+(skipped?' · '+skipped+' could not be opened':'')
    +(job.signal.aborted?' · Stopped':'')+(groups.length>24?' · Showing the best 24':''));
}
