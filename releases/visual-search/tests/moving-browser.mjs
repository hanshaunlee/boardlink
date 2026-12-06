import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {movablePanel} from './moving-panel-fixture.mjs';

const dir=await mkdtemp(join(tmpdir(),'boardlink-moving-browser-'));
let browser;
try {
  const fixture=movablePanel(3311);
  const width=158,height=94,x=67,y=23;
  async function clip(name,changed) {
    const frames=Array.from({length:16},(_,i)=>fixture.frame(changed&&i<9?'earlier':'later',{
      x:22+i*3,y:20+i%4,salt:i,scene:0,nudge:5,illumination:.92+.015*(i%5)
    }).data);
    const path=join(dir,name+'.mp4');
    const rgba=join(dir,name+'.rgba');
    await writeFile(rgba,Buffer.concat(frames));
    execFileSync('ffmpeg',['-y','-v','error','-f','rawvideo','-pix_fmt','rgba','-s',width+'x'+height,
      '-r','2','-i',rgba,'-an','-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p',path]);
    return path;
  }
  const positive=await clip('Moving control with a change',true);
  const negative=await clip('Moving control without a change',false);
  browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME||
    (process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'/usr/bin/google-chrome')});
  const context=await browser.newContext({offline:true,viewport:{width:1360,height:900}});
  const page=await context.newPage();
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(/^https?:/.test(request.url()))requests.push(request.url());});
  const entry=new URL('../dist/index.html',import.meta.url).href;
  async function openMark(path) {
    await page.goto(entry);
    await page.locator('#videoFile').setInputFiles(path);
    await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
    await page.locator('#player').evaluate(video=>{video.currentTime=7.5;});
    await page.waitForFunction(()=>!document.querySelector('#player').seeking);
    await page.locator('#findRevision').click();
    const area=page.locator('#drawArea');
    await area.waitFor({state:'visible'});
    const [start,end]=await page.locator('#player').evaluate((video,mark)=>{
      const rect=video.getBoundingClientRect(),width=video.videoWidth,height=video.videoHeight;
      const scale=Math.min(rect.width/width,rect.height/height);
      const left=rect.left+(rect.width-width*scale)/2,top=rect.top+(rect.height-height*scale)/2;
      return [[left+mark.x*scale,top+mark.y*scale],[left+(mark.x+48)*scale,top+(mark.y+30)*scale]];
    },{x,y});
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end,{steps:5});
    await page.mouse.up();
    await page.waitForFunction(()=>!document.querySelector('#findRevision').disabled,{},{timeout:120000});
  }
  await openMark(positive);
  assert.ok(await page.locator('#revisionResult').isVisible(),await page.locator('#revisionStatus').textContent());
  assert.match(await page.locator('#revisionBefore').textContent(),/Before 0:04.0/);
  assert.match(await page.locator('#revisionAfter').textContent(),/After 0:04.5/);
  await page.locator('#revisionAfter').click();
  const overlay=page.locator('#outline');
  if(await overlay.isVisible()) {
    const area=await overlay.evaluate(mark=>{
      const frame=mark.parentElement.getBoundingClientRect(),box=mark.getBoundingClientRect();
      return box.width*box.height/(frame.width*frame.height);
    });
    assert.ok(area<.04,'The change indicator should cover the changed control, not the panel: '+area);
  }
  async function importCaptions(text) {
    await page.locator('#captions').setInputFiles({name:'source.vtt',mimeType:'text/vtt',buffer:Buffer.from(text)});
  }
  await importCaptions('WEBVTT\n\n00:00:03.000 --> 00:00:04.250\nThe control is red.\n\n00:00:04.250 --> 00:00:07.900\nThe control turned green.\n');
  await page.locator('#revisionBeforeCaption').filter({hasText:'The control is red.'}).waitFor({state:'visible'});
  assert.equal(await page.locator('#revisionAfterCaption').textContent(),'The control turned green.');
  await importCaptions('WEBVTT\n\n00:00:03.000 --> 00:00:07.900\nWatch the control.\n');
  await page.locator('#revisionSharedCaption').filter({hasText:'Watch the control.'}).waitFor({state:'visible'});
  assert.equal(await page.locator('#revisionBeforeCaption').isVisible(),false);
  assert.equal(await page.locator('#revisionAfterCaption').isVisible(),false);
  await page.locator('#revisionCompare').click();
  await page.locator('#afterFrame').waitFor({state:'visible'});
  await openMark(negative);
  assert.equal(await page.locator('#revisionResult').isVisible(),false);
  assert.match(await page.locator('#revisionStatus').textContent(),/No clear change/);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('Imported H.264. The marked control moved in both recordings. BoardLink recovered its changed state only in the positive recording.');
} finally {
  await browser?.close();
  await rm(dir,{recursive:true,force:true});
}
