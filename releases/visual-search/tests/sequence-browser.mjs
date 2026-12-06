import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const directory=await mkdtemp(join(tmpdir(),'boardlink-sequence-'));
let browser;
try {
  const file=name=>fileURLToPath(new URL('../fixtures/'+name,import.meta.url));
  const a=file('mit-cooling.mp4'), b=file('mit-visual-search.mp4');
  const first=join(directory,'first.jpg'), second=join(directory,'second.jpg'), reel=join(directory,'reel.mp4');
  const ffmpeg=(...args)=>execFileSync('ffmpeg',['-v','error','-nostdin','-y',...args]);
  const scale='scale=320:240,setsar=1,fps=12';
  ffmpeg('-ss','5','-i',a,'-frames:v','1','-vf',scale,first);
  ffmpeg('-ss','17','-i',b,'-frames:v','1','-vf',scale,second);
  ffmpeg('-ss','14','-t','6','-i',b,'-ss','2','-t','6','-i',a,'-ss','14','-t','6','-i',b,
    '-filter_complex',`[0:v]${scale}[b];[1:v]${scale}[a];[2:v]${scale}[c];[b][a][c]concat=n=3:v=1:a=0`,
    '-c:v','libx264','-pix_fmt','yuv420p',reel);
  browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME || '/usr/bin/google-chrome'});
  const page=await browser.newPage();
  const errors=[]; page.on('pageerror',err=>errors.push(err.message));
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  await page.locator('#videoFile').setInputFiles(reel);
  await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
  await page.locator('#modePicture').click();
  await page.locator('#querySequence summary').click();
  await page.locator('#nextImage').setInputFiles(second);
  await page.locator('#nextPreview').waitFor({state:'visible'});
  await page.locator('#visualQuery').setInputFiles(first);
  await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('ordered match'),{},{timeout:120000});
  const player=page.locator('#player');
  const later=await player.evaluate(v=>v.currentTime);
  assert.ok(later>=12 && later<18,'Wrong second occurrence '+later);
  await page.locator('#showFirstAnchor').click();
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  const earlier=await player.evaluate(v=>v.currentTime);
  assert.ok(earlier>=6 && earlier<12,'Wrong first occurrence '+earlier);
  await page.locator('#compareAnchors').click();
  assert.ok(await page.locator('#zoomPair').isEnabled());
  await page.locator('#saveMatch').click();
  assert.ok(await page.locator('#saveStep').isEnabled());
  assert.deepEqual(errors,[]);
  console.log('Repeated MIT shot resolved by image order:',earlier,'then',later);
} finally {
  await browser?.close();
  await rm(directory,{recursive:true,force:true});
}
