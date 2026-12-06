let ocrJob;
function clearScreenText() {
  ocrJob?.abort();
  ocrJob=null;
  el('screenIndex').disabled=false;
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
  if(!source?.screenIndex || !query.trim()) return;
  const hits=findScreenText(source.screenIndex,query,source.screenStep);
  if(!hits.length) {
    const empty=document.createElement('p');
    empty.textContent=ocrJob?'No match in frames read so far.':'No matching text in the sampled frames.';
    holder.append(empty);
    return;
  }
  for(const hit of hits) {
    const {time,text,approximate}=hit.peak;
    const row=button('',async()=>{
      if(active!==source) return;
      await activateResult(source,{...hit,peak:{...hit.peak,kind:'screen',lookup:query}},row,true);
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

el('screenQueryForm').onsubmit=async event=>{
  event.preventDefault();
  const source=active;
  if(!source || ocrJob || !screenWords(el('screenQuery').value).length) return;
  if(source.screenComplete) {renderScreenText();return;}
  const job=new AbortController();
  let engine, failure='';
  ocrJob=job;
  const times=makeSearchGrid(source.duration,{budget:120});
  const step=Math.max(2.5,times.step), end=clipEnd(source.duration);
  source.screenIndex??=[]; source.screenStep=step;
  el('screenIndex').disabled=true;
  el('screenStop').hidden=false;

  el('screenHits').replaceChildren();
  message('screenStatus','Starting local text recognition…');
  try {
    engine=await loadLocalOCR(job.signal);
    for(let i=source.screenIndex.length;i*step<=end+.001;i++) {
      checkSampleAbort(job.signal);
      const time=i*step;
      const canvas=await queuedStill(source,time,960);
      const data=await recognizeScreen(engine,canvas);
      source.screenIndex.push({time,lines:parseScreenText(data,canvas.width,canvas.height)});
      if(ocrJob===job) {

        message('screenStatus','Reading frames · '+(i+1)+' of '+(Math.floor(end/step)+1));
        if(el('screenQuery').value && i%4===0) renderScreenText();
      }
    }
    source.screenComplete=!job.signal.aborted;
  } catch(error) {
    if(error.name!=='AbortError') failure=error?.message || 'Text recognition could not finish.';
  } finally {
    engine?.close();
    if(ocrJob===job) {
      ocrJob=null;
      el('screenIndex').disabled=false;
      el('screenStop').hidden=true;
      if(source.screenIndex.length) {

        message('screenStatus',source.screenIndex.length+' frames read · every '+Number(step.toFixed(1))+' seconds'
          +(failure?' · '+failure:job.signal.aborted?' · Stopped':'')+'.');
        renderScreenText();
      } else message('screenStatus',failure || 'Stopped before any frames were read.');
    }
  }
};


el('trackNumbers').onclick=()=>{
  const selection=pickedMoment;
  if(selection?.source!==active||!selection.peak.lookup) return;
  const {source,peak}=selection;
  const found=trackNearbyNumbers(source.screenIndex,peak.lookup,peak,source.screenStep);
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
