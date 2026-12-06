import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

// Run from the tagged source tree with the original, separately obtained videos.
const directory=process.argv[2];
if(!directory) throw new Error('Provide the directory containing calc.webm, editor.webm, and blender.webm.');
const records=JSON.parse(await readFile(new URL('./real-recording-tasks.json',import.meta.url),'utf8'));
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
  for(let i=0;i<2160;i++) {
    if(first===null&&await progress.count()) first=Date.now()-start;
    if(await submit.isEnabled()) break;
    await page.waitForTimeout(250);
  }
  assert.ok(await submit.isEnabled(),'Scan timed out for '+task.query);
  const texts=await page.locator('#screenHits button').allTextContents();
  const summary=await page.locator('#screenStatus').textContent();
  if(!texts.length) {
    return {query:task.query,scope,verdict:task.valid.length?'miss':'correct abstention',timeToSuggestionMs:first,
      elapsedMs:Date.now()-start,summary};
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
    timeToSuggestionMs:first,elapsedMs:Date.now()-start,time,summary,evidence};
}
try {
  const context=await browser.newContext({offline:true,viewport:{width:1360,height:900}});
  const guide=new URL('../dist/index.html',import.meta.url).href;
  for(const entry of records) {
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
