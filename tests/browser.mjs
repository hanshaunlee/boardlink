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
  const product = new URL('../dist/Boardlink Demo.html', import.meta.url).href;
  const clip = fileURLToPath(new URL('../fixtures/Original board exercise.mp4', import.meta.url));
  async function launch() {
    await send('Page.navigate', {url: product});
    await waitFor('document.querySelector("#sample") && document.readyState === "complete"');
  }
  await launch();
  assert.equal(await evaluate('document.querySelector("#workspace").hidden'), true);
  await click('#sample');
  await waitFor('!document.querySelector("#workspace").hidden && document.querySelector("#player").readyState >= 2');
  await click('#scan');
  await waitFor('!document.querySelector("#scan").disabled');
  assert.equal(await evaluate('document.querySelectorAll("#suggestions button").length'), 2,
    await evaluate('document.querySelector("#scanStatus").innerText + document.querySelector("#suggestions").innerText'));
  await click('#suggestions button');
  await waitFor('[...document.querySelectorAll(".evidence canvas")].every(x => !x.hidden)');
  assert.equal(await evaluate('document.querySelector("#player").currentTime'), 0);
  assert.match(await evaluate('document.querySelector("#pairStatus").innerText'), /Scan suggestion/);

  await launch();
  await choose('#videoFile', clip);
  await waitFor('!document.querySelector("#workspace").hidden && document.querySelector("#player").readyState >= 2');
  await evaluate('document.querySelector("#player").currentTime=12');
  await waitFor('!document.querySelector("#player").seeking');
  await click('#region');
  await field('#left', '77');
  await evaluate('document.querySelector("#areaForm").requestSubmit()');
  await click('#scan');
  await waitFor('document.querySelector("#scanStatus").innerText.startsWith("No stable edit")');
  await click('#suggestions button');
  await waitFor('document.querySelectorAll("#frames button").length === 5');
  await click('#frames button:nth-child(1)');
  await click('#stripBefore');
  await click('#frames button:nth-child(2)');
  await click('#stripAfter');
  await waitFor('[...document.querySelectorAll(".evidence canvas")].every(x => !x.hidden)');
  assert.match(await evaluate('document.querySelector("#pairStatus").innerText'), /selected by you/i);
  await field('#prompt', 'How did the two equations combine?');
  await field('#notes', 'Adding cancels y.');
  await click('#saveStep');
  await click('#makeChallenge');
  assert.equal(await evaluate('document.querySelector("#includeAnswer").checked'), false);
  await click('#downloadChallenge');
  await click('#export');
  for (let i = 0; i < 30 && !(await readdir(tmp)).some(x => x.endsWith('.boardlink.json')); i++) await delay(100);
  const session = tmp + '/' + (await readdir(tmp)).find(x => x.endsWith('.boardlink.json'));
  const record = JSON.parse(await readFile(session, 'utf8'));
  assert.equal(record.steps[0].origin, 'manual');
  assert.equal(record.steps[0].notes, 'Adding cancels y.');
  assert.ok(record.steps[0].before < 8 && record.steps[0].after > 8);
  assert.equal(Object.hasOwn(record, 'video'), false);

  await launch();
  await choose('#videoFile', clip);
  await waitFor('!document.querySelector("#workspace").hidden');
  const challengePath = tmp + '/Boardlink challenge.json';
  const challenge = JSON.parse(await readFile(challengePath, 'utf8'));
  assert.equal(challenge.step.notes, '');
  await choose('#challengeFile', challengePath);
  await waitFor('document.querySelector("#recall").open && !document.querySelector("#recallBefore").hidden');
  assert.equal(await evaluate('document.querySelector("#recallAfter").hidden'), true);
  await click('#reveal');
  await waitFor('!document.querySelector("#recallAfter").hidden');
  await click('#openRecallPair');
  await choose('#restore', session);
  await waitFor('document.querySelector("#saved button")');
  await click('#saved button');
  assert.equal(await evaluate('document.querySelector("#recallAnswer").hidden'), true);
  await click('#reveal');
  assert.equal(await evaluate('document.querySelector("#recallAnswer").innerText'), 'Adding cancels y.');
  await click('#openRecallPair');
  await waitFor('[...document.querySelectorAll(".evidence canvas")].every(x => !x.hidden)');
  await click('#jumpBefore');
  await waitFor('Math.abs(document.querySelector("#player").currentTime - ' + record.steps[0].before + ') < 0.03');
  const captionFile = tmp + '/caption.vtt';
  await writeFile(captionFile, 'WEBVTT\n\n00:00:07.000 --> 00:00:09.000\nAdd the equations.\n');
  await evaluate('document.querySelector(".caption-tools").open=true');
  await choose('#captions', captionFile);
  await waitFor('document.querySelector("#captionResults button")');
  await click('#captionResults button');
  await waitFor('document.querySelector("#player").currentTime === 7');

  await click('#showMath');
  await field('#mathA', '(x^2-1)/(x-1)=2');
  await field('#mathB', 'x+1=2');
  await evaluate('document.querySelector("#mathForm").requestSubmit()');
  assert.match(await evaluate('document.querySelector("#mathResult").innerText'), /Different.*x = 1/);
  for (const [mode, a, b, pattern] of [
    ['relation', 'x/(x-1)>0', 'x*(x-1)>0', /^Equivalent/],
    ['derivative', '1/(x-2)', '-1/(x-2)^2', /^Correct derivative/],
    ['convex', '2,1;1,2', '', /^Positive definite/],
  ]) {
    await evaluate(`document.querySelector('#mathMode').value = '${mode}'; document.querySelector('#mathMode').dispatchEvent(new Event('change'))`);
    await field('#mathA', a);
    await field('#mathB', b);
    await evaluate('document.querySelector("#mathForm").requestSubmit()');
    assert.match(await evaluate('document.querySelector("#mathResult").innerText'), pattern);
  }
  await click('#showStudy');
  await send('Emulation.setDeviceMetricsOverride', {width: 360, height: 780, deviceScaleFactor: 1, mobile: true});
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  assert.deepEqual(appErrors, []);
  assert.deepEqual(requests.filter(url => url.startsWith('http')), []);
  console.log('Chrome file entry point passed: sample scan, local-file abstention and recovery, source frames, reopen and recall, captions, exact math, 360 px layout, zero HTTP requests.');
} finally {
  await send('Browser.close', {}, true).catch(() => processHandle.kill());
  for (let i = 0; i < 20 && processHandle.exitCode === null; i++) await delay(50);
  await rm(tmp, {recursive: true, force: true, maxRetries: 3}).catch(() => {});
}
