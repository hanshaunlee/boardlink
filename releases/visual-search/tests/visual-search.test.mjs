import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareVisualQuery,prepareVideoFrame,matchVisualQuery,MATCH_FLOOR} from '../src/visual-search.mjs';
import {prepareVerifier,verifyVisualMatch} from '../src/visual-verifier.mjs';

function image(width,height,paint) {
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) data.set([...paint(x,y),255],(y*width+x)*4);
  return {width,height,data};
}
const scene=(x,y)=>[60+55*Math.sin(x/7+y/11),100+75*Math.cos(x/14-y/6),80+70*Math.sin(x/12+y/7)];
test('recovers a resized, translated crop from source pixels',()=>{
  const source=image(160,100,scene);
  const query=image(120,80,(x,y)=>scene(36+x*.6,20+y*.6));
  const frame=prepareVideoFrame(source);
  const coarse=matchVisualQuery(prepareVisualQuery(query),frame);
  const fit=verifyVisualMatch(prepareVerifier(query),frame,coarse);
  assert.ok(fit && Math.max(coarse.score,fit.score)>=MATCH_FLOOR);
  const box=fit.box;
  assert.ok(Math.abs(box[0]-.225)<.035 && Math.abs(box[1]-.2)<.035);
  assert.ok(Math.abs(box[2]-.675)<.035 && Math.abs(box[3]-.68)<.035);
});
test('flat queries abstain before searching',()=>{
  const query=prepareVisualQuery(image(44,28,()=>[80,80,80]));
  assert.equal(query.usable,false);
  assert.equal(matchVisualQuery(query,prepareVideoFrame(image(80,44,scene))),null);
});
