let ocrJob;
function clearScreenText() {
  ocrJob?.abort();
  ocrJob=null;
  el('screenIndex').disabled=el('screenNearby').disabled=false;
  el('screenStop').hidden=true;
  el('screenQuery').value='';
  el('screenExampleTask').hidden=true;
  el('screenHits').replaceChildren();
  el('screenStatus').removeAttribute('data-reused');
  el('screenStatus').removeAttribute('data-workers');
  el('screenStatus').removeAttribute('data-caption-priority');
  el('screenChangeChoices').replaceChildren();
  el('screenChanges').hidden=true;
  message('screenStatus','');
}
const screenRows=new WeakMap();

function screenHitPosition([l,t,r,b]) {
  const x=(l+r)*.5,y=(t+b)*.5;
  const vertical=y<.34?'Top':y>.66?'Bottom':'Middle';
  const horizontal=x<.34?'left':x>.66?'right':'center';
  return vertical+' '+horizontal;
}

function sameScreenHit(previous,source,scope,query,hit) {
  if(previous?.source!==source||previous.scope!==scope||previous.query!==query) return false;
  if(hit.start>previous.hit.end||hit.end<previous.hit.start) return false;
  return textTrackDistance(previous.hit.peak.box,hit.peak.box)<.045;
}

const transitionRows=new WeakMap();

function renderValueTransitions(source,result) {
  const panel=el('screenChanges'),caption=el('screenChangeStatus'),list=el('screenChangeChoices');
  panel.hidden=result.request.type!=='transition';
  if(panel.hidden||!result.choices.length) {
    if(list.childElementCount) list.replaceChildren();
    if(!panel.hidden) caption.textContent=ocrJob?'Looking for both displayed states…':'No repeated change found in the sampled frames.';
    return;
  }
  caption.textContent=ocrJob?'Changes found so far. Open the source frames.':'Open the source frames for a displayed-value change.';
  const previous=[...list.children],focused=document.activeElement,claimed=new Set();
  const cards=result.choices.slice(0,12).map(choice=>{
    const identity=[choice.label,choice.earlier,choice.later,choice.before.time,choice.after.time];
    const key=JSON.stringify(identity);
    let control=previous.find(node=>{
      const entry=transitionRows.get(node);
      return !claimed.has(node)&&entry?.source===source&&entry.key===key&&
        textTrackDistance(entry.box,choice.after.labelBox)<.03;
    });
    if(!control) {
      control=button('',()=>{});
      control.className='screen-hit';
      control.append(document.createElement('time'),document.createElement('span'));
    }
    claimed.add(control);
    transitionRows.set(control,{source,key,box:choice.after.labelBox});
    control.onclick=async()=>{
      if(active!==source)return;
      const peak={...choice.after,text:choice.later,kind:'screen',isNumber:true};
      await activateResult(source,{start:choice.after.time,end:choice.after.time,peak},control,true);
      if(active!==source||pickedMoment?.peak!==peak)return;
      setPair({before:choice.before.time,after:choice.after.time,beforeBox:choice.before.box,
        afterBox:choice.after.box,origin:'review',prompt:choice.label.slice(0,160)},true);
      el('zoomPair').click();
    };
    const distinctPositions=result.choices.some(other=>Math.hypot(other.position[0]-choice.position[0],other.position[1]-choice.position[1])>.06);
    control.children[0].textContent=clock(choice.before.time)+' – '+clock(choice.after.time);
    control.children[1].textContent=choice.earlier+' → '+choice.later+
      (distinctPositions?' · '+screenHitPosition(choice.after.labelBox):'');
    return control;
  });
  for(const node of previous) if(!claimed.has(node)) node.remove();
  for(const [index,card] of cards.entries()) {
    if(list.children[index]!==card) list.insertBefore(card,list.children[index]??null);
  }
  if(claimed.has(focused)&&focused!==document.activeElement) focused.focus({preventScroll:true});
}

function renderScreenText() {
  const source=active,query=el('screenQuery').value,holder=el('screenHits');
  const scope=source?.screenView;
  if(!scope?.samples.length||!query.trim()) {
    if(holder.childElementCount) holder.replaceChildren();
    el('screenChanges').hidden=true;
    return;
  }
  const result=resolveVisibleValueTransitions(screenSamples(scope),query,scope.step);
  renderValueTransitions(source,result);
  const {hits}=result,lookup=result.request.label;
  if(!hits.length) {
    const empty=holder.firstElementChild?.tagName==='P' ? holder.firstElementChild : document.createElement('p');
    empty.textContent=ocrJob?'No match in frames read so far.':scope.key==='full'
      ?'No matching text in the sampled frames. Pause near the moment and try Search nearby.'
      :'No matching text near here. For small words, mark the part of the frame that contains them and search again.';
    if(empty.parentElement!==holder) holder.replaceChildren(empty);
    return;
  }
  const focused=document.activeElement,prior=[...holder.children],used=new Set();
  const rows=hits.map(hit=>{
    let row=prior.find(node=>!used.has(node)&&sameScreenHit(screenRows.get(node),source,scope,lookup,hit));
    if(!row) {
      row=button('',()=>{});
      row.className='screen-hit';
      row.append(document.createElement('time'),document.createElement('span'));
    }
    used.add(row);
    screenRows.set(row,{source,scope,query:lookup,hit});
    row.onclick=()=>{
      if(active!==source) return;
      return activateResult(source,{...hit,peak:{...hit.peak,kind:'screen',lookup,ocrScope:scope}},row,true);
    };
    const confidence=hit.peak.approximate?' · Possible reading':'';
    const nearby=hits.some(other=>other!==hit&&other.start<=hit.end&&other.end>=hit.start);
    const location=nearby?' · '+screenHitPosition(hit.peak.box):'';
    row.children[0].textContent=clock(hit.peak.time);
    row.children[1].textContent=hit.peak.text+confidence+location;
    const peak=pickedMoment?.source===source?pickedMoment.peak:null;
    const pressed=peak?.ocrScope===scope&&peak.lookup===lookup&&peak.time>=hit.start&&peak.time<=hit.end&&
      textTrackDistance(peak.box,hit.peak.box)<.045;
    row.setAttribute('aria-pressed',String(pressed));
    return row;
  });
  for(const node of prior) if(!used.has(node)) node.remove();
  for(const [index,row] of rows.entries()) {
    if(holder.children[index]!==row) holder.insertBefore(row,holder.children[index]??null);
  }
  if(used.has(focused)&&focused!==document.activeElement) focused.focus({preventScroll:true});
}
el('screenQuery').oninput=renderScreenText;
el('screenStop').onclick=()=>ocrJob?.abort();

function localTextWorker(signal) {
  if(typeof Worker!=='function' || typeof WebAssembly!=='object') throw new Error('On-screen text search needs a browser with Web Workers and WebAssembly.');
  const url=URL.createObjectURL(new Blob([OCR_WORKER_SOURCE],{type:'text/javascript'}));
  let worker;
  try { worker=new Worker(url); }
  catch(error) { URL.revokeObjectURL(url); throw error; }
  let pending, id=0, closed=false;
  function close(error=new DOMException('Stopped','AbortError')) {
    if(closed) return;
    closed=true;
    pending?.finish(error);
    worker.terminate();
    URL.revokeObjectURL(url);
    signal.removeEventListener('abort',stop);
  }
  const stop=()=>close();
  signal.addEventListener('abort',stop,{once:true});
  worker.onerror=event=>{
    event.preventDefault();
    close(new Error(event.message || 'The local recognition worker could not run.'));
  };
  worker.onmessage=({data})=>{
    if(data.jobId!==pending?.jobId) return;
    if(data.status==='reject') pending.finish(new Error(String(data.data)));
    if(data.status==='resolve') pending.finish(null,data.data);
  };
  function request(action,payload,transfer=[]) {
    checkSampleAbort(signal);
    if(closed) return Promise.reject(new Error('The local recognition worker stopped.'));
    return new Promise((resolve,reject)=>{
      const jobId=String(++id);
      const timer=setTimeout(()=>close(new Error('Text recognition timed out. Try a shorter recording.')),25000);
      pending={jobId,finish(error,data){
        clearTimeout(timer);pending=null;
        if(error) reject(error); else resolve(data);
      }};
      try { worker.postMessage({workerId:'boardlink',jobId,action,payload},transfer); }
      catch(error) { close(error); }
    });
  }
  return {request,close};
}

async function loadLocalOCR(signal,pageMode) {
  const engine=localTextWorker(signal);
  try {
    const data=Uint8Array.from(atob(OCR_ENGLISH),char=>char.charCodeAt(0));
    await engine.request('load',{options:{lstmOnly:true}});
    await engine.request('loadLanguage',{langs:[{code:'eng',data}],options:{cacheMethod:'none',gzip:true}},[data.buffer]);
    await engine.request('initialize',{langs:['eng'],oem:1,config:{}});
    await engine.request('setParameters',{params:{tessedit_pageseg_mode:pageMode}});
    return engine;
  } catch(error) {engine.close();throw error;}
}

async function recognizeScreen(engine,canvas,box,cache) {
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob) throw new Error('This frame could not be read.');
  const bytes=await blob.arrayBuffer();
  // Reuse only identical encoded pixels inside this crop and scan.
  const digest=await globalThis.crypto?.subtle?.digest('SHA-256',bytes);
  const key=digest && String.fromCharCode(...new Uint8Array(digest));
  if(key && cache.has(key)) return {lines:cache.get(key),reused:true};
  const data=await engine.request('recognize',{image:new Uint8Array(bytes),options:{},output:{text:true,blocks:true}},[bytes]);
  const lines=parseScreenText(data,canvas.width,canvas.height,box);
  if(key) {
    if(cache.size===32) cache.delete(cache.keys().next().value);
    cache.set(key,lines);
  }
  return {lines,reused:false};
}

function screenSamples(scope) {
  return [...scope.samples].sort((a,b)=>a.time-b.time);
}

function enlargedTextCrop(canvas,widthLimit=860) {
  const scale=Math.min(3,Math.max(1,widthLimit/Math.max(canvas.width,canvas.height)));
  if(scale===1) return canvas;
  const enlarged=document.createElement('canvas');
  enlarged.width=Math.round(canvas.width*scale);
  enlarged.height=Math.round(canvas.height*scale);
  const context=enlarged.getContext('2d');
  context.imageSmoothingQuality='high';
  context.drawImage(canvas,0,0,enlarged.width,enlarged.height);
  return enlarged;
}

el('screenQueryForm').onsubmit=async event=>{
  event.preventDefault();
  const source=active;
  if(!source || ocrJob || !screenWords(el('screenQuery').value).length) return;
  const nearby=event.submitter===el('screenNearby');
  const marked=nearby&&source.boxOrigin==='user';
  const box=marked?[...source.box]:full;
  const at=nearby?video.currentTime:null;
  const plan=screenScanPlan(source.duration,at);
  const key=nearby?[at,...box].map(value=>value.toFixed(3)).join(':'):'full';
  const cached=nearby?source.nearbyText:source.fullText;
  const request=readReviewIntent(el('screenQuery').value);
  const windows=nearby?[]:captionSearchWindows(source.cues,request.label,0,source.duration);
  const times=windows.length?readCaptionWindowsFirst(plan.times,windows):plan.times;
  const scope=cached?.key===key?cached:{samples:[],step:plan.step,key,complete:false};
  const {step}=scope;
  if(nearby) source.nearbyText=scope;
  else source.fullText=scope;
  source.screenView=scope;
  if(scope.complete) {
    el('screenStatus').setAttribute('data-reused',String(scope.reused??0));
    message('screenStatus',scope.summary);
    renderScreenText();
    return;
  }
  const job=new AbortController(), cache=new Map();
  let failure='';
  ocrJob=job;
  el('screenIndex').disabled=el('screenNearby').disabled=true;
  el('screenStop').hidden=false;

  renderScreenText();
  const location=nearby?' near '+clock(at)+(marked?' in the marked area':''):'';
  message('screenStatus','Starting local text recognition'+location+'…');
  el('screenStatus').setAttribute('data-caption-priority',String(windows.length>0));
  const completeTimes=new Set(scope.samples.map(frame=>frame.time));
  const pending=times.filter(time=>!completeTimes.has(time));
  const cropWidth=box[2]-box[0],cropHeight=box[3]-box[1];
  const aspect=cropWidth*source.reader.videoWidth/(cropHeight*source.reader.videoHeight);
  // A short horizontal strip behaves like a compact block. Sparse mode
  // keeps labels independent in taller views and when reading a full frame.
  const pageMode=marked&&cropWidth*cropHeight<=.08&&aspect>=3?'6':'11';
  const parallel=pending.length>=24&&globalThis.navigator?.hardwareConcurrency>=4?2:1;
  el('screenStatus').setAttribute('data-workers',String(parallel));
  let cursor=0;
  async function readFrames() {
    let engine;
    try {
      engine=await loadLocalOCR(job.signal,pageMode);
      while(cursor<pending.length) {
        const time=pending[cursor++];
        checkSampleAbort(job.signal);
        const still=await queuedStill(source,time,nearby?1440:960,job.signal,box);
        const canvas=marked?enlargedTextCrop(still):still;
        const {lines,reused}=await recognizeScreen(engine,canvas,box,cache);
        checkSampleAbort(job.signal);
        if(reused) scope.reused=(scope.reused??0)+1;
        scope.samples.push({time,lines});
        const count=scope.samples.length;
        if(ocrJob===job&&(count===1||count%3===0||count===times.length)) {
          message('screenStatus','Reading'+location+' · '+count+' of '+times.length+' frames');
          renderScreenText();
        }
      }
    } catch(error) {
      if(error.name!=='AbortError'&&!job.signal.aborted) {
        failure=error?.message||'Text recognition could not finish.';
        job.abort();
      }
    } finally {
      engine?.close();
    }
  }
  try {
    await Promise.all(Array.from({length:parallel},readFrames));
    scope.complete=scope.samples.length===times.length;
  } finally {
    if(ocrJob===job) {
      ocrJob=null;
      el('screenIndex').disabled=el('screenNearby').disabled=false;
      el('screenStop').hidden=true;
      el('screenStatus').setAttribute('data-reused',String(scope.reused??0));
      scope.summary=scope.samples.length+' frames read'+location+' · every '+Number(step.toFixed(1))+' seconds.';
      if(scope.samples.length) {
        message('screenStatus',scope.summary+(failure?' '+failure:job.signal.aborted?' Stopped.':''));
        renderScreenText();
      } else message('screenStatus',failure || 'Stopped before any frames were read.');
    }
  }
};

el('trackNumbers').onclick=()=>{
  const selection=pickedMoment;
  if(selection?.source!==active||!selection.peak.lookup) return;
  const {source,peak}=selection;
  const scope=peak.ocrScope;
  if(!scope) return;
  const found=trackNearbyNumbers(screenSamples(scope),peak.lookup,peak,scope.step);
  const holder=el('numberRows');
  holder.replaceChildren();
  el('numberTrail').hidden=false;
  message('numberStatus',found.length
    ? 'Repeated values near “'+peak.lookup+'” in sampled frames.'
    : 'No nearby number repeated in the frames read so far.');
  for(const state of found){
    const row=button('',()=>{
      if(source!==active) return;
      return activateResult(source,{start:state.start,end:state.end,peak:{...state.peak,kind:'screen',isNumber:true}},row,true);
    });
    row.className='screen-hit';
    const time=document.createElement('time');time.textContent=clock(state.peak.time);
    const value=document.createElement('span');value.textContent=state.value;
    row.append(time,value);holder.append(row);
  }
  const compare=el('compareNumbers');
  const next=found.findLastIndex((state,index)=>index>0&&state.identity!==found[index-1].identity);
  const a=found[next-1]?.last,b=found[next]?.first;
  compare.hidden=!a||!b;
  compare.onclick=()=>{
    if(active!==source||compare.hidden) return;
    setPair({before:a.time,after:b.time,beforeBox:a.box,afterBox:b.box,
      origin:'review',prompt:peak.lookup.slice(0,160)},true);
    el('zoomPair').click();
  };
};
