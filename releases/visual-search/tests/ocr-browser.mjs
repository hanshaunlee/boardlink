import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME || '/usr/bin/google-chrome'});
try {
  const context=await browser.newContext({offline:true});
  const page=await context.newPage();
  const errors=[],network=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',req=>{if(/^https?:/.test(req.url())) network.push(req.url());});
  page.on('console',msg=>{if(msg.type()==='error') console.log('Browser:',msg.text());});
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  const file=fileURLToPath(new URL('../fixtures/Original code walkthrough.mp4',import.meta.url));
  await page.locator('#videoFile').setInputFiles(file);
  await page.locator('.screen-text summary').click();
  await page.locator('#screenIndex').click();
  await page.waitForFunction(()=>!document.querySelector('#screenIndex').disabled,{},{timeout:70000});
  assert.equal(await page.locator('#screenQueryForm').isVisible(),true,await page.locator('#screenStatus').textContent());
  await page.locator('#screenQuery').fill('phrase absent from the screen');
  assert.match(await page.locator('#screenHits').textContent(),/No matching text/);
  await page.locator('#screenQuery').fill('observed total');
  const hit=page.locator('#screenHits button').first();
  assert.ok(await hit.count(),await page.locator('#screenHits').textContent());
  await hit.click();
  await page.waitForFunction(()=>document.querySelector('#matchContext').textContent.startsWith('Recognized text'));
  assert.equal(await page.locator('#outline').isVisible(),true);
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('Recognized visible text with no captions and no network:',await hit.textContent());
} finally {await browser.close();}
