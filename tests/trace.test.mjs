import {test} from 'node:test';
import assert from 'node:assert/strict';
import {traceReference, traceFrame, tracePixels, appearanceBracket} from '../src/trace.mjs';

const width = 160, height = 110;
const box = [.45,.41,.69,.67];

function scene({time = 0, moved = false, dark = false, event = 'edit', seed = 0}) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const pan = moved && time < 7 ? (-1) ** seed * (4 + seed % 5) : 0;
  const dy = moved && time < 7 ? (seed % 3) - 1 : 0;
  const zoom = moved && time < 7 ? 0.92 + .03 * (seed % 3) : 1;
  const bg = dark ? [38,52,46] : [233,217,147];
  const ink = dark ? [220,225,210] : [88,36,80];
  const color = (x,y,source) => {
    const r = Math.floor(x), s = Math.floor(y);
    const fixed = ((r % 19 === 2 || r % 19 === 3) && (s % 27 > 4 && s % 27 < 24))
      || (s % 17 === 3 && r % 25 > 2 && r % 25 < 15);
    const target = r < 108 && r > 76 && s > 50 && s < 68;
    if (target) {
      const line = (s >= 56 && s <= 59) || (r >= 87 && r <= 90 && s < 65);
      if (line && (event !== 'edit' || time >= 6)) return ink;
      if (event === 'edit' && time >= 5.5 && time < 7) return dark ? [138,107,92] : [128,91,72];
      if (event === 'point' && time >= 5 && time < 7) return dark ? [147,123,101] : [136,102,77];
      return source;
    }
    if (event === 'cut' && time < 7) return ((r % 13) > 8) ^ ((s % 13) > 8) ? [218,32,59] : [32,47,129];
    return fixed ? ink : source;
  };
  for (let y=0, out=0; y<height; y++) {
    for (let x=0; x<width; x++,out+=4) {
      const u = 91 + (x-91-pan)/zoom, v = 59 + (y-59-dy)/zoom;
      const [r,g,b] = color(u,v,bg);
      rgba[out]=r; rgba[out+1]=g; rgba[out+2]=b; rgba[out+3]=255;
    }
  }
  return tracePixels(rgba,width,height,time);
}

function run(options, register = true) {
  const reference = traceReference(scene({...options,time:11}),box);
  assert.ok(reference);
  const rows = Array.from({length:23},(_,i)=>traceFrame(reference,scene({...options,time:i/2}),{register}));
  return {rows,hit:appearanceBracket(rows)};
}

test('pinned appearance bridges obscured frames while keeping a bounded timestamp interval', () => {
  const {rows,hit} = run({dark:false});
  assert.ok(hit, 'expected a visible before/after pair');
  assert.ok(hit.before <= 6 && hit.after >= 6);
  assert.ok(rows.filter(row=>row.time >= 5.5 && row.time < 7).every(row=>row.state==='occluded'));
});

test('finds an edit on a dark surface with camera motion and a hand in the way', () => {
  const {rows,hit} = run({moved:true,dark:true,seed:2});
  assert.ok(hit, 'expected a change despite drift and a hand');
  assert.ok(hit.before <= 6 && hit.after >= 6);
  assert.equal(rows.at(-1).state,'matches');
});

for (const event of ['point','cut','already']) {
  test('declines a no-edit control: ' + event, () => {
    assert.equal(run({event,dark:true}).hit,null);
  });
}

test('requires two observations on both sides and does not cross an unaligned shot', () => {
  const classify = (...states) => appearanceBracket(states.map((state,i)=>({state,time:i/2})));
  assert.equal(classify('earlier','earlier','unaligned','matches','matches'),null);
  assert.equal(classify('earlier','matches','occluded'),null);
  assert.deepEqual(classify('earlier','earlier','occluded','matches','occluded','matches'),
    {before:.5,after:1.5,gap:1,earlierShift:[0,0,1],laterShift:[0,0,1]});
});

test('trace guardrails on ten generated lighting and motion combinations', () => {
  let registered = 0, unchangedGeometry = 0;
  for (let seed=0;seed<10;seed++) {
    const options={moved:true,dark:seed%2===0,seed};
    for (const enabled of [true,false]) {
      const hit=run(options,enabled).hit;
      if (!hit) continue;
      assert.ok(hit.before<=6 && hit.after>=6);
      if (enabled) registered++;
      else unchangedGeometry++;
    }
  }
  assert.equal(registered,10);
  assert.equal(unchangedGeometry,10);
});

