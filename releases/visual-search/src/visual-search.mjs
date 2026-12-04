// Query-by-example for upright screenshot crops. Summed-area tables make
// the cost of a rectangular color comparison independent of the crop size.
export const MATCH_FLOOR = .78;

export function prepareVideoFrame({data,width,height}) {
  const stride=width+1, size=stride*(height+1);
  const planes=Array.from({length:3},()=>new Int32Array(size));
  for (let y=0;y<height;y++) {
    let r=0,g=0,b=0;
    for (let x=0;x<width;x++) {
      const p=(y*width+x)*4, at=(y+1)*stride+x+1;
      r+=data[p]; g+=data[p+1]; b+=data[p+2];
      planes[0][at]=planes[0][at-stride]+r;
      planes[1][at]=planes[1][at-stride]+g;
      planes[2][at]=planes[2][at-stride]+b;
    }
  }
  return {width,height,stride,planes};
}

function mean(plane,a,b,c,d,area) {
  return (plane[d]-plane[b]-plane[c]+plane[a])/area;
}

function probes(frame, nx, ny, budget) {
  const cells=[], average=[0,0,0];
  for (let j=0;j<ny;j++) for(let i=0;i<nx;i++) {
    const x0=i/nx,x1=(i+1)/nx,y0=j/ny,y1=(j+1)/ny;
    const l=Math.round(x0*frame.width),r=Math.round(x1*frame.width);
    const t=Math.round(y0*frame.height),b=Math.round(y1*frame.height);
    if(l===r || t===b) continue;
    const area=(r-l)*(b-t), stride=frame.stride;
    const rgb=frame.planes.map(p=>mean(p,t*stride+l,t*stride+r,b*stride+l,b*stride+r,area));
    rgb.forEach((v,k)=>average[k]+=v);
    cells.push({x0,x1,y0,y1,rgb,i,j});
  }
  for(let k=0;k<3;k++) average[k]/=cells.length;
  for (const cell of cells) {
    cell.contrast=Math.max(...cell.rgb.map((v,k)=>Math.abs(v-average[k])));
  }
  // Keep coverage in flat regions as well as distinctive strokes.
  const coverage=cells.filter((_,i)=>i%Math.max(1,Math.ceil(cells.length/(budget/3)))===0);
  const distinctive=[...cells].sort((a,b)=>b.contrast-a.contrast);
  const chosen=[...new Set([...coverage,...distinctive])].slice(0,budget);
  chosen.sort((a,b)=>b.contrast-a.contrast);
  return {cells:chosen, contrast:chosen.reduce((s,c)=>s+c.contrast,0)/chosen.length};
}

export function prepareVisualQuery(image) {
  const frame=prepareVideoFrame(image);
  const level=(n,budget)=>{
    const ratio=frame.width/frame.height;
    return probes(frame,Math.min(frame.width,Math.max(3,Math.round(n*Math.min(1,ratio)))),
      Math.min(frame.height,Math.max(3,Math.round(n*Math.min(1,1/ratio)))),budget);
  };
  const coarse=level(10,20), middle=level(22,64), fine=level(52,180);
  return {aspect:frame.width/frame.height,coarse,middle,fine,usable:fine.contrast>=8};
}

function kernel(level,w,h,stride) {
  const spec=[];
  for(const c of level.cells) {
    const l=Math.min(w-1,Math.round(c.x0*w)),r=Math.min(w,Math.max(l+1,Math.round(c.x1*w)));
    const t=Math.min(h-1,Math.round(c.y0*h)),b=Math.min(h,Math.max(t+1,Math.round(c.y1*h)));
    spec.push([t*stride+l,t*stride+r,b*stride+l,b*stride+r,1/((r-l)*(b-t)),...c.rgb]);
  }
  return spec;
}

function errorAt(frame,spec,x,y,cutoff=Infinity) {
  const offset=y*frame.stride+x, [r,g,b]=frame.planes;
  let loss=0, maxLoss=cutoff*spec.length;
  for (const s of spec) {
    const p=offset+s[0],q=offset+s[1],u=offset+s[2],v=offset+s[3];
    const dr=Math.abs((r[v]-r[q]-r[u]+r[p])*s[4]-s[5]);
    const dg=Math.abs((g[v]-g[q]-g[u]+g[p])*s[4]-s[6]);
    const db=Math.abs((b[v]-b[q]-b[u]+b[p])*s[4]-s[7]);
    loss+=(dr+2*dg+db)*.25;
    if(loss>maxLoss) return Infinity;
  }
  return loss/spec.length;
}

function improve(query,frame,start,level,steps) {
  let best={...start,loss:Infinity};
  for(const delta of steps) {
    const base=best;
    for(const dw of [-delta,0,delta]) {
      const w=base.w+dw,h=Math.round(w/query.aspect);
      if(w<5 || h<5 || w>frame.width || h>frame.height) continue;
      const spec=kernel(level,w,h,frame.stride);
      const targetX=base.x+(base.w-w)/2, targetY=base.y+(base.h-h)/2;
      const dy=Math.max(1,Math.round(delta/query.aspect/2)),dx=Math.max(1,Math.round(delta/2));
      for(const oy of [-dy,0,dy]) for(const ox of [-dx,0,dx]) {
        const x=Math.min(frame.width-w,Math.max(0,Math.round(targetX+ox)));
        const y=Math.min(frame.height-h,Math.max(0,Math.round(targetY+oy)));
        const loss=errorAt(frame,spec,x,y,best.loss);
        if(loss<best.loss) best={x,y,w,h,loss};
      }
    }
  }
  return best;
}

export function matchVisualQuery(query,frame) {
  if (!query.usable) return null;
  const maxW=Math.min(frame.width,Math.floor(frame.height*query.aspect+.5));
  const seeds=[];
  for (let w=maxW;w>=Math.max(9,maxW*.12);w=Math.floor(w*.81)) {
    const h=Math.min(frame.height,Math.round(w/query.aspect));
    if(h<5) break;
    const spec=kernel(query.coarse,w,h,frame.stride);
    const dx=Math.max(2,Math.round(w/14)),dy=Math.max(2,Math.round(h/14));
    const xmax=frame.width-w,ymax=frame.height-h;
    let best={loss:Infinity};
    for(let yi=0;yi<ymax+dy;yi+=dy) for(let xi=0;xi<xmax+dx;xi+=dx) {
      const x=Math.min(xi,xmax),y=Math.min(yi,ymax);
      const loss=errorAt(frame,spec,x,y,best.loss);
      if(loss<best.loss) best={x,y,w,h,loss};
    }
    seeds.push(best);
  }
  let best=null;
  for(const seed of seeds.sort((a,b)=>a.loss-b.loss).slice(0,4)) {
    const step=Math.max(2,Math.round(seed.w*.09));
    const mid=improve(query,frame,seed,query.middle,[step,Math.max(2,Math.round(step/2)),2,1]);
    const fine=improve(query,frame,mid,query.fine,[2,1]);
    if(!best || fine.loss<best.loss) best=fine;
  }
  if(!best) return null;
  const {x,y,w,h,loss}=best;
  // Similarity is a normalized image distance, not a calibrated probability.
  const score=Math.max(0,1-loss/Math.max(18,Math.min(85,query.fine.contrast*.95+9)));
  return {score,box:[x/frame.width,y/frame.height,(x+w)/frame.width,(y+h)/frame.height]};
}
