import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

// Run from the tagged source tree with the original, separately obtained videos.
const [directory,only]=process.argv.slice(2);
if(!directory) throw new Error('Provide the directory containing calc.webm, editor.webm, blender.webm, experiment.webm, and switch.webm.');
const records=JSON.parse(await readFile(new URL('./real-recording-tasks.json',import.meta.url),'utf8'));
if(only&&!['experiment','switch'].includes(only)&&!records.some(record=>record.source===only)) throw new Error('Unrecognized recording: '+only);
const browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME||
  (process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'/usr/bin/google-chrome')});

function timeText(value) {
  return value.split(':').reduce((seconds,segment)=>seconds*60+Number(segment),0);
}
function pointIn(box,[x,y]) {
  return box&&x>=box[0]&&x<=box[2]&&y>=box[1]&&y<=box[3];
}
async function chooseRegion(page,focus) {
  const player=page.locator('#player');
  await player.evaluate((video,time)=>{video.pause();video.currentTime=time;},focus.at);
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  await page.locator('#region').click();
  const [l,t,r,b]=focus.box;
  for(const [id,value] of Object.entries({left:l,top:t,right:1-r,bottom:1-b})) {
    await page.locator('#'+id).fill(String(Math.round(value*100)));
  }
  await page.getByRole('button',{name:'Set area',exact:true}).click();
}
async function reviewQuery(page,task,scope) {
  const query=page.locator('#screenQuery'),start=Date.now();
  const submit=page.locator(scope==='whole'?'#screenIndex':'#screenNearby');
  await query.fill(task.query);
  await submit.click();
  let first=null;
  const progress=page.locator('#screenHits button').first();
  for(let i=0;i<3000;i++) {
    if(first===null&&await progress.count()) first=Date.now()-start;
    if(await submit.isEnabled()) break;
    await page.waitForTimeout(250);
  }
  assert.ok(await submit.isEnabled(),'Scan timed out for '+task.query);
  const texts=await page.locator('#screenHits button').allTextContents();
  const summary=await page.locator('#screenStatus').textContent();
  const reused=Number(await page.locator('#screenStatus').getAttribute('data-reused')??0);
  const workers=Number(await page.locator('#screenStatus').getAttribute('data-workers')??1);
  if(!texts.length) {
    return {query:task.query,scope,verdict:task.valid.length?'miss':'correct abstention',timeToSuggestionMs:first,
      elapsedMs:Date.now()-start,reused,workers,summary};
  }
  const time=timeText(await progress.locator('time').textContent());
  await progress.click();
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  const evidence=await page.locator('#player').evaluate(video=>{
    const layer=document.querySelector('#focusMarks');
    const stage=video.getBoundingClientRect(),scale=Math.min(stage.width/video.videoWidth,stage.height/video.videoHeight);
    const width=video.videoWidth*scale,height=video.videoHeight*scale,left=(stage.width-width)/2,top=(stage.height-height)/2;
    const boxes=layer.hidden?[]:[...layer.children].map(span=>{
      const x=parseFloat(span.style.left)-left,w=parseFloat(span.style.width);
      return [(x+w/2)/width,(parseFloat(span.style.top)-top)/height];
    });
    return {time:video.currentTime,markCount:boxes.length,marks:boxes,wideOverlay:!document.querySelector('#outline').hidden,
      caption:document.querySelector('#matchContext').textContent};
  });
  const atRightTime=task.valid.some(([a,b])=>evidence.time>=a&&evidence.time<=b);
  const atRightPlace=evidence.marks.length>0&&evidence.marks.every(mark=>pointIn(task.box,mark));
  const useful=atRightTime&&atRightPlace&&!evidence.wideOverlay;
  return {query:task.query,scope,verdict:useful?'source evidence':task.valid.length?'wrong or unreadable evidence':'false match',
    timeToSuggestionMs:first,elapsedMs:Date.now()-start,reused,workers,time,summary,evidence};
}
const cameraTasks={
  experiment:{
    hash:'76f9d5bee5273b052a803bf1ca7d603fa508a85803ec44d2fc70ad09e2c27e38',
    // The hand leaves the phone after 5 s. The green control is visible by 5.5 s.
    tasks:[
      {label:'new stopwatch button',at:7,box:[.607,.887,.691,.998],before:[4.5,5],after:[5.5,6]},
      {label:'hand passing over the circuit',at:5,box:[.28,.52,.57,.92]}
    ]
  },
  switch:{
    hash:'e4076a34a37eb685ddf31c434ef1ed464b519e373b3299a9efc76bbd84fae144',
    // Camera pans away after an unlit view at 26 s. It returns to the
    // lit bar by 29.5 s. The instant of the change is outside the view.
    tasks:[
      {label:'LED bar off and then lit across a camera pan',at:30.5,box:[.38,.46,.72,.73],
        before:[23,26],after:[29.5,30.5],manual:[23,30.5]}
    ]
  }
};
async function reviewCameraClip(context,entry,recording) {
  const page=await context.newPage(), external=[], errors=[];
  page.on('pageerror',event=>errors.push(event.message));
  page.on('request',event=>{if(/^https?:/.test(event.url())) external.push(event.url());});
  const path=join(directory,recording+'.webm');
  const {hash,tasks}=cameraTasks[recording];
  assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),hash);
  const results=[];
  for(const task of tasks) {
    await page.goto(entry);
    await page.locator('#videoFile').setInputFiles(path);
    await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
    await chooseRegion(page,task);
    const action=page.locator('#findRevision');
    const start=Date.now();
    await action.click();
    await page.waitForFunction(()=>!document.querySelector('#findRevision').disabled,{},{timeout:90000});
    const result=page.locator('#revisionResult');
    let verdict,before,after;
    if(await result.isVisible()) {
      before=timeText((await page.locator('#revisionBefore span').textContent()).replace('Before ',''));
      after=timeText((await page.locator('#revisionAfter span').textContent()).replace('After ',''));
      const inRange=(point,[a,b])=>point>=a&&point<=b;
      verdict=task.before?(inRange(before,task.before)&&inRange(after,task.after)?'source evidence':'wrong bracket'):'false trigger';
    } else verdict=task.before?'abstained':'correct abstention';
    const resultRow={task:task.label,verdict,before,after,elapsedMs:Date.now()-start,
      status:await page.locator('#revisionStatus').textContent()};
    if(task.manual&&verdict==='abstained') {
      for(const [index,time] of task.manual.entries()) {
        const expected=time.toFixed(1).padStart(4,'0');
        const card=page.locator('#recoveryFrames button').filter({hasText:'0:'+expected});
        await card.click();
        await page.locator(index===0?'#recoveryBefore':'#recoveryAfter').click();
      }
      await page.locator('#recoveryCompare').click();
      await page.locator('#afterFrame').waitFor({state:'visible'});
      resultRow.manualPair=task.manual;
    }
    results.push(resultRow);
  }
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({recording,results}));
  await page.close();
}

try {
  const context=await browser.newContext({offline:true,viewport:{width:1360,height:900}});
  const guide=new URL('../dist/index.html',import.meta.url).href;
  for(const recording of Object.keys(cameraTasks)) if(!only||only===recording) await reviewCameraClip(context,guide,recording);
  for(const entry of records.filter(record=>!only||record.source===only)) {
    const path=join(directory,entry.source+'.webm');
    const actual=createHash('sha256').update(await readFile(path)).digest('hex');
    assert.equal(actual,entry.sha256,entry.source+' source bytes differ');
    const page=await context.newPage();
    const errors=[],external=[];
    page.on('pageerror',event=>errors.push(event.message));
    page.on('request',event=>{if(/^https?:/.test(event.url()))external.push(event.url());});
    await page.goto(guide);
    await page.locator('#videoFile').setInputFiles(path);
    await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
    const results=[];
    for(const task of entry.tasks) results.push(await reviewQuery(page,task,'whole'));
    for(const task of entry.tasks) if(task.focus) {
      await chooseRegion(page,task.focus);
      results.push(await reviewQuery(page,task,'nearby'));
    }
    assert.deepEqual(external,[]);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({recording:entry.source,results}));
    await page.close();
  }
} finally {await browser.close();}
