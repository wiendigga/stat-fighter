// The two-sample method on its own: neither stats.js nor any other method is loaded. Independent
// values: tests/reference/two-sample.csv and welch.csv (see tests/reference/README.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const tTest = require('../../src/engine/t-test.js');
const welch = require('../../src/methods/two-sample/welch.js');
const { createRegistry } = require('../../src/methods/registry.js');
const createSession = require('../../src/application/session.js');
const protocol = require('../../journey/protocol.js');
const rcode = require('../../journey/rcode.js');
const { methods, register } = createRegistry();
const method = register(require('../../src/methods/two-sample/method.js'));

const fixture = name => {
  const lines = readFileSync(new URL(`../reference/${name}.csv`, import.meta.url), 'utf8').trim().split('\n');
  const keys = lines.shift().split(',');
  return lines.map(line => Object.fromEntries(line.split(',').map((value, i) => [keys[i], value === '' ? null : Number.isNaN(Number(value)) ? value : Number(value)])));
};
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 2e-9, `${label}: ${actual} vs ${expected}`);
const second = (n, ratio) => Math.max(2, Math.round(n * ratio));
const plan = change => { const p = method.normalize({ ...method.defaults, ...change }); return { p, r: method.solve(null, p) }; };

test('nothing else is loaded', () => {
  assert.deepEqual(Object.keys(methods), ['two-sample']);
  assert.ok(!Object.keys(require.cache).some(file => /[\\/](stats|methods)\.js$/.test(file)));
});
test('it plans, shares and reports in a session of its own', () => {
  const s = createSession({ methods, stats: { version: 'test' }, protocol, rcode, version: 'x', disclaimer: 'DISCLAIMER' });
  for (const { id } of method.modes) {
    s.edit({ mode: id }); const { record } = s.calculate(), r = s.report();
    assert.equal(record.summary.total, 128); assert.ok(record.summary.criterion.achieved >= .8);
    assert.ok(r.protocol().ok && r.rcode().ok && r.curve().length > 5 && r.whatIf().every(x => x.total)); assert.doesNotMatch(r.text() + r.protocol().value + r.rcode().verify, /undefined|NaN/);
    assert.match(r.protocol().value, id === 'welch' ? /Welch’s unequal-variance/ : /pooled variance/);
    assert.equal(r.rcode().packages[0], id === 'welch' ? 'MESS' : 'pwr');
  }
});

// ---- Inputs and the pooled test ----
const base = { ...method.defaults };
test('equivalent effect and means modes give identical canonical inputs and results', () => {
  const a = method.normalize(base), b = method.normalize({ ...base, mode: 'means' });
  assert.deepEqual(a, b);
  assert.deepEqual(tTest.sampleSize('two-sample', a), tTest.sampleSize('two-sample', b));
  assert.equal(tTest.sampleSize('two-sample', b).total, 128);
});
test('means conversion preserves sign, unit scaling and inactive mode draft', () => {
  const raw = { ...base, mode: 'means', mean1: '10', mean2: '20', sd: '20', alternative: 'less', effect: '3' };
  const copy = { ...raw };
  assert.equal(method.normalize(raw).effect, -0.5);
  assert.deepEqual(raw, copy);
  assert.equal(method.normalize({ ...raw, mean1: '100', mean2: '200', sd: '200' }).effect, -0.5);
  assert.equal(method.normalize({ ...raw, mode: 'effect', alternative: 'greater' }).effect, 3);
});
test('reject empty fields, invalid SD, overflow, missing modes and sign mismatch', () => {
  for (const change of [{ effect: '' }, { alpha: '' }, { power: '1' }, { ratio: '0' }, { alternative: 'less' }, { mode: 'unknown' }, { mode: 'means', sd: '0' }, { mode: 'means', mean1: '' }, { mode: 'means', mean1: '1e308', mean2: '-1e308' }]) {
    assert.throws(() => method.normalize({ ...base, ...change }), RangeError);
  }
});
for (const [index, v] of fixture('two-sample').entries()) {
  test(`independent R allocation and predecessor ${index + 1}`, () => {
    const parameters = { effect: v.effect, alpha: v.alpha, power: v.target, ratio: v.ratio, alternative: v.alternative };
    const result = tTest.sampleSize('two-sample', parameters);
    assert.deepEqual([result.n, result.n2], [v.n, v.n2]);
    assert.ok(Math.abs(result.power - v.achieved) < 2e-9);
    const fixed = tTest.tPowerAt('two-sample', { ...parameters, n: v.n, n2: v.n2 });
    assert.equal(result.power, fixed.power);
    assert.ok(fixed.power >= v.target);
    if (v.previous !== null) {
      const n = v.n - 1;
      const preceding = tTest.tPowerAt('two-sample', { ...parameters, n, n2: Math.max(2, Math.round(n * v.ratio)) });
      assert.ok(Math.abs(preceding.power - v.previous) < 2e-9);
      assert.ok(preceding.power < v.target);
    } else assert.equal(v.n, 2);
  });
}
test('fixed-N two-sided symmetry and paired / one-sample consistency', () => {
  const p = { ...method.normalize(base), n: 34, n2: 34 };
  assert.equal(tTest.tPowerAt('two-sample', p).power, tTest.tPowerAt('two-sample', { ...p, effect: -p.effect }).power);
  assert.deepEqual(tTest.tPowerAt('paired', p), tTest.tPowerAt('one-sample', p));
  assert.throws(() => tTest.tPowerAt('two-sample', { ...p, n: 1 }), RangeError);
});

// ---- Welch ----
for (const [i, r] of fixture('welch').entries()) {
  test(`R Welch reference ${i + 1}: δ/SD₁ ${r.effect}, SD₂/SD₁ ${r.sdRatio}, ratio ${r.ratio}`, () => {
    const p = { effect: r.effect, sdRatio: r.sdRatio, ratio: r.ratio, alpha: r.alpha, power: r.target, alternative: r.alternative };
    const out = welch.welchSampleSize(p);
    assert.deepEqual([out.n, out.n2, out.total], [r.n, r.n2, r.total]);
    close(out.power, r.achieved, 'achieved');
    if (r.previous !== null) { const n = r.n - 1, prev = welch.welchPowerAt({ ...p, n, n2: second(n, r.ratio) }); close(prev.power, r.previous, 'previous'); assert.ok(prev.power < r.target); }
    else assert.equal(r.n, 2);
  });
}
test('Welch with equal SDs and equal groups reproduces the pooled t-test', () => {
  const pooled = tTest.sampleSize('two-sample', { effect: .5, alpha: .05, power: .8, ratio: 1, alternative: 'two-sided' });
  const unequal = welch.welchSampleSize({ effect: .5, sdRatio: 1, alpha: .05, power: .8, ratio: 1, alternative: 'two-sided' });
  assert.equal(unequal.total, pooled.total); close(unequal.power, pooled.power, 'power');
});

test('Welch: 13 + 3 is found although power dips below the target again at 15 + 3 (18 + 4 was reported)', () => {
  const { r, p } = plan({ mode: 'welch', mean1: '11', mean2: '0', sd1: '4', sd2: '4', ratio: '0.2' });
  assert.deepEqual([r.n, r.n2, r.total], [13, 3, 16]);
  assert.ok(Math.abs(r.power - .806475816) < 1e-8);
  assert.ok(method.powerAt(null, p, 15).power < .8);
});

test('Welch: no earlier allocation reaches the target (full enumeration)', () => {
  let checked = 0;
  for (const ratio of [.1, .2, .33, .5, .75, 1, 2, 5]) for (const effect of [.8, 1.7, 2.6, 3.7, 4.7]) for (const sdRatio of [.4, 1, 1.8]) for (const [alternative, alpha, power] of [['two-sided', .05, .9], ['greater', .0001, .8], ['greater', .2, .5]]) {
    const p = { effect, sdRatio, ratio, alpha, power, alternative }, out = welch.welchSampleSize(p);
    assert.ok(out.power >= power);
    for (let n = 2; n < out.n; n++) assert.ok(welch.welchPowerAt({ ...p, n, n2: Math.max(2, Math.round(n * ratio)) }).power < power, `${JSON.stringify(p)}: ${n} before ${out.n}`);
    checked++;
  }
  assert.equal(checked, 360);
});

test('Welch near the size limit stays fast, and an unattainable target is refused', () => {
  const p = { effect: .006, sdRatio: 1, ratio: 1, alpha: .05, power: .8, alternative: 'two-sided' };
  const start = performance.now(), out = welch.welchSampleSize(p);
  assert.ok(out.total > 800000 && out.power >= .8); assert.ok(performance.now() - start < 5000);
  assert.throws(() => welch.welchSampleSize({ ...p, effect: .001 }), { name: 'RangeError', code: 'unattainable' });
});
