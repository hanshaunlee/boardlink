import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const chrome=process.env.BOARDLINK_CHROME||'/usr/bin/google-chrome';
const browser=await chromium.launch({executablePath:chrome});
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
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('Imported technical recording, jumped to literal evidence, verified a scoped algebra step and found a wrong Schur complement offline.');
} finally {await browser.close();}
