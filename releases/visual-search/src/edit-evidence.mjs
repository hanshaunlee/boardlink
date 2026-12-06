// Compare visible states inside a marked region. Geometry and exposure are
// estimated outside the region so the edit itself cannot explain the fit.
const clampEdit=(value,low,high)=>Math.max(low,Math.min(high,value));
const medianEdit=values=>{
  values.sort((a,b)=>a-b);
  return values[Math.floor(values.length/2)];
};

function describeEditFrame(data,width,height) {
  const luma=new Uint8Array(width*height);
  for(let i=0;i<luma.length;i++) luma[i]=(77*data[i*4]+150*data[i*4+1]+29*data[i*4+2])>>8;
  return luma;
}

function prepareEditAnchor(anchor,region) {
  const {width:w,height:h}=anchor;
  const [left,top,right,bottom]=region.map((v,i)=>Math.round(v*(i%2?h:w)));
  const radius=clampEdit(Math.round(w*.018),2,5), margin=radius+2;
  const luma=describeEditFrame(anchor.pixels,w,h), context=[], anchors=[], target=[];
  for(let y=margin;y<h-margin;y++) for(let x=margin;x<w-margin;x++) {
    const i=y*w+x;
    if(x>=left&&x<right&&y>=top&&y<bottom) {
      target.push(i);
      continue;
    }
    if(x>=left-3&&x<right+3&&y>=top-3&&y<bottom+3) continue;
    if(x%3!==0||y%3!==0) continue;
    const gx=luma[i+1]-luma[i-1],gy=luma[i+w]-luma[i-w];
    context.push(i);
    if(Math.abs(gx)+Math.abs(gy)>=19) anchors.push({i,gx,gy,x,y});
  }
  return {w,h,anchor,luma,context,anchors,target,region,radius};
}

function alignEditFrame(reference,luma) {
  const {w,radius,anchors,context}=reference;
  if(anchors.length<12) return null;
  const stride=Math.max(1,Math.ceil(anchors.length/260));
  let best=null;
  for(let dy=-radius;dy<=radius;dy++) for(let dx=-radius;dx<=radius;dx++) {
    const shift=dy*w+dx,coherent=[];
    let support=0, total=0;
    for(let n=0;n<anchors.length;n+=stride) {
      const point=anchors[n],at=point.i+shift;
      const gx=luma[at+1]-luma[at-1],gy=luma[at+w]-luma[at-w];
      const norm1=Math.hypot(point.gx,point.gy),norm2=Math.hypot(gx,gy);
      total++;
      if(norm2<.34*norm1||norm2>3.8*norm1) continue;
      const direction=(gx*point.gx+gy*point.gy)/(norm1*norm2);
      if(direction>=.80){support+=direction;coherent.push(point);}
    }
    const alignment=support/total;
    const rank=alignment-.003*(Math.abs(dx)+Math.abs(dy));
    if(!best||rank>best.rank) best={dx,dy,shift,alignment,rank,coherent};
  }
  if(!best || best.alignment<.48 || best.coherent.length<10||context.length<30) return null;
  return best;
}

function exposureEdit(reference,frame,shift) {
  const {context,anchor}=reference;
  const adjustments=[];
  for(let c=0;c<3;c++) {
    const ratios=[];
    for(const idx of context) {
      const a=anchor.pixels[idx*4+c],b=frame.pixels[(idx+shift)*4+c];
      if(a>=24&&a<=240) ratios.push(b/a);
    }
    const ratio=ratios.length>=24?clampEdit(medianEdit(ratios),.68,1.4):1;
    const offsets=context.map(i=>frame.pixels[(i+shift)*4+c]-anchor.pixels[i*4+c]*ratio);
    adjustments.push([ratio,clampEdit(medianEdit(offsets),-20,20)]);
  }
  return adjustments;
}

function mapEditFrame(reference,frame,style) {
  const {w,h,anchor,context,target}=reference;
  if(frame.width!==w||frame.height!==h||frame.pixels.length!==w*h*4) return null;
  const luma=describeEditFrame(frame.pixels,w,h),motion=alignEditFrame(reference,luma);
  if(!motion) return null;
  const {shift}=motion,adjustments=exposureEdit(reference,frame,shift);
  function difference(i) {
    let largest=0,m=0;
    for(let c=0;c<3;c++) {
      const [gain,offset]=adjustments[c];
      const expected=clampEdit(anchor.pixels[i*4+c]*gain+offset,0,255);
      const change=frame.pixels[(i+shift)*4+c]-expected;
      if(Math.abs(change)>m) {m=Math.abs(change);largest=change;}
    }
    return largest;
  }
  const outside=context.reduce((sum,i)=>sum+Number(Math.abs(difference(i))>30),0)/context.length;
  if(outside>.13) return {time:frame.time,state:'blocked',alignment:motion.alignment};
  const mask=new Int8Array(w*h);
  let count=0;
  for(const i of target) {
    const delta=difference(i);
    if(Math.abs(delta)<(style==='graphic'?25:27)) continue;
    mask[i]=delta>0?1:-1;count++;
  }
  const threshold=Math.max(5,Math.ceil(target.length*.008));
  const type=count<Math.max(4,threshold*.55)?'matching'
    : count>=threshold && count<=target.length*(style==='graphic'?.62:.43)?'different':'blocked';
  return {time:frame.time,state:type,dx:motion.dx,dy:motion.dy,mask,count,alignment:motion.alignment};
}

function agreementEdit(a,b,target) {
  let intersect=0,union=0;
  for(const i of target) {
    if(a.mask[i]||b.mask[i]) union++;
    if(a.mask[i]&&a.mask[i]===b.mask[i]) intersect++;
  }
  return intersect/Math.max(1,union);
}

function locateChangedPixels(earlier,previous,reference,style) {
  const {w,h,target}=reference;
  const pixels=target.filter(i=>earlier.mask[i]&&earlier.mask[i]===previous.mask[i]);
  if(pixels.length<5) return null;
  const mask=new Uint8Array(w*h), seen=new Uint8Array(w*h);
  for(const i of pixels) mask[i]=1;
  const clusters=[];
  for(const i of pixels) {
    if(seen[i]) continue;
    const points=[i];seen[i]=1;
    for(let j=0;j<points.length;j++) {
      const at=points[j];
      for(const dy of [-1,0,1]) for(const dx of [-1,0,1]) {
        const q=at+dy*w+dx;
        if(mask[q]&&!seen[q]) {seen[q]=1;points.push(q);}
      }
    }
    if(points.length<3) continue;
    const xs=points.map(i=>i%w),ys=points.map(i=>Math.floor(i/w));
    const box=[Math.min(...xs),Math.min(...ys),Math.max(...xs)+1,Math.max(...ys)+1];
    const density=points.length/((box[2]-box[0])*(box[3]-box[1]));
    // A densely filled foreground block is poor evidence of a stroke edit.
    if(style!=='graphic'&&density>.80&&(box[2]-box[0])>7&&(box[3]-box[1])>7) continue;
    clusters.push({box,count:points.length});
  }
  clusters.sort((a,b)=>b.count-a.count);
  const primary=clusters[0];
  if(!primary||primary.count<5) return null;
  const merged=[...primary.box];
  for(const {box,count} of clusters.slice(1,7)) {
    if(count<3||box[0]>merged[2]+4||box[2]<merged[0]-4||box[1]>merged[3]+3||box[3]<merged[1]-3) continue;
    merged[0]=Math.min(merged[0],box[0]);merged[1]=Math.min(merged[1],box[1]);
    merged[2]=Math.max(merged[2],box[2]);merged[3]=Math.max(merged[3],box[3]);
  }
  if((merged[2]-merged[0])*(merged[3]-merged[1])>target.length*.62) return null;
  return [clampEdit(merged[0]-2,0,w)/w,clampEdit(merged[1]-2,0,h)/h,
    clampEdit(merged[2]+2,0,w)/w,clampEdit(merged[3]+2,0,h)/h];
}

function newEditTracker(reference,style,maxGap) {
  const state={after:null,matches:0,earlier:null,pair:null,ended:false};
  function accept(row) {
    if(state.ended||state.pair)return state.pair;
    if(row.state==='unaligned') {
      state.ended=true;
      return null;
    }
    if(row.state==='matching') {
      if(state.earlier) {
        state.earlier=null;
        state.after=null;
        state.matches=0;
      }
      state.after=row;
      state.matches++;
      return null;
    }
    if(!state.after||state.matches<2||state.after.time-row.time>maxGap||row.state!=='different')return null;
    if(!state.earlier||state.earlier.time-row.time>1.65||agreementEdit(row,state.earlier,reference.target)<.58) {
      state.earlier=row;
      return null;
    }
    const change=locateChangedPixels(state.earlier,row,reference,style);
    if(!change) {
      state.earlier=row;
      return null;
    }
    const shift=(event)=>change.map((coordinate,index)=>
      clampEdit(coordinate+(index%2?event.dy/reference.h:event.dx/reference.w),0,1));
    state.pair={before:state.earlier.time,after:state.after.time,beforeBox:shift(state.earlier),afterBox:shift(state.after)};
    return state.pair;
  }
  return {accept};
}

function usableEditReference(anchor,region) {
  if(!anchor||region.length!==4||anchor.width<24||anchor.height<24||
    anchor.pixels.length!==anchor.width*anchor.height*4)return null;
  const reference=prepareEditAnchor(anchor,region);
  return reference.target.length>=24?reference:null;
}

export function createEditEvidenceProbe(anchor,region,{style='ink',maxGap=10}={}) {
  const reference=usableEditReference(anchor,region);
  if(!reference)return null;
  const machine=newEditTracker(reference,style,maxGap);
  const seen=[];
  function accept(frame) {
    const row=mapEditFrame(reference,frame,style)??{time:frame.time,state:'unaligned'};
    seen.push({time:row.time,state:row.state});
    return machine.accept(row);
  }
  return {accept,observed:()=>[...seen].reverse()};
}

export function findEditEvidence(frames,region,{style='ink',maxGap=10}={}) {
  if(frames.length<5)return {rows:[],pair:null};
  const reference=usableEditReference(frames.at(-1),region);
  if(!reference)return {rows:[],pair:null};
  const rows=frames.map(frame=>mapEditFrame(reference,frame,style)??{time:frame.time,state:'unaligned'});
  const machine=newEditTracker(reference,style,maxGap);
  let pair=null;
  for(let i=rows.length-1;i>=0&&!pair;i--)pair=machine.accept(rows[i]);
  return {rows:rows.map(({time,state})=>({time,state})),pair};
}
