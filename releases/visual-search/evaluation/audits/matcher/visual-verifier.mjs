import {prepareVideoFrame} from './visual-search.mjs';
// Verify a proposed crop by fitting a continuous image registration. Bilinear
// interpolation on the summed-area table gives fractional rectangle integrals.
function integralAt(p,stride,x,y,maxX,maxY) {
  const x0=Math.min(maxX-1,Math.floor(x)), y0=Math.min(maxY-1,Math.floor(y));
  const fx=x-x0,fy=y-y0,k=y0*stride+x0;
  return (1-fy)*(p[k]+fx*(p[k+1]-p[k])) + fy*(p[k+stride]+fx*(p[k+stride+1]-p[k+stride]));
}
function pictureGrid(frame,box,nx,ny) {
  const [l,t,r,b]=box;
  const dx=(r-l)/nx,dy=(b-t)/ny, colors=frame.planes;
  const result=new Float32Array(nx*ny*3);
  const a=new Float64Array((nx+1)*3), z=new Float64Array(a.length);
  function row(values,y) {
    for(let x=0;x<=nx;x++) for(let c=0;c<3;c++) values[x*3+c]=integralAt(colors[c],frame.stride,
      Math.max(0,Math.min(frame.width,l+dx*x)), Math.max(0,Math.min(frame.height,y)),frame.width,frame.height);
  }
  row(a,t);
  for(let y=0;y<ny;y++) {
    row(z,t+dy*(y+1));
    for(let x=0;x<nx*3;x++) result[y*nx*3+x]=(z[x+3]-z[x]-a[x+3]+a[x])/(dx*dy);
    a.set(z);
  }
  return result;
}
export function prepareVerifier(image) {
  const frame=prepareVideoFrame(image);
  const aspect=frame.width/frame.height;
  function target(n) {
    const nx=Math.max(3,Math.round(n*Math.min(1,aspect))),ny=Math.max(3,Math.round(n*Math.min(1,1/aspect)));
    const values=pictureGrid(frame,[0,0,frame.width,frame.height],nx,ny);
    const mean=[0,0,0];
    for(let i=0;i<values.length;i++) mean[i%3]+=values[i]/(nx*ny);
    const weights=new Float32Array(nx*ny);
    let weight=0,contrast=0;
    for(let i=0;i<weights.length;i++) {
      const k=i*3;
      const diff=(Math.abs(values[k]-mean[0])+2*Math.abs(values[k+1]-mean[1])+Math.abs(values[k+2]-mean[2]))/4;
      weights[i]=1+Math.min(4,diff/18);
      weight+=weights[i]; contrast+=weights[i]*diff;
    }
    return {nx,ny,values,weights,weight,contrast:contrast/weight};
  }
  return {fit:target(22),verify:target(56)};
}
function registrationLoss(frame,box,target) {
  const data=pictureGrid(frame,box,target.nx,target.ny);
  let total=0;
  for(let i=0;i<target.weights.length;i++) {
    const p=i*3, ref=target.values;
    const delta=(Math.abs(ref[p]-data[p])+2*Math.abs(ref[p+1]-data[p+1])+Math.abs(ref[p+2]-data[p+2]))/4;
    total+=target.weights[i]*delta;
  }
  return total/target.weight;
}
export function verifyVisualMatch(reference,frame,proposal) {
  if(!proposal || proposal.score<.55) return null;
  const b=proposal.box;
  let geom=[b[0]*frame.width,b[1]*frame.height,(b[2]-b[0])*frame.width,(b[3]-b[1])*frame.height];
  const box=([x,y,w,h])=>[x,y,x+w,y+h];
  function fit(target,steps) {
    let best=registrationLoss(frame,box(geom),target);
    for(const fraction of steps) {
      for(let axis=0;axis<3;axis++) {
        const start=geom;
        for(const sign of [-1,1]) {
          const next=[...start],s=sign*fraction;
          if(axis===0) next[0]+=start[2]*s;
          else if(axis===1) next[1]+=start[3]*s;
          else {
            next[0]-=start[2]*s/2;next[1]-=start[3]*s/2;
            next[2]*=1+s;next[3]*=1+s;
          }
          if(next[2]>frame.width+.001 || next[3]>frame.height+.001) continue;
          next[0]=Math.max(0,Math.min(frame.width-next[2],next[0]));
          next[1]=Math.max(0,Math.min(frame.height-next[3],next[1]));
          const loss=registrationLoss(frame,box(next),target);
          if(loss<best) {best=loss;geom=next;}
        }
      }
    }
    return best;
  }
  fit(reference.fit,[.035,.0175,.008,.004]);
  const loss=fit(reference.verify,[.008,.004,.002]);
  const scale=Math.max(16,Math.min(85,reference.verify.contrast+8));
  const score=Math.max(0,1-loss/scale);
  return {score,box:box(geom).map((v,i)=>v/(i%2?frame.height:frame.width))};
}
