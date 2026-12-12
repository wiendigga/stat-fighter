// Calculation integrity: designs that used to be reported wrongly, and the gate that stops a failed
// calculation from becoming a result. Independent values: tests/reference/generate-arcade.R and
// generate-sequential.R.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const stats = require('../stats.js');
const methods = require('../journey/methods.js');
const rcode = require('../journey/rcode.js');
const protocol = require('../journey/protocol.js');

const plan = (id, change = {}, engine = stats) => {
  const m = methods[id], raw = { ...m.defaults, ...change }, p = m.normalize(raw);
  return { m, raw, p, r: m.solve(engine, p, id) };
};
const failsWith = (code, pattern) => error => { assert.ok(error instanceof RangeError); assert.equal(error.code, code); if (pattern) assert.match(error.message, pattern); return true; };

test('vaccine: an answer whose stability window is incomplete is never reported (19,999 was)', () => {
  const { r, p, m } = plan('vaccine-efficacy', { ve: '0.332' });
  assert.deepEqual([r.first, r.total], [19923, 20061]);
  assert.ok(m.powerAt(stats, p, 20001).power < .9);
  for (let n = r.total; n <= r.total + 100; n++) assert.ok(m.powerAt(stats, p, n).power >= .9, String(n));
  assert.ok(m.powerAt(stats, p, r.total - 1).power < .9);
});

test('vaccine: the 50,000-case limit is enforced and named', () => {
  assert.equal(stats.caseLimit, 50000);
  assert.throws(() => plan('vaccine-efficacy', { ve: '0.32' }), failsWith('unattainable', /50,000/));
  assert.throws(() => stats.vaccinePowerAt({ ve: .6, ve0: .3, ratio: 1, alpha: .025, n: 50001 }), RangeError);
  // Reference: R pbinom/qbinom.
  const x = stats.vaccinePowerAt({ ve: .332, ve0: .3, ratio: 1, alpha: .025, n: 50000 });
  assert.equal(x.critical, 20372); assert.ok(Math.abs(x.power - .999259013655864) < 1e-11);
});

test('window search: exact completion at the limit, one size short, and a last-minute dip', () => {
  const from = start => n => ({ n, power: n >= start ? .9 : .5 });
  assert.equal(stats.scanSampleSize(.8, 40, from(30), 1, 10).stable.n, 30);
  assert.throws(() => stats.scanSampleSize(.8, 40, from(31), 1, 10), failsWith('incomplete-check', /31.*limit of 40/));
  assert.throws(() => stats.scanSampleSize(.8, 40, n => ({ n, power: n >= 30 && n < 40 ? .9 : .5 }), 1, 10), failsWith('incomplete-check'));
  assert.throws(() => stats.scanSampleSize(.8, 40, from(99), 1, 10), failsWith('unattainable'));
});

const towel = { effect: '0.5', looks: '3', t1: '0.05', t2: '0.1', alpha: '0.2', power: '0.5', spending: 'obf', futilitySpending: 'hsd', futilityParameter: '40' };
test('Towel: extreme futility spending reaches its target power (102 with power 0.4958 was reported)', () => {
  const { r } = plan('gsd-futility', towel);
  assert.equal(r.total, 116); assert.ok(r.power >= .5); assert.deepEqual(r.looks, [6, 12, 116]);
});

test('Bell and Towel: designs whose looks coincide after rounding are refused (looks 1, 2, 2 were reported)', () => {
  for (const id of ['gsd-efficacy', 'gsd-futility']) {
    assert.throws(() => plan(id, { effect: '5' }), failsWith('infeasible', /too small for 3 separate looks.*1, 2, 2/), id);
    assert.throws(() => plan(id, { mode: 'fixed', fixedSize: '2' }), failsWith('infeasible'), id);
    assert.throws(() => plan(id, { mode: 'hazard', hazardRatio: '0.1', t1: '0.05', t2: '0.1' }), failsWith('infeasible'), id);
  }
});

test('sequential designs across a broad grid are valid or refused with a reason', () => {
  const codes = new Set();
  for (const t of [[.05, 1], [.05, .1, 1], [.9, .95, 1]]) for (const [f, fp] of [['obf', 0], ['power', .1], ['hsd', -40], ['hsd', 40]]) for (const futility of [false, true]) for (const [alpha, power] of [[.0001, .999], [.2, .5]]) for (const fixedSize of [10, 400]) {
    const label = JSON.stringify([t, f, fp, futility, alpha, power, fixedSize]);
    try {
      const r = stats.sequentialSampleSize({ fractions: t, alpha, power, spending: f, spendingParameter: fp, futility, futilitySpending: f, futilityParameter: fp, fixedSize });
      assert.ok(r.power >= power - 1e-9, `${label}: power ${r.power}`);
      assert.ok(r.looks.every((n, k) => Number.isInteger(n) && n > (k ? r.looks[k - 1] : 0)) && r.looks.at(-1) === r.total, label);
      assert.ok(Math.abs(r.design.stopH1.reduce((a, b) => a + b) - 1) < 1e-9, label);
    } catch (error) { assert.ok(['infeasible', 'numerical', 'unattainable'].includes(error.code), `${label}: ${error.message}`); codes.add(error.code); }
  }
  assert.ok(codes.has('infeasible'));
});

test('the gate refuses every kind of bad result, whichever method produced it', () => {
  const fake = result => ({ ...stats, ancovaSampleSize: () => result });
  const good = { n: 64, n2: 64, total: 128, power: .8 };
  assert.equal(plan('ancova', {}, fake(good)).r, good);
  for (const [change, code] of [[{ power: NaN }, 'numerical'], [{ power: 1.2 }, 'numerical'], [{ power: .7999 }, 'below-target'], [{ n: 64.5 }, 'numerical'], [{ total: Infinity }, 'numerical'], [{ total: 127 }, 'numerical']])
    assert.throws(() => plan('ancova', {}, fake({ ...good, ...change })), failsWith(code), JSON.stringify(change));
  assert.throws(() => plan('ancova', {}, fake(undefined)), failsWith('numerical'));
  const looks = { ...stats, sequentialSampleSize: () => ({ n: 10, total: 10, power: .95, looks: [5, 5, 10] }) };
  assert.throws(() => plan('gsd-efficacy', {}, looks), failsWith('infeasible'));
});

test('receipts and tables hold no NaN, undefined or Infinity in any mode', () => {
  for (const [id, m] of Object.entries(methods)) for (const mode of m.modes) {
    const { raw, p, r } = plan(id, { mode: mode.id });
    const text = JSON.stringify([m.receipt(raw, p, r).map(row => row.map(String)), (m.resultTables?.(raw, p, r, stats) ?? []).map(t => t.rows.map(row => row.map(String)))]);
    assert.doesNotMatch(text, /NaN|undefined|Infinity/, `${id}/${mode.id}`);
  }
  const { m, raw, p, r } = plan('vaccine-efficacy', { ratio: '2' }), labels = m.receipt(raw, p, r).map(([label]) => label);
  assert.ok(labels.includes('Planned allocation · vaccine : placebo') && !labels.some(x => x.startsWith('Actual')));
});

test('an invalid planning step leaves the result alone and is dropped from protocol and R code alike', () => {
  for (const [id, base, changes] of [
    ['vaccine-efficacy', {}, [{ attackRate: '' }, { attackRate: '0' }, { attackRate: '1e-300' }, { nonEvaluable: '0.95' }]],
    ['log-rank', {}, [{ controlMedian: '' }, { loss: '1' }, { accrual: '0', followUp: '0' }]],
    ['gsd-efficacy', { mode: 'hazard' }, [{ controlMedian: '0' }, { loss: '' }]],
  ]) {
    const expected = plan(id, base).r.total;
    for (const change of changes) {
      const { m, raw, p, r } = plan(id, { ...base, ...change }), label = `${id} ${JSON.stringify(change)}`;
      assert.equal(r.total, expected, label);
      const { enrolment } = m.details(raw, p, r);
      assert.ok(enrolment.problem && enrolment.participants === undefined, label);
      const s = rcode.snippets(m, raw, p, r);
      assert.doesNotMatch(s.verify, /sf_enrol|NaN|undefined/, label);
      assert.doesNotMatch(protocol.text(m, raw, p, r, { version: 'x', engine: 'x', disclaimer: '' }), /NaN|undefined|Infinity|approximately/, label);
    }
  }
});

test('R code: Welch swaps groups for ratios below one; status never claims the user’s inputs were checked', () => {
  const { m, raw, p, r } = plan('two-sample', { mode: 'welch', ratio: '0.5' });
  assert.match(rcode.snippets(m, raw, p, r).verify, /ratio = 1 \/ ratio/);
  for (const [id, method] of Object.entries(methods)) {
    const x = plan(id), s = rcode.snippets(method, x.raw, x.p, x.r);
    if (s.check !== 'formula') assert.match(s.status, /test cases.*Your own inputs are checked when you run the code/, id);
  }
});
