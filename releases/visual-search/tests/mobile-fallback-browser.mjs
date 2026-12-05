import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';

const browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME || '/usr/bin/google-chrome'});
try {
  const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    Object.defineProperty(window,'Worker',{value:undefined});
    Object.defineProperty(window,'VideoDecoder',{value:undefined});
  });
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.getByRole('button',{name:'Try this search'}).click();
  await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('sampled every'),{},{timeout:120000});
  assert.ok(await page.locator('#queryHits button').count());
  assert.equal(await page.locator('#queryStatus').getAttribute('data-decoder'),'htmlvideo');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  const player=page.locator('#player');
  await page.locator('#queryHits button').first().click();
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  assert.ok(Math.abs(await player.evaluate(v=>v.currentTime)-17)<=2);
  await page.getByRole('button',{name:'Search across files'}).click();
  assert.equal(await page.locator('#collection').isVisible(),true);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.deepEqual(errors,[]);
  console.log('375 px viewport with Worker and WebCodecs disabled: opening sample, matching, jumping and collection layout passed.');
} finally {await browser.close();}
