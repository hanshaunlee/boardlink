import {mkdir, readFile, writeFile} from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const [template, style, detector, math, records, bracket, trace, evidenceFeatureSource, weightSource, evidenceSource, app, sample, codeSample] = await Promise.all([
  read('src/index.html'), read('src/style.css'), read('src/detector.mjs'),
  read('src/math.mjs'), read('src/records.mjs'), read('src/bracket.mjs'), read('src/trace.mjs'), read('src/evidence-features.mjs'), read('src/evidence-weights.mjs'), read('src/evidence.mjs'), read('src/app.mjs'), readFile(new URL('fixtures/Original board exercise.mp4', root)),
  readFile(new URL('fixtures/Original code walkthrough.mp4', root)),
]);
const script = [
  '(() => {\n"use strict";',
  'const SAMPLE_MP4 = ' + JSON.stringify(sample.toString('base64')) + ';',
  'const CODE_MP4 = ' + JSON.stringify(codeSample.toString('base64')) + ';',
  detector.replace(/^export /gm, ''),
  math.replace(/^export /gm, ''),
  records.replace(/^export /gm, ''),
  bracket.replace(/^export /gm, ''),
  ...[trace,evidenceFeatureSource,weightSource,evidenceSource].map(source=>source.replace(/^import .*;\n/gm,'').replace(/^export /gm,'')),
  app.replace(/^import .*;\n/gm, ''),
  '})();',
].join('\n').replace(/<\/script/gi, '<\\/script');
const html = template.replace('/* BOARDLINK_STYLE */', () => style)
  .replace('/* BOARDLINK_SCRIPT */', () => script);
await mkdir(new URL('dist/', root), {recursive: true});
await writeFile(new URL('dist/Boardlink Demo.html', root), html);
