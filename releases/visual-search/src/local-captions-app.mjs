let captionJob;
const localSession=el('localSession')?.content;

function resetCaptionGenerator() {
  captionJob?.controller.abort();
  captionJob=null;
  el('generateCaptions').hidden=el('sourceEvidenceTranscribe').hidden=!localSession;
  el('generateCaptions').disabled=false;
  el('cancelCaptions').hidden=true;
  el('captionOriginStatus').hidden=true;
  message('captionOriginStatus','');
}

async function generateLocalCaptions(returnToEvidence=false) {
  const source=active;
  if(!source||!localSession||captionJob)return;
  const controller=new AbortController();
  const job={source,controller};
  captionJob=job;
  el('generateCaptions').disabled=true;
  el('cancelCaptions').hidden=false;
  el('captionOriginStatus').hidden=false;
  message('captionOriginStatus','Reading the audio on this device…');
  try {
    const response=await fetch('/api/captions',{
      method:'POST', headers:{'X-BoardLink-Session':localSession},
      body:source.file, signal:controller.signal
    });
    const result=await response.json();
    if(!response.ok) throw new Error(result.error||'The local transcription did not finish.');
    if(source!==active||captionJob!==job||controller.signal.aborted)return;
    applySourceCaptions(source,captionsFrom(result.captions,source.duration),true);
    if(returnToEvidence) {
      switchFindMode('evidence');
      if(el('sourceQuestion').value.trim()) el('sourceEvidenceForm').requestSubmit();
    }
  } catch(error) {
    if(source===active&&captionJob===job) {
      const status=el('captionOriginStatus');
      status.hidden=false;
      message('captionOriginStatus',controller.signal.aborted?'Transcription stopped.':error.message);
    }
  } finally {
    if(captionJob===job) {
      captionJob=null;
      el('generateCaptions').disabled=false;
      el('cancelCaptions').hidden=true;
    }
  }
}
el('generateCaptions').onclick=()=>generateLocalCaptions();
el('sourceEvidenceTranscribe').onclick=()=>{
  switchFindMode('caption');
  return generateLocalCaptions(true);
};
el('cancelCaptions').onclick=()=>captionJob?.controller.abort();
