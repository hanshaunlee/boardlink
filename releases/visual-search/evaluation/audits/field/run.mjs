import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve(process.argv[4]);
const config=JSON.parse(readFileSync(resolve(root,'queries.json')));
const meta=JSON.parse(readFileSync(resolve(root,process.env.PARTIAL?'cache/partial.json':'cache/meta.json')));
const modulePath=resolve(process.argv[2]);
const {prepareVisualQuery,prepareVideoFrame,matchVisualQuery,MATCH_FLOOR}=await import(pathToFileURL(modulePath));
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const read=id=>readFileSync(resolve(root,'cache',id+'.rgba'));
const verifierPath=resolve(process.argv[3]);
const {prepareVerifier,verifyVisualMatch}=await import(pathToFileURL(verifierPath));
const stage=process.env.COARSE?'coarse':'verified';
const began=performance.now();
let comparisons=0;
const frames={};
const rows=[];
for(const [id,kind,source,time,target,crop,range] of config.cases){
  if(!meta[id]||!meta[target]) { rows.push({id,kind,unavailable:true}); continue; }
  if(!frames[target]){
    const [width,height]=meta[target],size=width*height*4,raw=read(target);
    frames[target]=[];
    for(let i=0;i+size<=raw.length;i+=size) frames[target].push(prepareVideoFrame({width,height,data:raw.subarray(i,i+size)}));
  }
  const [width,height]=meta[id];
  const query=prepareVisualQuery({width,height,data:read(id)});
  const reference=prepareVerifier({width,height,data:read(id)});
  const intervals=[];
  for(const [t,frame] of frames[target].entries()){
    if(range&&(t<range[0]||t>range[1])) continue;
    const coarse=matchVisualQuery(query,frame);
    const p=stage==='coarse'?coarse:verifyVisualMatch(reference,frame,coarse);
    comparisons++;
    if(!p||p.score<MATCH_FLOOR) continue;
    let group=intervals.at(-1);
    if(!group||group.end<t-1){
      group={start:t,end:t,peak:t,...p};
      intervals.push(group);
    }
    group.end=t;
    if(group.score<p.score) Object.assign(group,{peak:t,...p});
  }
  intervals.sort((a,b)=>b.score-a.score);
  const first=intervals[0];
  const error=first?Math.abs(first.peak-time):null;
  let iou=null;
  if(kind==='positive'&&first){
    const [x,y,w,h]=crop,[l,t,r,b]=first.box;
    const intersection=Math.max(0,Math.min(x+w,r)-Math.max(l,x))*Math.max(0,Math.min(y+h,b)-Math.max(t,y));
    iou=intersection/(w*h+(r-l)*(b-t)-intersection);
  }
  rows.push({id,kind,time,error,iou,topWithin2s:kind==='positive'&&first?error<=2:false,intervalCount:intervals.length,intervals:intervals.slice(0,5)});
}
console.log(JSON.stringify({elapsedSeconds:(performance.now()-began)/1000,comparisons,stage,matcher:hash(modulePath),verifier:hash(verifierPath),manifest:hash(resolve(root,'queries.json')),floor:MATCH_FLOOR,rows},null,2));
