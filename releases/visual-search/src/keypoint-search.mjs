// Compact local descriptors for matching changes in brightness/contrast.
// Coordinates stay in the original image space across the scale pyramid.
const radii=[4,6,9,13,19];
const pairs=[];
let seed=0x918e0021;
function offset() {
  seed^=seed<<13; seed^=seed>>>17; seed^=seed<<5;
  return ((seed>>>0)%2001)/1000-1;
}
while(pairs.length<128) {
  const a=offset(),b=offset(),c=offset(),d=offset();
  if(Math.hypot(a-c,b-d)>.34 && Math.hypot(a,b)<1 && Math.hypot(c,d)<1) pairs.push([a,b,c,d]);
}

function imageLuma({data,width,height}) {
  const pixels=new Float32Array(width*height);
  for(let i=0;i<pixels.length;i++) pixels[i]=.299*data[i*4]+.587*data[i*4+1]+.114*data[i*4+2];
  return pixels;
}

function makeCorners(pixels,w,h,limit) {
  const candidates=[];
  const stride=w+1, size=(w+1)*(h+1);
  const xx=new Float64Array(size),xy=new Float64Array(size),yy=new Float64Array(size);
  for(let y=1;y<h-1;y++) {
    let a=0,b=0,c=0;
    for(let x=1;x<w-1;x++) {
      const i=y*w+x,p=(y+1)*stride+x+1;
      const u=(pixels[i+1]-pixels[i-1])*.5,v=(pixels[i+w]-pixels[i-w])*.5;
      a+=u*u;b+=u*v;c+=v*v;
      xx[p]=xx[p-stride]+a;xy[p]=xy[p-stride]+b;yy[p]=yy[p-stride]+c;
    }
  }
  const sum=(p,a,b,c,d)=>p[d]-p[c]-p[b]+p[a];
  for(let y=5;y<h-5;y+=2) for(let x=5;x<w-5;x+=2) {
    const a=(y-2)*stride+x-2,b=a+5,c=a+5*stride,d=c+5;
    const u=sum(xx,a,b,c,d),v=sum(yy,a,b,c,d),m=sum(xy,a,b,c,d);
    const trace=u+v;
    const score=(u*v-m*m)/Math.max(1,trace);
    if(score>125) candidates.push({x,y,score});
  }
  candidates.sort((a,b)=>b.score-a.score);
  const chosen=[];
  // Suppress clusters of adjacent corners, which would inflate consensus.
  const cells=new Set();
  const sizeCell=7;
  for(const candidate of candidates) {
    const x=Math.floor(candidate.x/sizeCell),y=Math.floor(candidate.y/sizeCell);
    const cell=y*Math.ceil(w/sizeCell)+x;
    if(cells.has(cell) || chosen.some(c=>(c.x-candidate.x)**2+(c.y-candidate.y)**2<25)) continue;
    cells.add(cell);chosen.push(candidate);
    if(chosen.length===limit) break;
  }
  return chosen;
}

function sample(pixels,w,x,y) {
  const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b,off=b*w+a;
  return (1-v)*((1-u)*pixels[off]+u*pixels[off+1])+v*((1-u)*pixels[off+w]+u*pixels[off+w+1]);
}

const orientationBanks=[0,-8,8,-16,16].map(angle=>{
  const r=angle*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
  return pairs.map(([a,b,d,e])=>[c*a-s*b,s*a+c*b,c*d-s*e,s*d+c*e]);
});
export function keypointImage(image,limit=66,{oriented=false}={}) {
  const {width:w,height:h}=image,pixels=imageLuma(image);
  const corners=makeCorners(pixels,w,h,limit);
  const variants=[];
  for(let j=0;j<corners.length;j++) {
    const {x,y}=corners[j];
    for(const radius of radii) {
      if(x<radius+1 || y<radius+1 || x>=w-radius-1 || y>=h-radius-1) continue;
      for(const bank of (oriented ? orientationBanks : orientationBanks.slice(0,1))) {
        const bits=new Uint32Array(4);
        let contrast=0;
        for(let i=0;i<pairs.length;i++) {
          const [a,b,c,d]=bank[i];
          const delta=sample(pixels,w,x+a*radius,y+b*radius)-sample(pixels,w,x+c*radius,y+d*radius);
          if(delta>0) bits[i>>>5]|=1<<(i&31);
          contrast+=Math.abs(delta);
        }
        if(contrast>=9*pairs.length) variants.push({x,y,radius,bits,corner:j});
      }
    }
  }
  return {w,h,corners,variants};
}

function popcount(bits) {
  bits-=(bits>>>1)&0x55555555;
  bits=(bits&0x33333333)+((bits>>>2)&0x33333333);
  return (((bits+(bits>>>4))&0x0f0f0f0f)*0x01010101)>>>24;
}
function hamming(a,b) {
  return popcount(a[0]^b[0])+popcount(a[1]^b[1])+popcount(a[2]^b[2])+popcount(a[3]^b[3]);
}
function correspond(query,source) {
  const groups=new Map();
  for(const q of query.variants) {
    let best=128,alternate=128,match=null;
    for(const s of source.variants) {
      const d=hamming(q.bits,s.bits);
      if(d<best) {
        if(match && match.corner!==s.corner) alternate=best;
        best=d;match=s;
      } else if(match && match.corner!==s.corner && d<alternate) alternate=d;
    }
    if(!match || best>27 || best>alternate*.82) continue;
    const key=q.corner+':'+match.corner;
    const prior=groups.get(key);
    if(!prior || best<prior.error) groups.set(key,{q,s:match,error:best});
  }
  return [...groups.values()].sort((a,b)=>a.error-b.error).slice(0,60);
}

function refine(votes,model) {
  const seenQ=new Set(),seenS=new Set(),inliers=[];
  for(const vote of votes) {
    const {q,s}=vote;
    if(seenQ.has(q.corner)||seenS.has(s.corner)) continue;
    if(Math.hypot(model.a*q.x-model.b*q.y+model.x-s.x,model.b*q.x+model.a*q.y+model.y-s.y)>3.2) continue;
    seenQ.add(q.corner);seenS.add(s.corner);inliers.push(vote);
  }
  return inliers;
}

function transformedBox(model,w,h) {
  const x=[model.x,model.x+model.a*w,model.x-model.b*h,model.x+model.a*w-model.b*h];
  const y=[model.y,model.y+model.b*w,model.y+model.a*h,model.y+model.b*w+model.a*h];
  return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)];
}
export function keypointMatch(query,source,{tilted=false}={}) {
  if(query.variants.length<8 || source.variants.length<8) return null;
  const votes=correspond(query,source);
  let best=null;
  for(let i=0;i<votes.length;i++) for(let j=i+1;j<votes.length;j++) {
    const p=votes[i],q=votes[j];
    const dx=q.q.x-p.q.x,dy=q.q.y-p.q.y;
    const norm=dx*dx+dy*dy;
    if(norm<180) continue;
    const sx=q.s.x-p.s.x,sy=q.s.y-p.s.y;
    const a=(sx*dx+sy*dy)/norm, cross=(sy*dx-sx*dy)/norm;
    const b=tilted?cross:0;
    const scale=Math.hypot(a,b), angle=Math.atan2(b,a);
    if(scale<.24 || scale>2 || Math.abs(angle)>Math.PI/10 || (!tilted && Math.abs(cross)>.10)) continue;
    const model={a,b,x:p.s.x-a*p.q.x+b*p.q.y,y:p.s.y-b*p.q.x-a*p.q.y};
    const [l,t,r,bot]=transformedBox(model,query.w,query.h);
    const border=tilted ? 9 : 4;
    if(l<-border || t<-border || r>source.w+border || bot>source.h+border) continue;
    const inliers=refine(votes,model);
    if(inliers.length<(tilted ? 8 : 6)) continue;
    const xs=inliers.map(v=>v.q.x),ys=inliers.map(v=>v.q.y);
    const coverage=(Math.max(...xs)-Math.min(...xs))*(Math.max(...ys)-Math.min(...ys))/(query.w*query.h);
    if(coverage<(tilted ? .10 : .07)) continue;
    const error=inliers.reduce((a,b)=>a+b.error,0)/inliers.length;
    const rank=inliers.length*(1-error/128);
    if(!best || rank>best.rank) best={...model,inliers:inliers.length,coverage,error,rank};
  }
  if(!best) return null;
  const clamp01=x=>Math.max(0,Math.min(1,x));
  const box=transformedBox(best,query.w,query.h).map((value,i)=>clamp01(value/(i%2 ? source.h : source.w)));
  return {box,inliers:best.inliers,coverage:best.coverage,error:best.error,rank:best.rank};
}
