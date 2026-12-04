import {spawn} from 'node:child_process';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const chrome = process.env.BOARDLINK_CHROME || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const tmp = await mkdtemp(tmpdir() + '/boardlink-test-');
const processHandle = spawn(chrome, ['--headless=new', '--remote-debugging-pipe',
  '--user-data-dir=' + tmp, '--no-first-run', '--disable-background-networking',
  '--disable-component-update', '--disable-default-apps', 'about:blank'],
  {stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe']});
let id = 0, buffer = '', sessionId;
const pending = new Map(), appErrors = [], requests = [];
processHandle.stdio[4].setEncoding('utf8');
processHandle.stdio[4].on('data', data => {
  buffer += data;
  let boundary;
  while ((boundary = buffer.indexOf('\0')) >= 0) {
    const reply = JSON.parse(buffer.slice(0, boundary));
    buffer = buffer.slice(boundary + 1);
    if (reply.error) pending.get(reply.id)?.reject(new Error(reply.error.message));
    else if (reply.id) pending.get(reply.id)?.resolve(reply.result);
    if (reply.method === 'Runtime.exceptionThrown') appErrors.push(reply.params.exceptionDetails);
    if (reply.method === 'Network.requestWillBeSent') requests.push(reply.params.request.url);
  }
});
function send(method, params = {}, browser = false) {
  const current = ++id;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(current); reject(new Error('Chrome timeout for ' + method)); }, 12000);
    const finish = (settle, value) => { clearTimeout(timer); pending.delete(current); settle(value); };
    pending.set(current, {resolve: value => finish(resolve, value), reject: value => finish(reject, value)});
    processHandle.stdio[3].write(JSON.stringify({id: current, method, params, ...(sessionId && !browser ? {sessionId} : {})}) + '\0');
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(expression, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    if (await evaluate(expression)) return;
    await delay(80);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + expression + '\n' + await evaluate('document.body.innerText'));
}
const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
const field = (selector, value) => evaluate(
  'document.querySelector(' + JSON.stringify(selector) + ').value=' + JSON.stringify(value));
async function choose(selector, path) {
  const {root} = await send('DOM.getDocument');
  const {nodeId} = await send('DOM.querySelector', {nodeId: root.nodeId, selector});
  await send('DOM.setFileInputFiles', {nodeId, files: [path]});
}

try {
  const targets = await send('Target.getTargets', {}, true);
  const page = targets.targetInfos.find(target => target.type === 'page');
  ({sessionId} = await send('Target.attachToTarget', {targetId: page.targetId, flatten: true}, true));
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.enable');
  await send('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: tmp}, true);
  const app=new URL('../dist/index.html',import.meta.url);
  const file=name=>fileURLToPath(new URL('../fixtures/'+name,import.meta.url));
  await send('Page.navigate',{url:app.href});
  await waitFor('document.readyState==="complete" && document.getElementById("querySample")');
  await click('#querySample');
  await waitFor('document.getElementById("queryStatus").textContent.includes("sampled every")',90000);
  const status=()=>evaluate('document.getElementById("queryStatus").textContent');
  console.log('Bundled sample:',await status());
  const first=await evaluate('document.querySelector("#queryHits button")?.textContent');
  assert.ok(first,'No matching moment for bundled example');
  await choose('#videoFile',file('mit-visual-search.mp4'));
  await waitFor('document.getElementById("sourceTitle").textContent === "mit-visual-search"');
  await choose('#visualQuery',file('mit-query.jpg'));
  await waitFor('document.getElementById("queryStatus").textContent.includes("sampled every")',90000);
  assert.equal(await evaluate('document.querySelector("#queryHits button")?.textContent'),first);
  assert.equal(await evaluate('document.getElementById("outline").hidden'),false);
  console.log('Own video + JPEG:',first);
  await click('#replayMatch');
  await waitFor('!document.getElementById("player").paused');
  await evaluate('document.getElementById("player").pause()');
  await click('#traceMatch');
  await waitFor('document.getElementById("scanStatus").textContent && !document.getElementById("trace").disabled',30000);
  console.log('Poster trace:',await evaluate('document.getElementById("scanStatus").textContent'));
  await choose('#visualQuery',file('mit-query.jpg'));
  await waitFor('!document.getElementById("queryStop").hidden');
  await click('#queryStop');
  await waitFor('document.getElementById("queryStatus").textContent.includes("stopped")');
  assert.equal(requests.filter(u=>/^https?:/.test(u)).length,0);
  assert.deepEqual(appErrors,[]);
  console.log('PASS: both normal entry points, same top match, original-source replay, trace, stop and zero network requests.');
} finally {
  await send('Browser.close', {}, true).catch(() => processHandle.kill());
  for (let i = 0; i < 20 && processHandle.exitCode === null; i++) await delay(50);
  await rm(tmp, {recursive: true, force: true, maxRetries: 3}).catch(() => {});
}
