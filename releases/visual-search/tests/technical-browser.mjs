import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const chrome=process.env.BOARDLINK_CHROME||'/usr/bin/google-chrome';
const browser=await chromium.launch({executablePath:chrome});
const scratch=await mkdtemp(join(tmpdir(),'boardlink-math-recording-'));
try {
  const context=await browser.newContext({offline:true});
  const page=await context.newPage({viewport:{width:1360,height:900}});
  const errors=[], requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',event=>{if(/^https?:/.test(event.url()))requests.push(event.url());});
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  const path=name=>fileURLToPath(new URL('../fixtures/'+name,import.meta.url));
  await page.locator('#videoFile').setInputFiles([path('mit-visual-search.mp4'),path('mit-visual-search.vtt')]);
  await page.waitForFunction(()=>!document.querySelector('#captionReader').hidden);

  await page.getByRole('button',{name:'Find evidence',exact:true}).click();
  const question=page.locator('#sourceQuestion');
  await question.fill('Where do they explain the second pivot?');
  await question.press('Enter');
  const result=page.locator('#sourceEvidenceRows button').filter({hasText:/second pivot/i}).first();
  await result.click();
  await page.waitForFunction(()=>document.querySelector('#liveCaption').textContent.includes('second pivot'));
  const player=page.locator('#player');
  assert.equal(await player.evaluate(node=>node.paused),true);
  assert.equal(await player.evaluate(node=>node.currentTime>=10&&node.currentTime<=25),true);

  await question.fill('Where do they mention orbital angular momentum?');
  await question.press('Enter');
  assert.equal(await page.locator('#sourceEvidenceRows button').count(),0);
  assert.match(await page.locator('#sourceEvidenceStatus').textContent(),/Nothing in the available source/);

  await page.getByRole('button',{name:'Math checker',exact:true}).click();
  await page.locator('#mathA').fill('(x^2-1)/(x-1)=2');
  await page.locator('#mathB').fill('x+1=2');
  const run=page.getByRole('button',{name:'Run check',exact:true}), answer=page.locator('#mathResult');
  await run.click();
  assert.match(await answer.textContent(),/At x = 1, only the proposed relation/);
  await page.locator('#mathAssumptions').fill('x > 0 and x != 1');
  await run.click();
  assert.match(await answer.textContent(),/Equivalent under the stated assumptions/);

  await page.locator('#mathMode').selectOption('schur');
  await page.locator('#mathBlock').selectOption('2');
  await page.locator('#mathA').fill('2,1,1;1,2,0;1,0,1');
  await page.locator('#mathB').fill('1/2');
  await run.click();
  assert.match(await answer.textContent(),/exact value is 1\/3/);
  assert.match(await answer.textContent(),/block matrix is positive definite/);
  const videoPath=join(scratch,'algebra.mp4');
  const font='/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf';
  const filters=[
    "drawtext=fontfile="+font+":text='x(x - 1) = 0':fontsize=66:fontcolor=white:x=80:y=120:enable='lt(t,6)'",
    "drawtext=fontfile="+font+":text='x = 1':fontsize=66:fontcolor=white:x=80:y=120:enable='gte(t,6)'"
  ].join(',');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=0x1d242a:s=720x400:d=14:r=10',
    '-vf',filters,'-c:v','libx264','-pix_fmt','yuv420p',videoPath]);
  await page.getByRole('button',{name:'Recordings',exact:true}).click();
  await page.locator('#videoFile').setInputFiles(videoPath);
  await page.waitForFunction(()=>document.querySelector('#sourceTitle').textContent==='algebra');
  await page.locator('#screenQuery').fill('x');
  await page.locator('#screenIndex').click();
  await page.waitForFunction(()=>!document.querySelector('#screenIndex').disabled,{}, {timeout:60000});
  await page.getByRole('button',{name:'Find evidence',exact:true}).click();
  await page.getByText('Check an equation from the recording',{exact:true}).click();
  await page.getByRole('button',{name:'Find repeated equations',exact:true}).click();
  const cards=page.locator('#recordingMathRows button');
  await cards.filter({hasText:/x\s*\(x\s*-\s*1\)/i}).first().click();
  await cards.filter({hasText:/x\s*=\s*1/i}).first().click();
  assert.equal(await page.locator('#mathA').inputValue(),'x*(x-1)=0');
  assert.equal(await page.locator('#mathB').inputValue(),'x=1');
  assert.equal(await page.locator('#mathOriginalSource').isVisible(),true);
  assert.equal(await page.locator('#mathProposedSource').isVisible(),true);
  await run.click();
  assert.match(await answer.textContent(),/Different solution sets. At x = 0/);

  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('Imported technical recording, jumped to literal evidence, verified a scoped algebra step and found a wrong Schur complement offline, including a two-frame OCR-to-math comparison.');
} finally {await browser.close();await rm(scratch,{recursive:true,force:true});}
