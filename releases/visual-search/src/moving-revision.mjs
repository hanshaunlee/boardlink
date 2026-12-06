import {frameSignature,findVisualChanges} from './video-map.mjs';

export const findMovingRevision=(()=>{
function stableStateReference(before,after,width,height,exclude=()=>false) {
  const selected=[];
  for(let y=2;y<height-2;y++) for(let x=2;x<width-2;x++) {
    if(exclude(x,y))continue;
    const at=(y*width+x)*4;
    const delta=[0,1,2].reduce((max,c)=>Math.max(max,Math.abs(before[at+c]-after[at+c])),0);
    if(delta>9) continue;
    const gx=Math.abs(readGray(before,at+4)-readGray(before,at-4));
    const gy=Math.abs(readGray(before,at+width*4)-readGray(before,at-width*4));
    const energy=Math.min(gx,gy)*1.6+Math.max(gx,gy)*.4;
    if(energy>=14) selected.push({x,y,at,tone:readGray(before,at),energy});
  }
  selected.sort((a,b)=>b.energy-a.energy);
  const anchors=[],cells=new Set();
  const grid=Math.max(3,Math.round(width/12));
  for(const point of selected) {
    const cell=Math.floor(point.x/grid)+':'+Math.floor(point.y/grid);
    if(cells.has(cell)) continue;
    cells.add(cell);anchors.push(point);
    if(anchors.length>=100) break;
  }
  if(anchors.length<18) return null;
  const xs=anchors.map(p=>p.x),ys=anchors.map(p=>p.y);
  const support=(Math.max(...xs)-Math.min(...xs))*(Math.max(...ys)-Math.min(...ys))/(width*height);
  return support>.31?anchors:null;
}

function readGray(source,index) {
  return (77*source[index]+150*source[index+1]+29*source[index+2])/256;
}

function placeReference(anchors,pixels,width,height,patchWidth,patchHeight) {
  if(patchWidth>width||patchHeight>height) return null;
  const luma=new Float32Array(width*height);
  for(let i=0;i<luma.length;i++) luma[i]=readGray(pixels,i*4);
  function analyze(points) {
    const mean=points.reduce((total,point)=>total+point.tone,0)/points.length;
    const centered=points.map(point=>({index:point.y*width+point.x,signal:point.tone-mean}));
    return {centered,energy:centered.reduce((total,point)=>total+point.signal*point.signal,0)};
  }
  const full=analyze(anchors),rough=analyze(anchors.filter((_,index)=>index%3===0));
  function evaluate(x,y,reference) {
    const origin=y*width+x;
    let sum=0,squares=0,inner=0;
    for(const point of reference.centered) {
      const signal=luma[origin+point.index];
      sum+=signal;squares+=signal*signal;inner+=point.signal*signal;
    }
    const variance=squares-sum*sum/reference.centered.length;
    return reference.energy>0&&variance>0 ? inner/Math.sqrt(reference.energy*variance) : -1;
  }
  const candidates=[];
  const dx=width-patchWidth,dy=height-patchHeight;
  const step=1;
  for(let y=0;y<=dy;y+=step) for(let x=0;x<=dx;x+=step) candidates.push({x,y,score:evaluate(x,y,rough)});
  const trial=candidates.sort((a,b)=>b.score-a.score).slice(0,30);
  let best=null,second=null;
  const refined=[],visited=new Set();
  for(const center of trial) for(let y=center.y-1;y<=center.y+1;y++) for(let x=center.x-1;x<=center.x+1;x++) {
    const key=y*width+x;
    if(x<0||y<0||x>dx||y>dy||visited.has(key))continue;
    visited.add(key);
    refined.push({x,y,score:evaluate(x,y,full)});
  }
  refined.sort((a,b)=>b.score-a.score);
  best=refined[0];
  if(!best||best.score<.87)return null;
  second=refined.find(other=>Math.hypot(best.x-other.x,best.y-other.y)>3);
  if(second&&best.score-second.score<.035)return {ambiguous:true,score:best.score};
  return best;
}



function statePixelBounds(pixels,width,height) {
  const solid=new Uint8Array(width*height),seen=new Uint8Array(width*height);
  for(const {index} of pixels) solid[Math.floor(index/4)]=1;
  const components=[];
  for(let point=0;point<solid.length;point++) {
    if(!solid[point]||seen[point])continue;
    const queue=[point];seen[point]=1;
    let l=width,t=height,r=0,b=0;
    for(let i=0;i<queue.length;i++) {
      const at=queue[i],x=at%width,y=Math.floor(at/width);
      l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1);
      for(let oy=-1;oy<=1;oy++) for(let ox=-1;ox<=1;ox++) {
        const nx=x+ox,ny=y+oy,next=ny*width+nx;
        if(nx<0||nx>=width||ny<0||ny>=height||!solid[next]||seen[next])continue;
        seen[next]=1;queue.push(next);
      }
    }
    if(queue.length>=4)components.push({l,t,r,b,count:queue.length});
  }
  components.sort((a,b)=>b.count-a.count);
  const main=components[0];
  if(!main)return null;
  let {l,t,r,b}=main;
  const spanX=Math.max(2,Math.ceil(width*.12)),spanY=Math.max(2,Math.ceil(height*.1));
  for(const item of components.slice(1,6)) {
    if(item.l>r+spanX||item.r<l-spanX||item.t>b+spanY||item.b<t-spanY)continue;
    l=Math.min(l,item.l);t=Math.min(t,item.t);r=Math.max(r,item.r);b=Math.max(b,item.b);
  }
  if((r-l)*(b-t)>width*height*.44)return null;
  return [Math.max(0,l-1),Math.max(0,t-1),Math.min(width,r+1),Math.min(height,b+1)];
}

// A small spatial filter suppresses chroma subsampling differences as a
// moving edge crosses the codec's pixel grid. Keep the original for tracking.
function filteredChannel(pixels,index,stride) {
  const left=index-4,right=index+4;
  return (pixels[left-stride]+2*pixels[index-stride]+pixels[right-stride]+
    2*pixels[left]+4*pixels[index]+2*pixels[right]+
    pixels[left+stride]+2*pixels[index+stride]+pixels[right+stride])/16;
}

function createObservedDetail(reference,patchWidth,patchHeight) {
  const interior=(x,y)=>x>patchWidth*.22&&x<patchWidth*.78&&y>patchHeight*.22&&y<patchHeight*.78;
  const model=stableStateReference(reference,reference,patchWidth,patchHeight,interior);
  if(!model)return null;
  function inspect(pixels,width,height) {
    const location=placeReference(model,pixels,width,height,patchWidth,patchHeight);
    if(!location||location.ambiguous)return {state:location?.ambiguous?'ambiguous':'unaligned'};
    const gains=[],offsets=[];
    const sampleIndex=(x,y)=>((location.y+y)*width+location.x+x)*4;
    for(let channel=0;channel<3;channel++) {
      const pair=model.map(point=>[reference[point.at+channel],pixels[sampleIndex(point.x,point.y)+channel]]);
      const a=pair.reduce((sum,p)=>sum+p[0],0)/pair.length,b=pair.reduce((sum,p)=>sum+p[1],0)/pair.length;
      let variance=0,coefficient=0;
      for(const [x,y] of pair) {
        variance+=(x-a)**2;
        coefficient+=(x-a)*(y-b);
      }
      const gain=variance>1?Math.max(.68,Math.min(1.48,coefficient/variance)):1;
      gains.push(gain);offsets.push(b-gain*a);
    }
    const mask=new Int8Array(patchWidth*patchHeight);
    let count=0,outerChanges=0,interiorPixels=0,outerPixels=0;
    for(let y=1;y<patchHeight-1;y++) for(let x=1;x<patchWidth-1;x++) {
      const at=y*patchWidth+x,observed=sampleIndex(x,y);
      let delta=0;
      for(let channel=0;channel<3;channel++) {
        const expected=filteredChannel(reference,at*4+channel,patchWidth*4);
        const predicted=gains[channel]*expected+offsets[channel];
        const difference=filteredChannel(pixels,observed+channel,width*4)-Math.max(0,Math.min(255,predicted));
        if(Math.abs(difference)>Math.abs(delta))delta=difference;
      }
      if(interior(x,y)) {
        interiorPixels++;
        if(Math.abs(delta)>=34){mask[at]=Math.sign(delta);count++;}
      } else {
        outerPixels++;
        if(Math.abs(delta)>=36)outerChanges++;
      }
    }
    const strong=Math.max(6,Math.ceil(interiorPixels*.035));
    const state=outerChanges/outerPixels>.12||count>interiorPixels*.53
      ?'unclear':count>=strong?'different':count<=strong*.4?'matching':'unclear';
    return {state,mask,location,frameWidth:width,frameHeight:height};
  }
  return {inspect,patchWidth,patchHeight};
}

function visualMaskAgreement(a,b) {
  let overlap=0,extent=0;
  for(let i=0;i<a.length;i++) {
    if(a[i]||b[i])extent++;
    if(a[i]&&a[i]===b[i])overlap++;
  }
  return overlap/Math.max(1,extent);
}

function brieflyReturnedToReference(rows,index,end,step) {
  const candidate=rows[index];
  let earliest=candidate.time;
  for(let i=index-1;i>=1;i--) {
    const row=rows[i];
    if(end.time-row.time>3||row.state==='cut'||row.state==='ambiguous'||row.state==='unaligned') break;
    if(row.state==='different') {
      if(visualMaskAgreement(candidate.mask,row.mask)<.64)break;
      earliest=row.time;
      continue;
    }
    const predecessor=rows[i-1];
    if(row.state==='matching'&&predecessor.state==='matching'&&row.time-predecessor.time<=step*1.3)
      return end.time-earliest<=2.25;
  }
  return false;
}

function latestMovingRevision(rows,model,{maxTransit=5,sampleStep=.5}={}) {
  let stableEnd=null,endCount=0,lastMatching=null;
  for(let i=rows.length-1;i>=0;i--) {
    const row=rows[i];
    if(row.state==='unaligned'||row.state==='ambiguous'||row.state==='cut')return null;
    if(row.state==='matching') {
      endCount=lastMatching&&lastMatching.time-row.time<=sampleStep*1.3?endCount+1:1;
      lastMatching=row;
      if(endCount>=2)stableEnd=row;
      continue;
    }
    if(!stableEnd||row.state!=='different'||stableEnd.time-row.time>maxTransit)continue;
    const previous=rows[i-1];
    if(previous?.state!=='different'||row.time-previous.time>sampleStep*1.3||
      visualMaskAgreement(row.mask,previous.mask)<.66)continue;
    if(brieflyReturnedToReference(rows,i,stableEnd,sampleStep))continue;
    const pixels=[];
    for(let j=0;j<row.mask.length;j++) if(row.mask[j]&&row.mask[j]===previous.mask[j])pixels.push({index:j*4});
    const zone=statePixelBounds(pixels,model.patchWidth,model.patchHeight);
    if(!zone)continue;
    const box=frame=>zone.map((coordinate,index)=>
      (coordinate+(index%2?frame.location.y:frame.location.x))/(index%2?frame.frameHeight:frame.frameWidth));
    return {before:row.time,after:stableEnd.time,beforeBox:box(row),afterBox:box(stableEnd)};
  }
  return null;
}

function sceneSignatureOutsideMark(pixels,width,height,box) {
  const copy=new Uint8Array(pixels);
  const [left,top,right,bottom]=box.map((v,i)=>Math.round(v*(i%2?height:width)));
  // Remove the perceived change itself from the cap on same-scene evidence.
  for(let y=top;y<bottom;y++) {
    copy.fill(127,(y*width+left)*4,(y*width+right)*4);
  }
  return frameSignature(copy,width,height);
}

function markSceneBoundaries(rows,sceneSamples) {
  const breaks=new Set(findVisualChanges(sceneSamples).map(item=>item.time));
  return rows.map(row=>breaks.has(row.time)?{time:row.time,state:'cut'}:row);
}

function cutObservedReference(frame,box) {
  const {width,height,pixels}=frame;
  const [l,t,r,b]=box.map((value,index)=>Math.round(value*(index%2?height:width)));
  const w=r-l,h=b-t;
  if(w<18||h<14)return null;
  const cropped=new Uint8Array(w*h*4);
  for(let y=t;y<b;y++)cropped.set(pixels.subarray((y*width+l)*4,(y*width+r)*4),(y-t)*w*4);
  return {pixels:cropped,width:w,height:h};
}

async function findMovingRevision(frames,box,signal,progress=()=>{}) {
  if(frames.length<5)return null;
  const captured=cutObservedReference(frames.at(-1),box);
  if(!captured)return null;
  const model=createObservedDetail(captured.pixels,captured.width,captured.height);
  if(!model)return null;
  const analysis=[],signatures=[];
  for(const [index,frame] of frames.entries()) {
    if(signal?.aborted)throw new DOMException('Stopped','AbortError');
    const state=model.inspect(frame.pixels,frame.width,frame.height);
    const localBox=state.location?[
      state.location.x/frame.width,state.location.y/frame.height,
      (state.location.x+captured.width)/frame.width,(state.location.y+captured.height)/frame.height
    ]:box;
    analysis.push({...state,time:frame.time});
    signatures.push({time:frame.time,...sceneSignatureOutsideMark(frame.pixels,frame.width,frame.height,localBox)});
    if(index%6===0) {
      progress(index+1,frames.length);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  if(signal?.aborted)throw new DOMException('Stopped','AbortError');
  return latestMovingRevision(markSceneBoundaries(analysis,signatures),model);
}
return findMovingRevision;
})();
