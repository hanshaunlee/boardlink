import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {movablePanel} from '../../tests/moving-panel-fixture.mjs';
import {findMovingRevision} from '../../src/moving-revision.mjs';
import {createEditEvidenceProbe} from '../../src/edit-evidence.mjs';
// Synthetic stress cases, transformed and H.264 encoded together. Expect
// a visible state change in a one-second window on either side of its label.
// Everything else should abstain. This is a component ablation.
const width=158,height=94,count=18,bytes=width*height*4;
const kinds=['change','occluded change','static state','hand-like obstruction','lighting only','hard cut','short excursion','ambiguous duplicate','scaled change'];
const cases=[];
function scaleFrame(frame, factor) {
  const pixels=new Uint8Array(frame.data.length);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const sx=Math.max(0,Math.min(width-1,Math.round((x-width/2)/factor+width/2)));
    const sy=Math.max(0,Math.min(height-1,Math.round((y-height/2)/factor+height/2)));
    const at=(sy*width+sx)*4;
    pixels.set(frame.data.subarray(at,at+4),(y*width+x)*4);
  }
  return {...frame,data:pixels};
}
for(let row=0;row<13;row++) {
  const identity=60821+row*927, style=row%2?'machine':'meter';
  const fixture=movablePanel(identity,style);
  for(const kind of kinds) {
    const boundary=7+row%4, muted=kind==='occluded change';
    const positive=kind==='change'||muted||kind==='scaled change';
    const x=index=>30+index*2+(row%5)+Math.ceil(Math.sin(index*.4+row)*3);
    const y=index=>23+row%4+Math.floor(Math.cos(index*.55)*4);
    const pixels=Array.from({length:count},(_,index)=>{
      const state=positive&&index<boundary||kind==='short excursion'&&index>boundary-3&&index<boundary?'earlier':'later';
      const options={x:x(index),y:y(index),salt:index+row*16,nudge:5,
        scene:kind==='hard cut'&&index<boundary?5:0, foreign:kind==='hard cut'&&index<boundary,
        occluded:muted&&index===boundary || kind==='hand-like obstruction'&&index>=boundary-2&&index<boundary+1,
        illumination:kind==='lighting only'&&index<boundary?.69:.935+((row+index)%7)*.012,
        duplicate:kind==='ambiguous duplicate'&&index>=boundary-2&&index<boundary+3};
      const frame=fixture.frame(state,options);
      return kind==='scaled change'?scaleFrame(frame, .88+.12*index/(count-1)).data:frame.data;
    });
    const l=x(count-1),t=y(count-1);
    cases.push({identity,kind,positive,expected:boundary/2,
      box:[l/width,t/height,(l+fixture.patchWidth)/width,(t+fixture.patchHeight)/height],pixels});
  }
}
const directory=mkdtempSync(join(tmpdir(),'boardlink-motion-bench-'));
try {
  const raw=join(directory,'frames.rgba'),mp4=join(directory,'recording.mp4');
  writeFileSync(raw,Buffer.concat(cases.flatMap(e=>e.pixels)));
  execFileSync('ffmpeg',['-y','-v','error','-f','rawvideo','-pix_fmt','rgba','-s',width+'x'+height,'-r','2','-i',raw,'-an',
   '-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-g','18',mp4]);
  const pixels=execFileSync('ffmpeg',['-v','error','-i',mp4,'-f','rawvideo','-pix_fmt','rgba','pipe:'],{maxBuffer:180_000_000});
  const counts={};
  for(let i=0;i<cases.length;i++) {
    const {identity,kind,positive,expected,box}=cases[i],frames=Array.from({length:count},(_,step)=>({
      time:step/2,width,height,pixels:pixels.subarray((i*count+step)*bytes,(i*count+step+1)*bytes)
    }));
    const older=createEditEvidenceProbe(frames.at(-1),box,{style:'graphic'});
    let baseline;
    for(const frame of [...frames].reverse())if((baseline=older?.accept(frame)))break;
    const unknown=older?.observed().filter(row=>row.state==='blocked'||row.state==='unaligned').length??0;
    const hit=baseline||(unknown>=frames.length*.34?await findMovingRevision(frames,box,null):null);
    const correct=item=>!!item&&item.before<expected&&item.after>=expected&&item.after<=expected+1&&item.before>=expected-1;
    const result=counts[kind]??={n:0,baselineHits:0,baselineWrong:0,recovered:0,wrong:0,abstained:0};
    result.n++;
    if(baseline)result[positive&&correct(baseline)?'baselineHits':'baselineWrong']++;
    if(hit)result[positive&&correct(hit)?'recovered':'wrong']++;
    else result.abstained++;
    console.log(JSON.stringify({identity,kind,expected:positive?expected:null,baseline:baseline??null,selected:hit??null}));
  }
  console.error(JSON.stringify(counts,null,2));
} finally {rmSync(directory,{force:true,recursive:true});}
