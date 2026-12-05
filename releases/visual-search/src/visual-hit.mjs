function visualFrameHit(query,reference,frame,time) {
  const coarse=matchVisualQuery(query,frame);
  const verified=verifyVisualMatch(reference,frame,coarse);
  if(!coarse || Math.max(coarse.score,verified?.score??0)<MATCH_FLOOR) return null;
  return {time,score:verified ? coarse.score*.45+verified.score*.55 : coarse.score,
    box:verified && verified.score>=coarse.score-.1 ? verified.box : coarse.box};
}


function prepareFrameMatcher(first,second,mode='screenshot') {
  if(mode==='appearance') {
    const a=keypointImage(first), b=second && keypointImage(second);
    if(a.variants.length<8 || (b && b.variants.length<8)) return null;
    const convert=(match,time)=>match && {time,box:match.box,score:match.rank/(match.rank+6)};
    return (pixels,time)=>{
      const target=keypointImage(pixels);
      return [convert(keypointMatch(a,target),time), b ? convert(keypointMatch(b,target),time) : null];
    };
  }
  const a=prepareVisualQuery(first), refA=prepareVerifier(first);
  const b=second && prepareVisualQuery(second), refB=second && prepareVerifier(second);
  if(!a.usable || (b && !b.usable)) return null;
  return (pixels,time)=>{
    const frame=prepareVideoFrame(pixels);
    return [visualFrameHit(a,refA,frame,time), b ? visualFrameHit(b,refB,frame,time) : null];
  };
}
