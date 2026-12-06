import {mkdir, readFile, writeFile} from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const [template, style, detector, math, records, bracket, map, region, trace, evidenceFeatureSource, weightSource, evidenceSource, app, sample, codeSample, elimination, derivatives, cooling] = await Promise.all([
  read('src/index.html'), read('src/style.css'), read('src/detector.mjs'),
  read('src/math.mjs'), read('src/records.mjs'), read('src/bracket.mjs'), read('src/video-map.mjs'), read('src/region-state.mjs'), read('src/trace.mjs'), read('src/evidence-features.mjs'), read('src/evidence-weights.mjs'), read('src/evidence.mjs'), read('src/app.mjs'), readFile(new URL('fixtures/Original board exercise.mp4', root)),
  readFile(new URL('fixtures/Original code walkthrough.mp4', root)),
  readFile(new URL('fixtures/mit-elimination.mp4', root)),
  readFile(new URL('fixtures/mit-derivatives.mp4', root)),
  readFile(new URL('fixtures/mit-cooling.mp4', root)),
]);
const [visualSearch, searchApp, searchVideo, searchImage, preview] = await Promise.all([
  read('src/visual-search.mjs'), read('src/search-app.mjs'),
  ...['mit-visual-search.mp4','mit-query.jpg','search-cover.jpg'].map(name=>readFile(new URL('fixtures/'+name,root)))
]);
const matcher = visualSearch.replace(/^export /gm,'') + '\n' + (await read('src/visual-verifier.mjs')).replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const queryMath=(await read('src/keypoint-search.mjs')).replace(/^export /gm,'')+'\n'+(await read('src/visual-hit.mjs'));
const workerBody=[matcher,queryMath,await read('src/visual-worker.mjs')].join('\n');
const [ocrCore,ocrWorker,ocrEnglish]=await Promise.all([
  read('vendor/ocr/core.wasm.js'),read('vendor/ocr/worker.min.js'),
  readFile(new URL('vendor/ocr/eng.traineddata.gz',root))
]);
const script = [
  '(() => {\n"use strict";',
  'const SAMPLE_MP4 = ' + JSON.stringify(sample.toString('base64')) + ';',
  'const CODE_MP4 = ' + JSON.stringify(codeSample.toString('base64')) + ';',
  'const ELIMINATION_MP4 = ' + JSON.stringify(elimination.toString('base64')) + ';',
  'const DERIVATIVES_MP4 = ' + JSON.stringify(derivatives.toString('base64')) + ';',
  'const COOLING_MP4 = ' + JSON.stringify(cooling.toString('base64')) + ';',
  'const SEARCH_CAPTIONS = '+JSON.stringify(await read('fixtures/mit-visual-search.vtt'))+';',
  'const SEARCH_VIDEO = '+JSON.stringify(searchVideo.toString('base64'))+';',
  'const SEARCH_IMAGE = '+JSON.stringify('data:image/jpeg;base64,'+searchImage.toString('base64'))+';',
  matcher,
  queryMath,
  'const VISUAL_WORKER_SOURCE = '+JSON.stringify(workerBody)+';',
  await read('src/visual-worker-client.mjs'),
  (await read('src/player-frames.mjs')).replace(/^export /gm,''),
  detector.replace(/^export /gm, ''),
  math.replace(/^export /gm, ''),
  records.replace(/^export /gm, ''),
  bracket.replace(/^export /gm, ''),
  map.replace(/^export /gm, ''),
  region.replace(/^export /gm, ''),
  ...[trace,evidenceFeatureSource,weightSource,evidenceSource].map(source=>source.replace(/^import .*;\n/gm,'').replace(/^export /gm,'')),
  app.replace(/^import .*;\n/gm, ''),
  (await read('src/search-range.mjs')).replace(/^export /gm,''),
  (await read('src/sequence.mjs')).replace(/^export /gm,''),
  searchApp,
  await read('src/collection-app.mjs'),
  // Emscripten can decode its embedded binary directly. Avoid even a data URL fetch under the offline CSP.
  'const OCR_WORKER_SOURCE = '+JSON.stringify(ocrCore.replace('if(!pa&&(fa||ha))','if(!pa&&!a.startsWith(Ja)&&(fa||ha))')+'\n'+ocrWorker)+';',
  'const OCR_ENGLISH = '+JSON.stringify(ocrEnglish.toString('base64'))+';',
  (await read('src/screen-text.mjs')).replace(/^export /gm,''),
  await read('src/screen-text-app.mjs'),
  (await read('src/source-evidence.mjs')).replace(/^export /gm,''),
  await read('src/source-evidence-app.mjs'),
  (await read('src/recording-math.mjs')).replace(/^import .*;\n/gm,'').replace(/^export /gm,''),
  await read('src/recording-math-app.mjs'),
  await read('src/local-captions-app.mjs'),
  (await read('src/edit-evidence.mjs')).replace(/^export /gm,''),
  (await read('src/moving-revision.mjs')).replace(/^import .*;\n/gm,'').replace(/^export /gm,''),
  await read('src/edit-evidence-app.mjs'),
  '})();',
].join('\n').replace(/<\/script/gi, '<\\/script');
const html = template.replace('/* DISCOVERY_PREVIEW */','data:image/jpeg;base64,'+preview.toString('base64')).replace('/* BOARDLINK_STYLE */', () => style)
  .replace('/* BOARDLINK_SCRIPT */', () => script);
await mkdir(new URL('dist/', root), {recursive: true});
const ocrNotices=await Promise.all([read('vendor/ocr/LICENSE'),read('vendor/ocr/worker.LICENSE.txt')]);
await writeFile(new URL('dist/index.html', root), html + '\n<!-- Tesseract.js 6.0.1, Tesseract.js-core 6.0.0 and English training data 1.0.0\n' + ocrNotices.join('\n') + '\n-->\n');
