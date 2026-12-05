async function createSearchMatcher(first,second,signal,mode) {
  const local=()=>{
    const score=prepareFrameMatcher(first,second,mode);
    return {usable:!!score,score,close(){}};
  };
  if(typeof Worker!=='function') return local();
  let worker, url, pending;
  const close=()=>{
    if(worker) worker.terminate();
    if(url) URL.revokeObjectURL(url);
    signal.removeEventListener('abort',abort);
    worker=null;url=null;
  };
  const abort=()=>{
    pending?.reject(new DOMException('Stopped','AbortError'));
    close();
  };
  function request(message,timeout=0) {
    if(signal.aborted) return Promise.reject(new DOMException('Stopped','AbortError'));
    return new Promise((resolve,reject)=>{
      const timer=timeout ? setTimeout(()=>settle(reject,new Error('Worker did not start')),timeout) : null;
      function settle(finish,value) {
        if(timer) clearTimeout(timer);
        pending=null;
        finish(value);
      }
      pending={resolve:value=>settle(resolve,value),reject:error=>settle(reject,error)};
      try {worker.postMessage(message);} catch(error) {pending.reject(error);}
    });
  }
  try {
    url=URL.createObjectURL(new Blob([VISUAL_WORKER_SOURCE],{type:'text/javascript'}));
    worker=new Worker(url);
    worker.onmessage=event=>{
      if(event.data.error) pending?.reject(new Error(event.data.error));
      else pending?.resolve(event.data.value);
    };
    worker.onerror=event=>{
      event.preventDefault();
      pending?.reject(new Error('Image worker unavailable'));
    };
    signal.addEventListener('abort',abort,{once:true});
    const usable=await request({first,second,mode},2000);
    return {usable,score:(pixels,time)=>request({pixels,time}),close,worker:true};
  } catch(error) {
    close();
    if(signal.aborted) throw error;
    return local();
  }
}
