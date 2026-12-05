import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {prepareVisualQuery,prepareVideoFrame,matchVisualQuery,MATCH_FLOOR} from '../../src/visual-search.mjs';
import {prepareVerifier,verifyVisualMatch} from '../../src/visual-verifier.mjs';

const [directory,resultFile]=process.argv.slice(2);
const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
const {width,height}=manifest, bytes=width*height*4;
const rows=[], start=performance.now();
for(const set of manifest.sets) {
  const file=readFileSync(join(directory,set.category+'.rgba'));
  const prepared=Array.from({length:set.frames},(_,i)=>prepareVideoFrame({
    width,height,data:file.subarray(i*bytes,(i+1)*bytes)
  }));
  for(const item of set.queries) {
    const data=readFileSync(join(directory,item.id+'.rgba'));
    const image={data,width:item.width,height:item.height};
    const query=prepareVisualQuery(image),ref=prepareVerifier(image);
    let best=null;
    for(let i=0;i<prepared.length;i++) {
      const imageFrame=prepared[i];
      const coarse=matchVisualQuery(query,imageFrame);
      if(!coarse) continue;
      const verified=verifyVisualMatch(ref,imageFrame,coarse);
      if(Math.max(coarse.score,verified?.score??0)<MATCH_FLOOR) continue;
      const score=verified ? .45*coarse.score+.55*verified.score : coarse.score;
      if(!best || score>best.score) best={frame:i,score};
    }
    const expected=item.shot===null ? null : set.shots[item.shot];
    const shotHit=!!(expected && best && best.frame>=expected.start && best.frame<=expected.end);
    rows.push({source:set.category,id:item.id,mode:item.mode,absent:!expected,found:!!best,
      shotHit,delta:best&&expected?Math.abs(best.frame-item.frame)/8:null,best});
  }
  console.log(set.category, rows.length, 'queries ·',Math.round((performance.now()-start)/1000),'s');
  writeFileSync(resultFile,JSON.stringify({split:manifest.split,seconds:(performance.now()-start)/1000,rows},null,2));
}
