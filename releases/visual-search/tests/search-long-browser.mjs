// Construct a long recording with a 500 ms appearance between default samples.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const directory=await mkdtemp(join(tmpdir(),'boardlink-range-'));
let browser;
try {
  const source=fileURLToPath(new URL('../fixtures/mit-query.jpg',import.meta.url));
  const video=join(directory,'range.mp4');
  execFileSync('ffmpeg',['-v','error','-nostdin','-f','lavfi','-i','color=0x823c26:s=320x246:r=8:d=600',
    '-loop','1','-framerate','8','-i',source,'-filter_complex',
    "[1:v]scale=320:246[image];[0:v][image]overlay=enable='gte(t,210.375)*lt(t,210.875)'",
    '-t','600','-an','-c:v','libx264','-pix_fmt','yuv420p','-preset','ultrafast','-movflags','+faststart',video]);
  browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME || '/usr/bin/google-chrome'});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  await page.locator('#videoFile').setInputFiles(video);
  await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
  const waitForSearch=()=>page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('sampled every'),{},{timeout:120000});
  await page.locator('#visualQuery').setInputFiles(source);
  await waitForSearch();
  assert.match(await page.locator('#queryStatus').textContent(),/No close match/);
  await page.locator('#queryRange summary').click();
  await page.locator('#queryFrom').fill('3:25');
  await page.locator('#queryTo').fill('3:35');
  await page.getByRole('button',{name:'Search this range'}).click();
  await waitForSearch();
  assert.equal(await page.locator('#queryHits button').count(),1,
    (await page.locator('#queryStatus').textContent())+' via '+(await page.locator('#queryStatus').getAttribute('data-decoder')));
  const time=await page.locator('#player').evaluate(v=>v.currentTime);
  assert.ok(time>=210.375 && time<210.875,time);
  assert.deepEqual(errors,[]);
  console.log('Ten-minute recording: broad scan missed the half-second frame; 10-second range recovered it at',time);
} finally {
  await browser?.close();
  await rm(directory,{recursive:true,force:true});
}
