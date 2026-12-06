function clearSourceEvidence() {
  el('sourceQuestion').value='';
  el('sourceEvidenceRows').replaceChildren();
  message('sourceEvidenceStatus','');
}

el('sourceEvidenceForm').onsubmit=event=>{
  event.preventDefault();
  const source=active,question=el('sourceQuestion').value.trim();
  if(!source||!question)return;
  const holder=el('sourceEvidenceRows');
  holder.replaceChildren();
  const samples=source.fullText?.samples.length ? screenSamples(source.fullText) :
    source.nearbyText?.samples.length ? screenSamples(source.nearbyText) : [];
  const cues=source.cues;
  if(!samples.length&&!cues.length) {
    message('sourceEvidenceStatus','Add captions or read the on-screen text to search this recording.');
    return;
  }
  const matches=findSourceEvidence({cues,samples},question);
  if(!matches.length) {
    message('sourceEvidenceStatus','Nothing in the available source matches those terms. Try a name, value, or phrase you remember.');
    return;
  }
  message('sourceEvidenceStatus','Open a source passage to see it in the recording.');
  for(const match of matches) {
    const card=button('',()=>{
      if(active!==source)return;
      const focusBoxes=match.focusBoxes;
      const box=focusBoxes.length ? focusBoxes.reduce(([l,t,r,b],[x,y,u,v])=>[
        Math.min(l,x),Math.min(t,y),Math.max(r,u),Math.max(b,v)
      ],[1,1,0,0]) : match.box;
      const peak={time:match.start,kind:match.kind,text:match.text,box,focusBoxes};
      return activateResult(source,{start:match.start,end:match.end,peak},card,true);
    });
    card.className='screen-hit source-evidence-row';
    card.setAttribute('aria-pressed','false');
    const when=document.createElement('time');
    when.textContent=clock(match.start);
    const detail=document.createElement('span');
    const type=document.createElement('small');
    type.textContent=match.kind==='caption'?'Caption':'On screen';
    const quote=document.createElement('span');
    quote.textContent=match.text;
    detail.append(type,quote);
    card.append(when,detail);
    holder.append(card);
  }
};
