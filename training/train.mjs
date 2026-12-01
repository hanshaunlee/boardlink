import {writeFile} from 'node:fs/promises';
import {evidenceClasses,evidenceExample} from './scenes.mjs';
import {evidenceFeatureNames} from '../src/evidence-features.mjs';

let seed = 608827;
const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296};
function make(begin,end,family){
  const rows=[];
  for(let s=begin;s<end;s++)for(const kind of evidenceClasses)rows.push(evidenceExample(s,kind,family));
  return rows;
}
const train=make(100,520,'train'), validation=make(730,800,'train'), test=make(1020,1120,'test');
const input=evidenceFeatureNames.length, width=24, output=evidenceClasses.length;
const a=0,b=input*width,c=b+width,d=c+width*output;
const weights=new Float64Array(d+output);
for(let i=a;i<b;i++)weights[i]=(random()*2-1)*Math.sqrt(6/(input+width));
for(let i=c;i<d;i++)weights[i]=(random()*2-1)*Math.sqrt(6/(width+output));
const velocity=new Float64Array(weights.length), variance=new Float64Array(weights.length);
const mean=Array.from({length:input},(_,j)=>train.reduce((s,r)=>s+r.features[j],0)/train.length);
const std=mean.map((m,j)=>Math.sqrt(train.reduce((s,r)=>s+(r.features[j]-m)**2,0)/train.length)+.025);
const normalized=f=>f.map((x,j)=>(x-mean[j])/std[j]);
const step=(f,w)=>{
  const hidden=Array.from({length:width},(_,k)=>Math.tanh(f.reduce((sum,v,j)=>sum+v*w[a+k*input+j],w[b+k])));
  const out=Array.from({length:output},(_,k)=>hidden.reduce((sum,v,j)=>sum+v*w[c+k*width+j],w[d+k]));
  const max=Math.max(...out), ex=out.map(x=>Math.exp(x-max)), total=ex.reduce((x,y)=>x+y,0);
  return {hidden,probs:ex.map(x=>x/total)};
};
function evaluate(data,w){
  const matrix=Array.from({length:output},()=>Array(output).fill(0));
  let loss=0;
  for(const {label,features} of data){
    const {probs}=step(normalized(features),w);
    matrix[label][probs.indexOf(Math.max(...probs))]++;
    loss-=Math.log(Math.max(probs[label],1e-15));
  }
  return {n:data.length,loss:loss/data.length,accuracy:matrix.reduce((n,row,i)=>n+row[i],0)/data.length,confusion:matrix};
}
let iterations=0, best=Infinity, snapshot=null, bestEpoch=0;
const index=Array.from(train.keys());
for(let epoch=1;epoch<=44;epoch++){
  for(let i=index.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[index[i],index[j]]=[index[j],index[i]];}
  for(let start=0;start<index.length;start+=32){
    const gradient=new Float64Array(weights.length), end=Math.min(index.length,start+32);
    for(let k=start;k<end;k++){
      const {label,features}=train[index[k]], f=normalized(features),{hidden,probs}=step(f,weights);
      const deltas=probs.map((v,j)=>v-Number(j===label));
      for(let i=0;i<output;i++){
        for(let j=0;j<width;j++)gradient[c+i*width+j]+=deltas[i]*hidden[j];
        gradient[d+i]+=deltas[i];
      }
      for(let i=0;i<width;i++){
        const value=deltas.reduce((s,v,j)=>s+v*weights[c+j*width+i],0)*(1-hidden[i]**2);
        for(let j=0;j<input;j++)gradient[a+i*input+j]+=value*f[j];
        gradient[b+i]+=value;
      }
    }
    iterations++;
    for(let j=0;j<weights.length;j++){
      const g=gradient[j]/(end-start)+.00065*weights[j];
      velocity[j]=.9*velocity[j]+.1*g;
      variance[j]=.999*variance[j]+.001*g*g;
      weights[j]-=.004*(velocity[j]/(1-.9**iterations))/(Math.sqrt(variance[j]/(1-.999**iterations))+1e-8);
    }
  }
  const stats=evaluate(validation,weights);
  if(stats.loss<best){best=stats.loss;bestEpoch=epoch;snapshot=new Float64Array(weights)}
}
const model={features:evidenceFeatureNames,classes:evidenceClasses,input,width,output,mean,std,
  weights:[...snapshot].map(x=>Number(x.toFixed(8)))};
const baseline=rows=>{
  const matrix=Array.from({length:output},()=>Array(output).fill(0));
  for(const row of rows){
    const [support,,,,,,visibility]=row.features;
    const index=visibility<.76?3:support>=.78?1:support<=.34?0:2;
    matrix[row.label][index]++;
  }
  return {n:rows.length,accuracy:matrix.reduce((n,row,i)=>n+row[i],0)/rows.length,confusion:matrix};
};
const summary={parameters:weights.length,classes:evidenceClasses,ranges:{train:[100,519],validation:[730,799],test:[1020,1119]},
  bestEpoch,train:evaluate(train,snapshot),validation:evaluate(validation,snapshot),test:evaluate(test,snapshot),
  ruleBaseline:baseline(test)};
await writeFile(new URL('../src/evidence-weights.mjs',import.meta.url),'// Deterministic output of node training/train.mjs.\nexport const evidenceWeights = '+JSON.stringify(model)+';\n');
await writeFile(new URL('./metrics.json',import.meta.url),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
