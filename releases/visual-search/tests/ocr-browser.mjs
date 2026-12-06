import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME || '/usr/bin/google-chrome'});
try {
  const context=await browser.newContext({offline:true});
  const page=await context.newPage();
  await page.setViewportSize({width:1360,height:900});
  const capture=path=>process.env.BOARDLINK_REVIEW_CAPTURE_DIR
    ? page.screenshot({path:join(process.env.BOARDLINK_REVIEW_CAPTURE_DIR,'boardlink-review-'+path+'.png')})
    : undefined;
  const errors=[],network=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',req=>{if(/^https?:/.test(req.url())) network.push(req.url());});
  page.on('console',msg=>{if(msg.type()==='error') console.log('Browser:',msg.text());});
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  await capture('entry');
  await page.getByRole('button',{name:'Find a changed value',exact:true}).click();
  await page.locator('#screenExampleTask').waitFor({state:'visible'});
  assert.equal(await page.locator('#screenQuery').inputValue(),'');
  assert.equal(await page.locator('#screenHits button').count(),0);
  const file=fileURLToPath(new URL('../fixtures/Original code walkthrough.mp4',import.meta.url));
  await page.locator('#videoFile').setInputFiles(file);
  await page.locator('#screenExampleTask').waitFor({state:'hidden'});
  const captionSource='WEBVTT\n\n00:00:11.500 --> 00:00:14.000\nLook at the observed total.\n';
  await page.locator('#captions').setInputFiles({name:'walkthrough.vtt',mimeType:'text/vtt',buffer:Buffer.from(captionSource)});
  await page.locator('#captionReader').waitFor({state:'visible'});
  await page.locator('#screenQuery').fill('observed total');
  await page.locator('#screenQuery').press('Enter');
  await page.waitForFunction(()=>document.querySelector('#screenStatus').dataset.captionPriority==='true');
  await page.waitForFunction(()=>!document.querySelector('#screenIndex').disabled,{},{timeout:70000});
  assert.equal(await page.locator('#screenQueryForm').isVisible(),true,await page.locator('#screenStatus').textContent());
  await page.locator('#screenQuery').fill('phrase absent from the screen');
  assert.match(await page.locator('#screenHits').textContent(),/No matching text/);
  await page.locator('#screenQuery').fill('observed total');
  const hit=page.locator('#screenHits button').first();
  assert.ok(await hit.count(),await page.locator('#screenHits').textContent());
  await hit.click();
  await page.waitForFunction(()=>document.querySelector('#matchContext').textContent.startsWith('Recognized text'));
  await page.locator('#momentProof').waitFor({state:'visible'});
  assert.equal(await page.locator('#outline').isVisible(),false);
  assert.equal(await page.locator('#focusMarks span').count(),2);
  const proof=await page.locator('#momentCrop').evaluate(canvas=>({w:canvas.width,h:canvas.height}));
  assert.ok(proof.w>60 && proof.h<140,JSON.stringify(proof));
  await page.locator('#replayMatch').click();
  await page.waitForFunction(()=>!document.querySelector('#player').paused);
  await page.locator('#returnMoment').click();
  await page.waitForFunction(()=>document.querySelector('#player').paused && !document.querySelector('#focusMarks').hidden);
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('Recognized, cropped and replayed printed words offline:',await hit.textContent());
  await page.locator('#trackNumbers').click();
  assert.deepEqual(await page.locator('#numberRows button span').allTextContents(),['$30','$23']);
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  assert.equal(await page.locator('#numberTrail').isVisible(),true);
  await page.locator('#numberRows button').last().click();
  await page.waitForFunction(()=>document.querySelector('#matchContext').textContent.includes('$23'));
  await capture('value');
  await page.setViewportSize({width:375,height:812});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.locator('#numberTrail').scrollIntoViewIfNeeded();
  await capture('mobile');
  await page.setViewportSize({width:1360,height:900});
  await page.locator('#compareNumbers').click();
  await page.locator('#afterFrame').waitFor({state:'visible'});
  console.log('Traced both displayed values and opened a comparison of their closest sampled source frames.');
  await page.locator('#screenQuery').fill('When did observed total change from $30 to $23?');
  await page.locator('#screenQuery').press('Enter');
  const change=page.locator('#screenChangeChoices button').first();
  await change.waitFor({state:'visible'});
  assert.match(await change.textContent(),/\$30 → \$23/);
  await change.click();
  await page.waitForFunction(()=>document.querySelector('#matchContext').textContent.includes('Visible value $23'));
  await page.locator('#afterFrame').waitFor({state:'visible'});
  await page.locator('#screenQuery').fill('When did expected total change?');
  assert.equal(await page.locator('#screenChangeChoices button').count(),0);
  console.log('A value-change question opens both displayed states and abstains on an absent label.');
  await capture('comparison');
  const video=page.locator('#player');
  await video.evaluate(player=>{player.currentTime=14;});
  await page.waitForFunction(()=>!document.querySelector('#player').seeking);
  await page.getByRole('button',{name:'Find the change',exact:true}).click();
  for(const [id,value] of Object.entries({left:'69',top:'61',right:'18',bottom:'27'})) await page.locator('#'+id).fill(value);
  await page.getByRole('button',{name:'Set area',exact:true}).click();
  await page.locator('#revisionResult').waitFor({state:'visible',timeout:25000});
  assert.match(await page.locator('#revisionBefore').textContent(),/Before 0:11.5/);
  assert.match(await page.locator('#revisionAfter').textContent(),/After 0:12.0/);
  await page.locator('#revisionCompare').click();
  await page.locator('#afterFrame').waitFor({state:'visible'});
  assert.match(await page.locator('#pairStatus').textContent(),/Check both source frames/);
  console.log('Found the printed value revision between the real source frames at 11.5 and 12.0 seconds.');
  await page.locator('#region').click();
  for(const [id,value] of Object.entries({left:'67',top:'55',right:'17',bottom:'24'})) await page.locator('#'+id).fill(value);
  await page.getByRole('button',{name:'Set area',exact:true}).click();
  await page.locator('#screenQuery').fill('observed total');
  await page.locator('#screenNearby').click();
  await page.waitForFunction(()=>document.querySelector('#screenHits button'),{},{timeout:70000});
  await page.locator('#screenHits button').first().click();
  await page.waitForFunction(()=>document.querySelector('#focusMarks span'));
  assert.equal(await page.locator('#focusMarks span').count(),2);
  const mark=await page.locator('#focusMarks span').first().evaluate(node=>parseFloat(node.style.left)/node.parentElement.clientWidth);
  assert.ok(mark>.64 && mark<.85,mark);
  if(await page.locator('#screenStop').isVisible()) await page.locator('#screenStop').click();
  console.log('Focused OCR keeps cropped evidence at its original coordinates.');
  await page.reload();
  await page.getByRole('button',{name:'Search captions',exact:true}).click();
  await page.locator('#captionQuery').fill('second pivot');
  await page.getByRole('button',{name:/second pivot/i}).first().click();
  await page.waitForFunction(()=>document.querySelector('#matchContext').textContent.startsWith('Caption at'));
  assert.match(await page.locator('#liveCaption').textContent(),/second pivot/i);
  assert.ok(await page.locator('#captionReader').evaluate(node=>
    node.previousElementSibling.id==='stage'&&node.nextElementSibling.id==='momentReview'));
  assert.equal(await page.locator('#outline').isVisible(),false);
  assert.equal(await page.locator('#momentProof').isVisible(),false);
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('The caption demo used the same search and source replay as an imported recording.');
  await page.getByRole('button',{name:'Math checker',exact:true}).click();
  const mode=page.locator('#mathMode'),mathA=page.locator('#mathA'),mathB=page.locator('#mathB');
  const cases=[
    ['relation','(x^2-1)/(x-1)=2','x+1=2',/Different solution sets. At x = 1/],
    ['relation','(x+2)*(x-3)/(x+2)<=0','x<=3',/Different solution sets. At x = -2/],
    ['derivative','(x^2-1)/(x-1)','1',/Their domains differ at x = 1/],
    ['derivative','1/(x-2)','-1/(x-2)^2',/Correct derivative/],
    ['convex','1\/3,1\/3;1\/3,1\/3','',/Positive semidefinite and singular/],
    ['convex','1,2;2,1','',/principal minor on indices 1, 2 is -3/],
    ['row','2,1,5;1,-1,4','3,0,9',/Exact row combination/],
    ['row','2,1,5;1,-1,4','3,0,10',/Outside the row span/],
  ];
  for(const [kind,left,right,expected] of cases) {
    await mode.selectOption(kind);
    await mathA.fill(left);
    if(right) await mathB.fill(right);
    await page.getByRole('button',{name:'Run check',exact:true}).click();
    assert.match(await page.locator('#mathResult').textContent(),expected);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('Checked rational equations, inequalities, derivatives, Hessians and augmented rows through the offline math form.');
} finally {await browser.close();}
