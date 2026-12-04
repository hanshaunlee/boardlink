import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const here=dirname(fileURLToPath(import.meta.url));
const mod=resolve(process.argv[2]),step=Number(process.argv[3]);
const coarsePath=resolve(mod,'visual-search.mjs'),densePath=resolve(mod,'visual-verifier.mjs');
const {prepareVisualQuery,prepareVideoFrame,matchVisualQuery}=await import(pathToFileURL(coarsePath));
const {prepareVerifier,verifyVisualMatch}=await import(pathToFileURL(densePath));
const digest=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const protocol=JSON.parse(readFileSync(resolve(here,'protocol.json')));
const meta=JSON.parse(readFileSync(resolve(here,'cache/meta.json')));
const cases=protocol.cases.map(c=>{
 const [width,height]=meta[c.id], data=readFileSync(resolve(here,'cache',c.id+'.rgba'));
 return {...c,query:prepareVisualQuery({width,height,data}),ref:prepareVerifier({width,height,data}),groups:[],insertionSamples:0};
});
const width=256,height=144,bytes=width*height*4, buffer=Buffer.alloc(bytes);
const start=performance.now();
let fill=0,number=0,matchMs=0;
function consume(data,time) {
 const pre=performance.now();
 const frame=prepareVideoFrame({width,height,data});
 for(const c of cases){
  const coarse=matchVisualQuery(c.query,frame), dense=verifyVisualMatch(c.ref,frame,coarse);
  if(time>=c.range[0]&&time<c.range[1]) c.insertionSamples++;
  if(!coarse||Math.max(coarse.score,dense?.score??0)<.78) continue;
  const score=dense?.score==null?coarse.score:.45*coarse.score+.55*dense.score;
  const box=dense&&dense.score>=coarse.score-.1?dense.box:coarse.box;
  let g=c.groups.at(-1);
  if(!g||time-g.end>step+.000001) { g={start:time,end:time,peak:time,score,box};c.groups.push(g); }
  g.end=time;
  if(g.score<score) Object.assign(g,{score,box,peak:time});
 }
 matchMs+=performance.now()-pre;
}
const input=resolve(here,'cache/reel.mp4');
const decoder=spawn('ffmpeg',['-v','error','-threads','4','-i',input,'-vf',`fps=${1/step}:round=up,scale=256:144`,'-f','rawvideo','-pix_fmt','rgba','-'],{stdio:['ignore','pipe','inherit']});
const done=new Promise((res,rej)=>{ decoder.on('close',code=>code===0?res():rej(Error('Decoder exit '+code))); decoder.on('error',rej);});
for await (const chunk of decoder.stdout){
 for(let i=0;i<chunk.length;){
  const n=Math.min(bytes-fill,chunk.length-i);
  chunk.copy(buffer,fill,i,i+n);fill+=n;i+=n;
  if(fill===bytes){consume(buffer,number*step);fill=0;number++;}
 }
}
await done;
if(fill||number!==600/step) throw Error('Unexpected frame count: '+number);
const rows=cases.map(({query,ref,groups,...c})=>{
 groups.sort((a,b)=>b.score-a.score);
 const p=groups[0],hit=!!p&&c.range[0]<=p.peak&&p.peak<c.range[1],err=p?Math.abs(p.peak-c.time):null;
 let iou=null;
 if(p){
 const [x,y,w,h]=c.crop,[l,t,r,b]=p.box;
 const intersection=Math.max(0,Math.min(x+w,r)-Math.max(x,l))*Math.max(0,Math.min(y+h,b)-Math.max(y,t));
 iou=intersection/(w*h+(r-l)*(b-t)-intersection);
 }
 return {...c,hit,error:err,iou,wrongIntervals:groups.filter(g=>g.end<c.range[0]||g.start>=c.range[1]).length,groups};
});
console.log(JSON.stringify({manifest:digest(resolve(here,'protocol.json')),coarse:digest(coarsePath),dense:digest(densePath),step,samples:number,comparisons:number*cases.length,matcherSeconds:matchMs/1000,elapsedSeconds:(performance.now()-start)/1000,rows},null,2));
