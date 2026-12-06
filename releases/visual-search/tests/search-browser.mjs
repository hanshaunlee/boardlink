// Browser-only dependency. The product itself has no install step.
import {chromium} from 'playwright-core';
import {fileURLToPath} from 'node:url';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import assert from 'node:assert/strict';

const directory=await mkdtemp(join(tmpdir(),'boardlink-search-'));
const browser=await chromium.launch({
  executablePath:process.env.BOARDLINK_CHROME || (process.platform==='darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome'),
  headless:true
});
try {
  const page=await browser.newPage({viewport:{width:1360,height:900}});
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(/^https?:/.test(request.url())) requests.push(request.url());});
  page.on('console',msg=>{if(msg.type()==='error') console.log('Browser:',msg.text());});
  const app=new URL('../dist/index.html',import.meta.url);
  const file=name=>fileURLToPath(new URL('../fixtures/'+name,import.meta.url));
  const status=page.locator('#queryStatus'), player=page.locator('#player');
  const finished=()=>page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('sampled every'),{},{timeout:120000});
  await page.goto(app.href);
  await page.getByRole('button',{name:'Try this search'}).click();
  const start=Date.now();
  await finished();
  console.log('Bundled sample:',await status.textContent(), await status.getAttribute('data-decoder'), 'Search time:',(Date.now()-start)/1000,'seconds.');
  const first=page.locator('#queryHits button').first();
  assert.ok(await first.count(),'No result for sample');
  const best=await first.textContent();
  assert.match(await page.locator('#liveCaption').textContent(),/pivot/i);
  assert.equal(await page.locator('#liveCaption').isVisible(),true);
  assert.ok(await page.locator('#nextCue').isEnabled());
  assert.equal(await page.locator('#liveCaption').evaluate(node=>getComputedStyle(node).color),'rgb(255, 255, 255)');
  const time=await player.evaluate(p=>p.currentTime);
  assert.ok(Math.abs(time-17)<=2,'Expected screenshot near 17 s, received '+time);
  if(process.env.BOARDLINK_UI_CAPTURE) await page.screenshot({path:process.env.BOARDLINK_UI_CAPTURE});
  await page.locator('#videoFile').setInputFiles([file('mit-visual-search.mp4'),file('mit-visual-search.vtt')]);
  await page.waitForFunction(()=>document.querySelector('#sourceTitle').textContent==='mit-visual-search');
  await page.locator('#visualQuery').setInputFiles(file('mit-query.jpg'));
  await finished();
  assert.equal(await first.textContent(),best);
  assert.match(await page.locator('#matchContext').textContent(),/^Matching image at/);
  const outline=page.locator('#outline');
  if(await outline.isVisible()){
    const share=await outline.evaluate(node=>{
      const stage=node.parentElement.getBoundingClientRect(),mark=node.getBoundingClientRect();
      return (mark.width*mark.height)/(stage.width*stage.height);
    });
    assert.ok(share<=.36,share);
  }
  await page.locator('#nextCue').click();
  await page.waitForFunction(()=>document.querySelector('#liveCaption').textContent.includes('multiplier') && !document.querySelector('#player').seeking);
  assert.ok(await player.evaluate(v=>v.paused));
  await page.locator('#previousCue').click();
  await page.waitForFunction(()=>document.querySelector('#liveCaption').textContent.includes('second pivot') && !document.querySelector('#player').seeking);
  await page.locator('#saveMatch').click();
  assert.match(await page.locator('#prompt').inputValue(),/pivot/i);
  await page.locator('#saveStep').click();
  assert.ok(await page.locator('#saved button').count());
  await page.locator('#replayMatch').click();
  await page.waitForFunction(()=>!document.querySelector('#player').paused);
  await player.evaluate(p=>p.pause());
  await page.locator('#firstMatch').click();
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  await page.locator('#traceMatch').click();
  if(await page.locator('#drawArea').isVisible()){
    for(const [id,value] of Object.entries({left:'72',right:'12',top:'49',bottom:'34'})) await page.locator('#'+id).fill(value);
    await page.getByRole('button',{name:'Set area',exact:true}).click();
  }
  await page.waitForFunction(()=>document.querySelector('#scanStatus').textContent && !document.querySelector('#trace').disabled,{},{timeout:60000});
  console.log('Poster trace:',await page.locator('#scanStatus').textContent());
  await player.evaluate(p=>{p.currentTime=17;});
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  await page.locator('#useMarkedQuery').click();
  for(const [id,value] of Object.entries({left:'31',right:'5',top:'22',bottom:'11'})) await page.locator('#'+id).fill(value);
  await page.getByRole('button',{name:'Set area',exact:true}).click();
  await finished();
  assert.ok(await first.count(),'In-video selection also yields a result');
  console.log('Marked patch:',await first.textContent());
  await page.locator('#visualQuery').setInputFiles(file('mit-query.jpg'));
  await page.locator('#queryStop').click();
  await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('stopped'));
  const broken=join(directory,'broken.png');
  await writeFile(broken,'not an image');
  await page.locator('#visualQuery').setInputFiles(broken);
  await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('Could not open'));
  await page.locator('#queryRange summary').click();
  await page.locator('#queryPhrase').fill('second pivot');
  await page.getByRole('button',{name:'Search this range'}).click();
  await page.locator('#visualQuery').setInputFiles(file('mit-query.jpg'));
  await finished();
  assert.ok(await first.count());
  assert.ok(Math.abs(await player.evaluate(v=>v.currentTime)-17)<=2);
  await page.locator('#queryPhrase').fill('this phrase is absent from the source captions');
  await page.getByRole('button',{name:'Search this range'}).click();
  assert.match(await status.textContent(),/No captions match/);
  assert.equal(await first.count(),0);
  assert.deepEqual(requests,[]); assert.deepEqual(errors,[]);
  console.log('PASS: sample and imported pixels agree, replay, earliest, trace, mark-to-search, cancel, invalid input, zero external requests.');
} finally {await browser.close();await rm(directory,{recursive:true,force:true});}
