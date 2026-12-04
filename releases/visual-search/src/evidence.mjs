import {evidenceFeatures} from './evidence-features.mjs';
import {evidenceWeights} from './evidence-weights.mjs';

export function predictEvidence(features) {
  const {input,width,output,mean,std,weights,classes}=evidenceWeights;
  const normalized=features.map((x,i)=>(x-mean[i])/std[i]);
  const b=input*width,c=b+width,d=c+width*output;
  const hidden=Array.from({length:width},(_,j)=>Math.tanh(normalized.reduce((sum,v,i)=>sum+v*weights[j*input+i],weights[b+j])));
  const logits=Array.from({length:output},(_,j)=>hidden.reduce((sum,v,i)=>sum+v*weights[c+j*width+i],weights[d+j]));
  const max=Math.max(...logits),exp=logits.map(x=>Math.exp(x-max)),total=exp.reduce((a,b)=>a+b,0);
  return Object.fromEntries(classes.map((name,i)=>[name,exp[i]/total]));
}

export function verifyFrame(reference, frame, coarse) {
  if (coarse.state==='unaligned' || !reference) return coarse;
  const {dx=0,dy=0,scale=1}=coarse, move=Math.hypot(dx,dy)+50*Math.abs(scale-1);
  const f=evidenceFeatures(reference,frame,[dx,dy,scale]), p=predictEvidence(f);
  let state='occluded', why='insufficient support';
  if (f[6]>=.76 && f[7]>=.92 && frame.polarity===reference.frame.polarity) {
    if(p.complete>=.67 && f[0]>=.78 && f[2]>=.55 && f[4]>=.41) {
      state='matches'; why='complete selected strokes';
    } else if(f[0]<=.38 && (p.earlier>=.64 || (p.unsafe<=.24 && f[0]<=.19 && f[4]<=.12 && f[6]>=.89))) {
      // The fitted warp and an unwarped view can disagree on small pans or
      // repeated letters. Keep the original evidence visible and withhold a claim.
      const fixed=move>=3?evidenceFeatures(reference,frame):null;
      if(fixed && fixed[0]>=.61 && fixed[6]>=.76) why='alignment disagreement';
      else {state='earlier'; why='earlier visible state';}
    } else if(p.partial>=.35 || (f[0]>.4 && f[2]<.55)) {
      why='partial selected strokes';
    }
  }
  return {...coarse,state,why,evidence:{complete:p.complete,earlier:p.earlier,partial:p.partial,unsafe:p.unsafe,
    support:f[0],weakComponent:f[2],weakTile:f[4]}};
}

export async function refineEvidence(hit, observe, {rounds=2}={}) {
  if(!hit) return {hit:null,probes:[]};
  let before={time:hit.before,shift:hit.earlierShift},after={time:hit.after,shift:hit.laterShift};
  const probes=[];
  for(let pass=0;pass<rounds && after.time-before.time>.3;pass++){
    const span=after.time-before.time,start=before.time;
    const rows=[];
    for(const fraction of [.25,.5,.75]){
      const time=start+span*fraction;
      const reused=probes.find(row=>Math.abs(row.time-time)<.0005);
      if(reused){rows.push(reused);continue}
      const row=await observe(time);
      probes.push(row); rows.push(row);
    }
    if(rows.some(row=>row.state==='unaligned'))return {hit:null,probes};
    let seenComplete=false, contradictory=false;
    for(const row of rows){
      if(row.state==='matches')seenComplete=true;
      if(row.state==='earlier' && seenComplete)contradictory=true;
    }
    if(contradictory)return {hit:null,probes};
    const lastEarlier=rows.findLast(row=>row.state==='earlier');
    const firstComplete=rows.find(row=>row.state==='matches');
    const shift=row=>[row.dx??0,row.dy??0,row.scale??1];
    if(!lastEarlier&&!firstComplete)break;
    if(lastEarlier)before={time:lastEarlier.time,shift:shift(lastEarlier)};
    if(firstComplete)after={time:firstComplete.time,shift:shift(firstComplete)};
  }
  return {hit:{before:before.time,after:after.time,gap:after.time-before.time,
    earlierShift:before.shift,laterShift:after.shift},probes};
}
