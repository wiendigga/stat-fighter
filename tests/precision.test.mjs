// Sample size for a target half width. Independent values: tests/reference/generate-precision.R.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const x = require('../src/engine/intervals.js');
const fixture = name => {
  const lines = readFileSync(new URL(`./reference/${name}.csv`, import.meta.url), 'utf8').trim().split('\n'), keys = lines.shift().split(',');
  return lines.map(line => Object.fromEntries(line.split(',').map((v, i) => [keys[i], v === 'NA' ? null : Number.isNaN(Number(v)) ? v : Number(v)])));
};
const close = (a, b, label, eps = 2e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${label}: ${a} vs ${b}`);

test('means: R finds the same smallest size and half width, trying every size', () => {
  const rows = fixture('precision-means'); assert.ok(rows.length > 300);
  for (const r of rows) {
    const p = { design: r.design, sd: 1, sd2: r.sd2, confidence: r.conf, assurance: r.assurance, target: r.target, ratio: r.ratio }, out = x.meanPrecisionSize(p), label = JSON.stringify(r);
    assert.deepEqual([out.n, out.n2], [r.n, r.n2], label); close(out.halfWidth, r.half, label);
    if (r.previous !== null) { const n = r.n - 1; close(x.meanPrecision({ ...p, n, n2: r.design === 'one' ? 0 : Math.max(2, Math.round(n * r.ratio)) }).halfWidth, r.previous, label); }
    if (r.assurance !== null) assert.ok(out.probability >= r.assurance - 1e-9, label);
  }
});

test('proportions: R finds the same smallest size and expected half width, trying every size', () => {
  const rows = fixture('precision-proportions'); assert.ok(rows.length > 100);
  for (const r of rows) {
    const label = JSON.stringify(r), two = r.method === 'newcombe', p = { method: r.method, p: r.p1, p1: r.p1, p2: r.p2, confidence: r.conf, target: r.target };
    const out = (two ? x.differencePrecisionSize : x.proportionPrecisionSize)(p);
    assert.equal(out.n, r.n, label); close(out.halfWidth, r.half, label, 1e-8);
    if (r.previous !== null) close((two ? x.differencePrecisionAt : x.proportionPrecisionAt)({ ...p, n: r.n - 1 }).halfWidth, r.previous, label, 1e-8);
  }
});

test('large sizes are fast, and an interval that is too narrow is refused', () => {
  const t = performance.now();
  for (const assurance of [null, .8]) for (const design of ['one', 'pooled', 'welch']) {
    const out = x.meanPrecisionSize({ design, sd: 1, sd2: 2, confidence: .95, assurance, target: .008, ratio: 1 }); assert.ok(out.halfWidth <= .008 + 1e-12 && out.total > 5e4);
  }
  for (const method of ['wilson', 'clopper-pearson']) assert.ok(x.proportionPrecisionSize({ method, p: .5, confidence: .95, target: .001 }).n > 9e5);
  assert.ok(x.differencePrecisionSize({ p1: .5, p2: .4, confidence: .95, target: .002 }).n > 4e5);
  assert.ok(performance.now() - t < 20000, `${performance.now() - t} ms`);
  assert.throws(() => x.meanPrecisionSize({ design: 'one', sd: 1, confidence: .95, assurance: .8, target: .0001 }), { code: 'unattainable', message: /this narrow/ });
  assert.throws(() => x.proportionPrecisionSize({ method: 'wilson', p: .5, confidence: .95, target: .0005 }), { code: 'unattainable' });
});
