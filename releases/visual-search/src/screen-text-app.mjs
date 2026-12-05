let ocrJob;
function clearScreenText() {
  ocrJob?.abort();
  ocrJob=null;
  el('screenIndex').disabled=false;
  el('screenStop').hidden=el('screenQueryForm').hidden=true;
  el('screenQuery').value='';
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
    empty.textContent='No matching text in the sampled frames.';
    holder.append(empty);
    return;
  }
  for(const hit of hits) {
    const {time,text,box}=hit.peak;
    const row=button('',async()=>{
      if(active!==source) return;
      await activateResult(source,{...hit,peak:{time,box}},null,true);
      message('matchContext','Recognized text at '+clock(time)+'. Check the words in the outlined source area.');
    });
    row.className='screen-hit';
    const timestamp=document.createElement('time'); timestamp.textContent=clock(time);
    const snippet=document.createElement('span'); snippet.textContent=text;
    row.append(timestamp,snippet);
    holder.append(row);
  }
}
el('screenQuery').oninput=renderScreenText;
el('screenStop').onclick=()=>ocrJob?.abort();

async function loadLocalOCR(signal) {
  if(typeof Worker!=='function' || typeof WebAssembly!=='object') throw new Error('On-screen text search needs a browser with Web Workers and WebAssembly.');
  enableOCRBrowser();
  const workerURL=URL.createObjectURL(new Blob([OCR_WORKER_SOURCE],{type:'text/javascript'}));
  let worker, dead=false;
  const close=()=>{
    if(dead) return;
    dead=true;
    if(worker) void worker.terminate();
    URL.revokeObjectURL(workerURL);
    signal.removeEventListener('abort',close);
  };
  signal.addEventListener('abort',close,{once:true});
  try {
    const lang=Uint8Array.from(atob(OCR_ENGLISH),char=>char.charCodeAt(0));
    worker=await Tesseract.createWorker([{code:'eng',data:lang}],1,{
      workerPath:workerURL,workerBlobURL:false,cacheMethod:'none',gzip:true,
      errorHandler:()=>{}
    });
    if(dead || signal.aborted) {void worker.terminate();throw new DOMException('Stopped','AbortError');}
    await worker.setParameters({tessedit_pageseg_mode:'11'});
    return {worker,close};
  } catch(error) {close();throw error;}
}

function abortable(promise,signal) {
  if(signal.aborted) return Promise.reject(new DOMException('Stopped','AbortError'));
  return new Promise((resolve,reject)=>{
    const abort=()=>{reject(new DOMException('Stopped','AbortError'));};
    signal.addEventListener('abort',abort,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}

el('screenIndex').onclick=async()=>{
  const source=active;
  if(!source || ocrJob) return;
  const job=new AbortController();
  let engine;
  ocrJob=job;
  const times=makeSearchGrid(source.duration,{budget:120});
  const step=Math.max(2.5,times.step), end=clipEnd(source.duration);
  source.screenIndex=[]; source.screenStep=step;
  el('screenIndex').disabled=true;
  el('screenStop').hidden=false;
  el('screenQueryForm').hidden=true;
  el('screenHits').replaceChildren();
  message('screenStatus','Starting local text recognition…');
  try {
    engine=await abortable(loadLocalOCR(job.signal),job.signal);
    for(let i=0;i*step<=end+.001;i++) {
      checkSampleAbort(job.signal);
      const time=i*step;
      const canvas=await queuedStill(source,time,960);
      const {data}=await abortable(engine.worker.recognize(canvas,{}, {text:true,blocks:true}),job.signal);
      source.screenIndex.push({time,lines:parseScreenText(data,canvas.width,canvas.height)});
      if(ocrJob===job) message('screenStatus','Reading frames · '+(i+1)+' of '+(Math.floor(end/step)+1));
    }
  } catch(error) {
    if(error.name!=='AbortError' && ocrJob===job) message('screenStatus',error?.message || 'Text recognition could not finish.');
  } finally {
    engine?.close();
    if(ocrJob===job) {
      ocrJob=null;
      el('screenIndex').disabled=false;
      el('screenStop').hidden=true;
      if(source.screenIndex.length) {
        el('screenQueryForm').hidden=false;
        message('screenStatus',source.screenIndex.length+' frames read · every '+Number(step.toFixed(1))+' seconds'
          +(job.signal.aborted?' · Stopped':'')+'.');
        renderScreenText();
      } else if(job.signal.aborted) message('screenStatus','Stopped before any frames were read.');
    }
  }
};
