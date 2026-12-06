let revisionMark=false,revisionJob,revisionPair,revisionRecovery;
function cancelRevisionMark() {revisionMark=false;}
function consumeRevisionMark() {
  const value=revisionMark;
  cancelRevisionMark();
  return value;
}

function clearRevision() {
  revisionJob?.abort();
  revisionJob=null;
  revisionPair=revisionRecovery=null;
  cancelRevisionMark();
  el('stopRevision').hidden=el('revisionResult').hidden=el('revisionManual').hidden=true;
  el('findRevision').disabled=false;
  message('revisionStatus','');
}

el('findRevision').onclick=()=>{
  if(!active || revisionJob) return;
  video.pause();
  const [l,t,r,b]=active.box;
  if(active.boxOrigin!=='user'||(r-l)*(b-t)>.24) {
    markingForSearch=false;
    traceAfterMark=false;
    if(el('drawArea').hidden) el('region').click();
    revisionMark=true;
    message('revisionStatus','Mark just the changed words or object in the player.');
    el('region').focus();
    return;
  }
  return scanRevision();
};
el('stopRevision').onclick=()=>revisionJob?.abort();
el('revisionManual').onclick=()=>revisionRecovery && openRecovery(revisionRecovery);

async function scanRevision() {
  const source=active;
  if(!source || revisionJob) return;
  const stop=Math.min(clipEnd(source.duration),video.currentTime);
  const start=Math.max(0,stop-30),crop=[...source.box];
  if(stop-start<2) {
    message('revisionStatus','Pause later in the video to compare it with earlier frames.');
    return;
  }
  pictureJob?.abort();
  ocrJob?.abort();
  source.scan?.abort();
  clearRevision();
  closeRecovery();
  const job=new AbortController();
  revisionJob=job;
  el('findRevision').disabled=true;
  el('stopRevision').hidden=false;
  const count=Math.floor((stop-start)*2)+1,frames=[];
  const style=el('traceMode').value==='graphic'?'graphic':'ink';
  message('revisionStatus','Checking the most recent source frames…');
  try {
    let reading=null,hit=null;
    for(let i=0;i<count&&!hit;i++) {
      const time=stop-i/2;
      checkSampleAbort(job.signal);
      const canvas=await queuedStill(source,time,160,job.signal);
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      const frame={time,pixels,width:canvas.width,height:canvas.height};
      frames.push(frame);
      if(i===0)reading=createEditEvidenceProbe(frame,crop,{style});
      if(!reading)break;
      hit=reading.accept(frame);
      if(i%6===0&&revisionJob===job)message('revisionStatus','Checking earlier frames · '+(i+1)+' of '+count);
    }
    if(revisionJob!==job||active!==source) return;
    revisionRecovery={start,stop,crop,rows:[]};
    el('revisionManual').hidden=false;
    const rows=reading?.observed()??[];
    const hardToAlign=rows.filter(row=>row.state==='unaligned'||row.state==='blocked').length;
    if(!hit&&hardToAlign>=frames.length*.34) {
      frames.reverse();
      const notify=(seen,total)=>{
        if(revisionJob===job)message('revisionStatus','Looking for the marked detail as it moves · '+seen+' of '+total+' frames');
      };
      hit=await findMovingRevision(frames,crop,job.signal,notify);
      if(revisionJob!==job||active!==source) return;
    }
    if(!hit) {
      message('revisionStatus','No clear change found. Choose readable frames on each side.');
      await openRecovery(revisionRecovery);
      return;
    }
    revisionPair={...hit,source};
    message('revisionStatus','Check the marked detail at '+clock(hit.before)+' and '+clock(hit.after)+'.');
    await renderRevision(revisionPair);
  } catch(error) {
    if(revisionJob!==job||active!==source) return;
    message('revisionStatus',job.signal.aborted?'Search stopped.':error.message);
    revisionRecovery={start,stop,crop,rows:[]};
    el('revisionManual').hidden=false;
  } finally {
    if(revisionJob===job) {
      revisionJob=null;
      el('stopRevision').hidden=true;
      el('findRevision').disabled=false;
    }
  }
}

function refreshRevisionCaptions() {
  const hit=revisionPair;
  const source=hit?.source===active?active:null;
  const before=source?captionAt(source,hit.before):'';
  const after=source?captionAt(source,hit.after):'';
  const shared=before===after?before:'';
  for(const [id,line] of [
    ['revisionBeforeCaption',shared?'':before],
    ['revisionAfterCaption',shared?'':after],
    ['revisionSharedCaption',shared]
  ]) {
    const caption=el(id);
    caption.textContent=line;
    caption.hidden=!line;
  }
}

async function renderRevision(hit) {
  for(const side of ['before','after']) {
    const isBefore=side==='before';
    const node=el(isBefore?'revisionBefore':'revisionAfter');
    const at=hit[side],box=hit[side+'Box'];
    const still=await queuedStill(hit.source,at,780,revisionJob?.signal);
    if(revisionPair!==hit||hit.source!==active) return;
    drawComparison(node.children[0],still,box,true);
    node.children[1].textContent=(isBefore?'Before ':'After ')+clock(at);
    node.onclick=()=>{
      if(hit.source!==active) return;
      pickedMoment=null;
      active.box=[...box];
      syncArea();
      jump(at,true);
    };
  }
  if(revisionPair===hit) {
    refreshRevisionCaptions();
    el('revisionResult').hidden=false;
  }
}

el('revisionPlay').onclick=()=>{
  if(revisionPair?.source!==active) return;
  const {before,after}=revisionPair;
  return playClip({before:Math.max(0,before-1),after:Math.min(active.duration,after+1.5)});
};
el('revisionCompare').onclick=()=>{
  if(revisionPair?.source!==active) return;
  const {before,after,beforeBox,afterBox}=revisionPair;
  setPair({before,after,beforeBox,afterBox,origin:'review'},true);
  el('zoomPair').click();
};
