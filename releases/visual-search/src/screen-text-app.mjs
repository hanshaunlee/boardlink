let ocrJob;
function clearScreenText() {
  ocrJob?.abort();
  ocrJob=null;
  el('screenIndex').disabled=el('screenNearby').disabled=false;
  el('screenStop').hidden=true;
  el('screenQuery').value='';
  el('screenExampleTask').hidden=true;
  el('screenHits').replaceChildren();
  message('screenStatus','');
}
function renderScreenText() {
  const source=active, query=el('screenQuery').value;
  const holder=el('screenHits');
  holder.replaceChildren();
  const scope=source?.screenView;
  if(!scope?.samples.length || !query.trim()) return;
  const hits=findScreenText(screenSamples(scope),query,scope.step);
  if(!hits.length) {
    const empty=document.createElement('p');
    empty.textContent=ocrJob?'No match in frames read so far.':scope.key==='full'
      ?'No matching text in the sampled frames. Pause near the moment and try Search nearby.'
      :'No matching text near here. For small words, mark the part of the frame that contains them and search again.';
    holder.append(empty);
    return;
  }
  for(const hit of hits) {
    const {time,text,approximate}=hit.peak;
    const row=button('',async()=>{
      if(active!==source) return;
      await activateResult(source,{...hit,peak:{...hit.peak,kind:'screen',lookup:query,ocrScope:scope}},row,true);
    });
    row.className='screen-hit';
    const timestamp=document.createElement('time'); timestamp.textContent=clock(time);
    const snippet=document.createElement('span'); snippet.textContent=text+(approximate?' · Possible reading':'');
    row.setAttribute('aria-pressed','false');
    row.append(timestamp,snippet);
    holder.append(row);
  }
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

async function loadLocalOCR(signal) {
  const engine=localTextWorker(signal);
  try {
    const data=Uint8Array.from(atob(OCR_ENGLISH),char=>char.charCodeAt(0));
    await engine.request('load',{options:{lstmOnly:true}});
    await engine.request('loadLanguage',{langs:[{code:'eng',data}],options:{cacheMethod:'none',gzip:true}},[data.buffer]);
    await engine.request('initialize',{langs:['eng'],oem:1,config:{}});
    await engine.request('setParameters',{params:{tessedit_pageseg_mode:'11'}});
    return engine;
  } catch(error) {engine.close();throw error;}
}

async function recognizeScreen(engine,canvas) {
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob) throw new Error('This frame could not be read.');
  const bytes=await blob.arrayBuffer();
  return engine.request('recognize',{image:new Uint8Array(bytes),options:{},output:{text:true,blocks:true}},[bytes]);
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
  const {times,step}=screenScanPlan(source.duration,at);
  const key=nearby?[at,...box].map(value=>value.toFixed(3)).join(':'):'full';
  const cached=nearby?source.nearbyText:source.fullText;
  const scope=cached?.key===key?cached:{samples:[],step,key,complete:false};
  if(nearby) source.nearbyText=scope;
  else source.fullText=scope;
  source.screenView=scope;
  if(scope.complete) {
    message('screenStatus',scope.summary);
    renderScreenText();
    return;
  }
  const job=new AbortController();
  let engine, failure='';
  ocrJob=job;
  el('screenIndex').disabled=el('screenNearby').disabled=true;
  el('screenStop').hidden=false;

  renderScreenText();
  const location=nearby?' near '+clock(at)+(marked?' in the marked area':''):'';
  message('screenStatus','Starting local text recognition'+location+'…');
  try {
    engine=await loadLocalOCR(job.signal);
    for(let i=scope.samples.length;i<times.length;i++) {
      checkSampleAbort(job.signal);
      const time=times[i];
      const still=await queuedStill(source,time,nearby?1440:960,job.signal,box);
      const canvas=marked?enlargedTextCrop(still):still;
      const data=await recognizeScreen(engine,canvas);
      scope.samples.push({time,lines:parseScreenText(data,canvas.width,canvas.height,box)});
      if(ocrJob===job && (i%3===0 || i===times.length-1)) {
        message('screenStatus','Reading'+location+' · '+(i+1)+' of '+times.length+' frames');
        renderScreenText();
      }
    }
    scope.complete=!job.signal.aborted;
  } catch(error) {
    if(error.name!=='AbortError') failure=error?.message || 'Text recognition could not finish.';
  } finally {
    engine?.close();
    if(ocrJob===job) {
      ocrJob=null;
      el('screenIndex').disabled=el('screenNearby').disabled=false;
      el('screenStop').hidden=true;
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
