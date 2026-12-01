import {tracePixels} from '../src/trace.mjs';
import {evidenceFeatures,evidenceReference} from '../src/evidence-features.mjs';
export const evidenceClasses=['earlier','complete','partial','unsafe'];

function random(seed){
  let s=seed>>>0;
  return ()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296};
}
const glyphs=[
  [[0,0,1,.88],[1,0,0,.88]], [[0,0,.5,.9],[.5,.9,1,0]], [[0,.07,1,.07],[0,.07,0,.88],[0,.88,1,.88],[1,.07,1,.88]],
  [[.5,0,.5,.92]], [[0,.45,1,.45]], [[0,.3,1,.3],[0,.63,1,.63]],
  [[0,0,.95,0],[.95,0,.95,.45],[.95,.45,0,.45],[0,.45,0,.92],[0,.92,.95,.92]],
];

export function evidenceExample(seed, kind, family='train'){
  const rand=random(seed*37+11), width=116,height=76,box=[.17,.29,.85,.72];
  const dark=rand()<.5, bg=dark?36+rand()*44:174+rand()*69, ink=dark?155+rand()*90:19+rand()*88;
  const tilt=(rand()-.5)*.15, amp=4+rand()*9, spacing=11+rand()*2, start=22+rand()*5, baseline=30+rand()*5;
  const n=4+Math.floor(rand()*3), lines=[];
  for(let j=0;j<n;j++) {
    const template=glyphs[Math.floor(rand()*glyphs.length)];
    for(const [a,b,c,d] of template){
      const x=start+j*spacing;
      lines.push([x+a*7,baseline+b*15+(x-48)*tilt,x+c*7,baseline+d*15+(x-48)*tilt,1.12+rand()*1.1,j]);
    }
  }
  const hidden=1+Math.floor(rand()*Math.max(1,n-2)), priorCount=rand()<.35?1:0;
  const shadeShift=(rand()-.5)*17, dx=kind==='unsafe'?5+Math.floor(rand()*11):Math.floor(rand()*5)-2;
  const dy=Math.floor(rand()*5)-2, partial=(kind==='partial'), corrupt=kind==='unsafe', partialRule=rand();
  const shape=family==='test'? Math.floor(rand()*3):Math.floor(rand()*2);
  const w=16+rand()*52,h=11+rand()*26,x0=19+rand()*58,y0=20+rand()*30;
  const cover=rand()<.5? bg+(dark?81:-78):bg+(dark?100:-124);
  function distanceSq(x,y,line) {
    const [a,b,c,d]=line,xx=c-a,yy=d-b;
    const t=Math.max(0,Math.min(1,((x-a)*xx+(y-b)*yy)/(xx*xx+yy*yy)));
    return (x-a-t*xx)**2+(y-b-t*yy)**2;
  }
  function draw(isRef) {
    const rgba=new Uint8Array(width*height*4);
    const applied = isRef||kind==='complete'||corrupt?lines:
      kind==='earlier'?lines.filter(group=>group[5]<priorCount):
        lines.filter(group=>partialRule<.6?group[5]!==hidden:group[5]<hidden);
    const jitterX=isRef? 0: (corrupt&&shape===2?dx:Math.sign(dx)*Math.min(1,Math.abs(dx)));
    const jitterY=isRef?0:Math.sign(dy)*.5;
    for(let y=0;y<height;y++) for(let x=0;x<width;x++){
      let lum=bg+amp*Math.sin(y*.085+x*.015)+(!isRef?shadeShift:0)+(rand()-.5)*(family==='test'?13:8);
      if(y%9===2)lum+=dark?3:-5;
      for(const line of applied){
        const diff=distanceSq(x-jitterX,y-jitterY,line);
        if(diff<line[4]**2){lum=ink+(rand()-.5)*13;break;}
      }
      if(!isRef && corrupt && (shape===0?
        ((x-x0)/w)**2+((y-y0)/h)**2<.62 :
        shape===1? x>x0&&x<x0+w&&y>y0+x*.08&&y<y0+h+x*.08 :
        x>x0&&x<x0+w&&y>y0&&y<y0+h)){
        lum=cover+(rand()-.5)*22;
      }
      const i=(y*width+x)*4;
      const c=Math.round(Math.max(0,Math.min(255,lum)));
      rgba[i]=c;rgba[i+1]=c;rgba[i+2]=c;rgba[i+3]=255;
    }
    return tracePixels(rgba,width,height,0);
  }
  const ref=evidenceReference(draw(true),box);
  if(!ref) throw new Error('Generated strokes not visible for '+seed);
  return {features:evidenceFeatures(ref,draw(false)),label:evidenceClasses.indexOf(kind)};
}
