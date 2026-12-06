import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startCompanion} from '../companion/server.mjs';

const {origin,close}=await startCompanion();
try {
  const page=await fetch(origin);
  assert.equal(page.headers.get('cache-control'),'no-store');
  assert.equal(page.headers.get('x-frame-options'),'DENY');
  const html=await page.text();
  const token=html.match(/id="localSession" name="boardlink-local-session" content="([a-f\d]{48})"/)?.[1];
  assert.ok(token);
  assert.match(html,/connect-src 'self'/);
  assert.doesNotMatch(html,/connect-src (?:\*|https:)/);
  const file=await readFile(new URL('../fixtures/mit-visual-search.mp4',import.meta.url));
  const headers={Origin:origin,'X-BoardLink-Session':token};
  const external=await fetch(origin+'/api/captions',{method:'POST',headers:{...headers,Origin:'https://example.invalid'},body:file});
  assert.equal(external.status,403);
  const unauthorized=await fetch(origin+'/api/captions',{method:'POST',headers:{Origin:origin},body:file});
  assert.equal(unauthorized.status,403);

  const response=await fetch(origin+'/api/captions',{method:'POST',headers,body:file});
  const data=await response.json();
  assert.equal(response.status,200,JSON.stringify(data));
  assert.match(data.captions,/second pivot/i);
  assert.match(data.captions,/appropriate multiplier/i);
  assert.match(data.captions,/00:00:\d\d,\d{3} --> 00:00:\d\d,\d{3}/);

  const bad=await fetch(origin+'/api/captions',{method:'POST',headers,body:'ordinary text'});
  assert.equal(bad.status,422);
  console.log(JSON.stringify({elapsedMs:data.elapsedMs,cues:data.captions.split('\n\n').length}));
} finally {await close();}
