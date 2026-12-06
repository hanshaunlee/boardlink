import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import vm from 'node:vm';
import {parseScreenText,findScreenText,screenScanPlan} from '../../src/screen-text.mjs';

const [folder,...wanted]=process.argv.slice(2);
if(!folder) throw new Error('Provide a folder with the original calc.webm, editor.webm and blender.webm.');
const labels=JSON.parse(await readFile(new URL('./labels.json',import.meta.url),'utf8'));
const html=await readFile(new URL('../../dist/index.html',import.meta.url),'utf8');
const embedded=name=>JSON.parse(html.match(new RegExp('^const '+name+' = (.*);$','m'))[1]);
const runtime=vm.createContext({WebAssembly,atob,TextDecoder,TextEncoder,performance,setTimeout,clearTimeout,
  fetch:async()=>{throw Error('Unexpected fetch');},location:{href:'blob:null/review'},
  addEventListener:(event,handler)=>{if(event==='message') runtime.receive=handler;},postMessage:()=>{},
  importScripts:()=>{throw Error('Unexpected import');},console:{warn(){},error(){},log(){}}});
runtime.self=runtime;
vm.runInContext(embedded('OCR_WORKER_SOURCE'),runtime);
let id=0;
function request(action,payload) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Worker timed out during '+action)),25000);
    runtime.postMessage=message=>{
      if(message.status!=='resolve'&&message.status!=='reject') return;
      clearTimeout(timer);
      if(message.status==='resolve') resolve(message.data);
      else reject(Error(message.data));
    };
    runtime.receive({data:{workerId:'review',jobId:String(++id),action,payload}});
  });
}
await request('load',{options:{lstmOnly:true}});
await request('loadLanguage',{langs:[{code:'eng',data:Buffer.from(embedded('OCR_ENGLISH'),'base64')}],
  options:{cacheMethod:'none',gzip:true}});
await request('initialize',{langs:['eng'],oem:1,config:{}});
await request('setParameters',{params:{tessedit_pageseg_mode:'11'}});

async function readSamples(file,dimensions,plan,box) {
  const timer=performance.now(),samples=[];
  const [l,t,r,b]=box??[0,0,1,1];
  const sourceWidth=dimensions.width*(r-l),sourceHeight=dimensions.height*(b-t);
  const maxSide=Math.max(sourceWidth,sourceHeight);
  const scale=box?Math.min(3,Math.max(1,860/maxSide)):Math.min(1,960/maxSide);
  const width=Math.max(2,Math.round(sourceWidth*scale)),height=Math.max(2,Math.round(sourceHeight*scale));
  for(const time of plan.times) {
    const png=execFileSync('ffmpeg',['-v','error','-threads','1','-ss',String(time),'-i',file,
      '-vf','crop=('+ (r-l) +')*iw:('+ (b-t) +')*ih:'+l+'*iw:'+t+'*ih,scale='+width+':'+height,
      '-frames:v','1','-threads','1','-f','image2pipe','-vcodec','png','-'],{maxBuffer:16000000});
    if(!png.length) continue;
    const data=await request('recognize',{image:png,options:{},output:{text:true,blocks:true}});
    samples.push({time,lines:parseScreenText(data,png.readUInt32BE(16),png.readUInt32BE(20),box)});
  }
  return {samples:samples.sort((a,b)=>a.time-b.time),seconds:(performance.now()-timer)/1000};
}
function score(task,{samples,seconds},plan,method) {
  const hits=findScreenText(samples,task.query,plan.step);
  const best=hits[0]?.peak;
  const [l,t,r,b]=best?.box??[0,0,0,0],x=(l+r)/2,y=(t+b)/2;
  const time=!!best&&task.valid.some(([low,high])=>best.time>=low&&best.time<=high);
  const location=!!best?.focusBoxes.length&&!!task.box&&x>=task.box[0]&&x<=task.box[2]&&y>=task.box[1]&&y<=task.box[3];
  return {method,query:task.query,success:task.valid.length>0?time&&location:!best,
    sampled:samples.length,seconds,results:hits.map(({start,end,peak})=>({start,end,time:peak.time,text:peak.text,box:peak.box,precise:!!peak.focusBoxes.length}))};
}
for(const group of labels) {
  if(wanted.length&&!wanted.includes(group.source)) continue;
  const path=join(folder,group.source+'.webm');
  const hash=createHash('sha256').update(await readFile(path)).digest('hex');
  if(hash!==group.sha256) throw Error('Unexpected original bytes for '+group.source);
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0',
    '-show_entries','format=duration:stream=width,height','-of','json',path],{encoding:'utf8'}));
  const size=info.streams[0],duration=Number(info.format.duration),plan=screenScanPlan(duration);
  const whole=await readSamples(path,size,plan);
  const results=group.tasks.map(task=>score(task,whole,plan,'whole'));
  for(const task of group.tasks) if(task.focus) {
    const focusPlan=screenScanPlan(duration,task.focus.at);
    const scan=await readSamples(path,size,focusPlan,task.focus.box);
    results.push(score(task,scan,focusPlan,'nearby with area'));
  }
  console.log(JSON.stringify({source:group.source,results}));
}
