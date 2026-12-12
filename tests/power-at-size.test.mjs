// "Which power at this size?" for every method.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const stats = require('../stats.js');
const methods = require('../journey/methods.js');
const { calculate, givenSize } = require('../src/application/calculate.js');
const ask = (id, change = {}, objective = givenSize) => calculate({ method: id, objective, inputs: { ...methods[id].defaults, ...change } }, { methods, stats });
const fieldsOf = (m, r) => m.sizes.length === 2 ? { n1: String(r.n), n2: String(r.n2) } : { n: String(r.n) };

test('every method and mode gives, at the planned size, the power it was planned with', () => {
  for (const m of Object.values(methods)) for (const { id: mode } of m.modes) for (const change of [{ mode }, { mode, power: '0.9', ...('ratio' in m.defaults ? { ratio: '2' } : {}) }]) {
    const label = `${m.id}/${mode}`, planned = ask(m.id, change, 'size-for-power').record;
    const answer = ask(m.id, { ...change, ...fieldsOf(m, planned.result) }); assert.ok(answer.ok, `${label}: ${answer.error?.message}`);
    const { record } = answer;
    assert.equal(record.result.power, planned.result.power, label); assert.deepEqual(record.summary.groups, planned.summary.groups, label);
    assert.equal(record.summary.total, planned.summary.total, label); assert.equal(record.summary.criterion.target, undefined, label);
  }
});

test('leftovers in fields that are not asked for never matter', () => {
  for (const m of Object.values(methods)) for (const { id: mode } of m.modes) {
    const asked = m.tuningFor(givenSize, { ...m.defaults, mode }), junk = { ...(asked.includes('power') ? {} : { power: 'x' }), ...(asked.includes('ratio') ? {} : { ratio: '' }) };
    assert.deepEqual(ask(m.id, { mode, ...junk }).record?.result, ask(m.id, { mode }).record.result, `${m.id}/${mode}`);
  }
});

test('a size that cannot work is refused at its field', () => {
  const refused = (id, change) => { const { error } = ask(id, change); assert.ok(error && !error.cause, `${id} ${JSON.stringify(change)}`); return error.field; };
  for (const m of Object.values(methods)) for (const { id } of m.sizes) for (const bad of ['', '0', '-5', '20.5', '1e9', 'x']) assert.equal(refused(m.id, { [id]: bad }), id, `${m.id} ${id}=${bad}`);
  assert.equal(refused('two-sample', { n1: '999999', n2: '999999' }), 'n1'); assert.equal(refused('regression', { n: '4' }), 'n');
  assert.equal(refused('vaccine-efficacy', { n: '5' }), 'n'); assert.equal(refused('gsd-efficacy', { n: '201' }), 'n');
  assert.equal(ask('gsd-efficacy', { n: '10', t1: '0.9', t2: '0.95' }).error.code, 'infeasible');
  assert.equal(refused('two-sample', { effect: '' }), 'effect');
});

test('group sequential: boundaries stay as planned, stopping and expected size follow the entered size', () => {
  const at = (id, change) => ask(id, change).record.result;
  const planned = ask('gsd-futility', {}, 'size-for-power').record.result, same = at('gsd-futility', { n: String(planned.total) }), small = at('gsd-futility', { n: '120' });
  assert.deepEqual(small.design.efficacy, planned.design.efficacy); assert.deepEqual(small.design.futility, planned.design.futility); assert.deepEqual(small.design.stopH0, planned.design.stopH0);
  same.design.stopH1.forEach((x, k) => assert.ok(Math.abs(x - planned.design.stopH1[k]) < .002));
  assert.ok(Math.abs(small.design.betaSpent.at(-1) - (1 - small.power)) < 1e-6);
  // R: gsDesign 3.11.0, tests/reference/generate-sequential-at-size.R
  for (const [r, power, expected] of [[() => at('gsd-futility', { n: '120' }), .749230354, 93.8497532], [() => at('gsd-futility', { n: '300' }), .985763249, 189.662627], [() => at('gsd-efficacy', { n: '90' }), .650600858, 79.1228168]]) { assert.ok(Math.abs(r().power - power) < 1e-6, `${r().power}`); assert.ok(Math.abs(r().design.expectedH1 * r().total - expected) < 1e-3, `${r().design.expectedH1 * r().total}`); }
  // Without futility the planned power plays no part.
  assert.equal(at('gsd-efficacy', { power: '0.8' }).power, at('gsd-efficacy', { power: '0.95' }).power);
  // A tiny effect is no reason to refuse: the size is given.
  assert.ok(ask('gsd-efficacy', { effect: '0.001' }).record.result.power < .03);
});
