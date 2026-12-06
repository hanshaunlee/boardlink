import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const dir=await mkdtemp(join(tmpdir(),'boardlink-appearance-'));
let browser;
try {
  const fixture=name=>fileURLToPath(new URL('../fixtures/'+name,import.meta.url));
  const altered=join(dir,'dim-overlay.jpg');
  execFileSync('ffmpeg',['-v','error','-nostdin','-i',fixture('mit-query.jpg'),
    '-vf','eq=gamma=0.72:saturation=0.75,drawbox=x=0:y=ih*.78:w=iw*.47:h=ih*.22:color=black:t=fill',
    '-frames:v','1','-q:v','6',altered]);
  browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME || '/usr/bin/google-chrome'});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  await page.locator('#videoFile').setInputFiles(fixture('mit-visual-search.mp4'));
  await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
  await page.locator('#modePicture').click();
  await page.locator('#queryAppearance').selectOption('appearance');
  await page.locator('#visualQuery').setInputFiles(altered);
  await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('sampled every'),{},{timeout:120000});
  const time=await page.locator('#player').evaluate(v=>v.currentTime);
  assert.ok(await page.locator('#queryHits button').count(),await page.locator('#queryStatus').textContent());
  assert.ok(Math.abs(time-17)<2,time);
  assert.deepEqual(errors,[]);
  console.log('Dimmed and partly covered MIT screenshot recovered at',time);
} finally { await browser?.close(); await rm(dir,{recursive:true,force:true}); }
