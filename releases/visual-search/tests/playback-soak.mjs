// Long-running real-browser reliability test. Keep the app tab open and vary
// file opens, replacements, interpretation, navigation, and cancellation.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const minutes=Math.max(1,Math.min(175,Number(process.env.BOARDLINK_SOAK_MINUTES)||5));
const deadline=Date.now()+minutes*60000;
const cancelOnly=process.env.BOARDLINK_SOAK_CANCEL_ONLY==='1';
const file=name=>fileURLToPath(new URL('../fixtures/'+name,import.meta.url));
const footage=file('mit-visual-search.mp4'), captions=file('mit-visual-search.vtt');
const image=file('mit-query.jpg');
const app=new URL('../dist/index.html',import.meta.url).href;
const browser=await chromium.launch({executablePath:process.env.BOARDLINK_CHROME||'/usr/bin/google-chrome'});
const faults=[];
let seen=0, stage='launching';
const watchdog=setTimeout(()=>{
  console.error(JSON.stringify({message:'Playback soak exceeded its deadline',trials:seen,stage,faults}));
  process.exit(1);
},Math.max(0,deadline-Date.now())+60000);
watchdog.unref();
try {
  const context=await browser.newContext({viewport:{width:1360,height:900}});
  context.setDefaultTimeout(15000);
  let page=await context.newPage();
  function observe(p) {
    p.on('pageerror',error=>faults.push({trial:seen,kind:'pageerror',message:error.message}));
    p.on('crash',()=>faults.push({trial:seen,kind:'crash'}));
  }
  observe(page);
  await page.goto(app);
  let session=await context.newCDPSession(page);
  while(Date.now()<deadline) {
    const mode=cancelOnly?0:seen%7,last=Date.now();
    try {
      stage='replacing recording';
      await page.getByRole('button',{name:'Recordings',exact:true}).click();
      const prior=await page.locator('#player').evaluate(v=>v.src);
      await page.locator('#videoFile').setInputFiles([footage,captions]);
      await page.waitForFunction(old=>{
        const video=document.querySelector('#player');
        return video.src!==old && video.readyState>=2 && !document.querySelector('#captionReader').hidden;
      },prior);
      stage='starting or replacing image search';
      const query=page.locator('#visualQuery');
      await query.setInputFiles(image);
      if(mode===0) {
        await page.locator('#queryStop').click();
        await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('stopped'));
        await query.setInputFiles(image);
      } else if(mode===1) {
        await page.locator('#queryAppearance').selectOption('appearance');
        await page.locator('#queryAppearance').selectOption('screenshot');
      } else if(mode===2) {
        await page.locator('#queryRange summary').click();
        await page.locator('#queryFrom').fill('0:14');
        await page.locator('#queryTo').fill('0:21');
        await page.getByRole('button',{name:'Search this range'}).click();
      } else if(mode===3) {
        await page.getByRole('button',{name:'Search across files'}).click();
        await page.getByRole('button',{name:'Recordings',exact:true}).click();
      } else if(mode===4) {
        await page.getByRole('button',{name:'Math checker'}).click();
        await page.getByRole('button',{name:'Recordings',exact:true}).click();
      } else if(mode===5) {
        await query.setInputFiles(image);
        await query.setInputFiles(image);
      }
      stage='waiting for search result';
      await page.waitForFunction(()=>document.querySelector('#queryStatus').textContent.includes('sampled every'),{},{timeout:22000});
      const time=await page.locator('#player').evaluate(v=>v.currentTime);
      assert.ok(Math.abs(time-17)<=2,time);
      stage='stepping caption';
      await page.locator('#nextCue').click();
      await page.waitForFunction(previous=>document.querySelector('#player').currentTime>previous+.025, time);
      stage='recording renderer memory';
      const memory=seen%10===0 ? await session.send('Runtime.getHeapUsage') : undefined;
      console.log(JSON.stringify({trial:seen,mode,seconds:(Date.now()-last)/1000,time,memory}));
    } catch(error) {
      const status=await page.locator('#queryStatus').textContent({timeout:1000}).catch(()=>null);
      const fault={trial:seen,mode,stage,elapsedMs:Date.now()-last,status,message:error.message};
      faults.push(fault);
      console.log(JSON.stringify(fault));
      stage='reopening after test failure';
      await page.close().catch(()=>{});
      page=await context.newPage();
      observe(page);
      await page.goto(app);
      session=await context.newCDPSession(page);
    }
    seen++;
    if(faults.length>=10) break;
  }
  console.log(JSON.stringify({trials:seen,faults},null,2));
  assert.deepEqual(faults,[]);
} finally {stage='closing browser';await browser.close();clearTimeout(watchdog);}
