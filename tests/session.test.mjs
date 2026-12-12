// The planning session: drafts, stale results, links, extras and reports, without a page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const stats = require('../stats.js');
const methods = require('../journey/methods.js');
const protocol = require('../journey/protocol.js');
const rcode = require('../journey/rcode.js');
const createSession = require('../src/application/session.js');
const start = (extra = {}) => createSession({ methods, stats, protocol, rcode, version: 'x', disclaimer: 'DISCLAIMER', ...extra });
const queryOf = link => new URLSearchParams(link.split('?')[1]);

test('two sessions do not affect each other', () => {
  const a = start(), b = start();
  a.select('two-sample'); b.select('two-sample');
  a.edit({ effect: '0.8' }); b.edit({ power: '0.9' });
  assert.ok(a.calculate().ok && b.calculate().ok);
  assert.deepEqual([a.state.outcome.summary.total, b.state.outcome.summary.total], [52, 172]);
  a.select('paired'); a.edit({ effect: '0.3' });
  assert.equal(b.activeId, 'two-sample'); assert.equal(b.current(), true); assert.equal(b.stateOf('paired').draft.effect, '0.5');
  assert.equal(a.stateOf('two-sample').draft.effect, '0.8');
  assert.equal(methods['two-sample'].defaults.effect, '0.5');
});

test('an edited input makes the result stale; an extra does not', () => {
  const s = start(); s.select('two-sample');
  assert.equal(s.report(), null); assert.equal(s.current(), false);
  s.calculate(); assert.equal(s.current(), true);
  s.setExtra('dropout', '0.2');
  assert.equal(s.current(), true); assert.equal(s.report().planning().value.enrolLine, 'ENROL 160 (80 + 80) so that about 128 remain after 20% dropout.');
  assert.match(s.report().protocol().value, /160 participants will be enrolled/); assert.match(s.report().text(), /ENROL 160/);
  assert.match(s.link(), /run=1$/);
  s.edit({ effect: '0.6' });
  assert.equal(s.current(), false); assert.equal(s.state.outcome.summary.total, 128); assert.doesNotMatch(s.link(), /run=1/);
  // A refused calculation keeps the old, stale result and says why.
  s.edit({ effect: '0' }); assert.equal(s.calculate().error.field, 'effect');
  assert.equal(s.state.outcome.summary.total, 128); assert.equal(s.current(), false);
});

test('someone else’s link is shown without replacing this device’s draft until it is edited', () => {
  const s = start(); s.select('two-sample'); s.edit({ effect: '0.7', mean1: '111' });
  assert.equal(s.open(queryOf('#arena?v=1&test=two-sample&mode=effect&effect=0.4&run=1')), '');
  assert.equal(s.state.outcome.summary.total, 200); assert.equal(s.state.draft.effect, '0.4');
  assert.equal(s.snapshot().drafts['two-sample'].effect, '0.7');
  // Back to the own draft: values typed in other modes are still there.
  s.open(queryOf('#arena?v=1&test=two-sample&mode=effect&effect=0.7')); assert.equal(s.state.draft.mean1, '111'); assert.equal(s.current(), false);
  s.open(queryOf('#arena?v=1&test=two-sample&mode=effect&effect=0.4')); s.edit({ power: '0.9' });
  assert.equal(s.snapshot().drafts['two-sample'].effect, '0.4');
  assert.match(s.open(queryOf('#arena?v=99&test=two-sample&run=1')), /unsupported version/); assert.equal(s.state.outcome, null);
  assert.match(s.open(queryOf('#arena?v=1&test=two-sample&effect=0&run=1')), /must be between/);
});

test('drafts survive saving and restoring; damaged data falls back to the defaults', () => {
  let saves = 0; const s = start({ changed: () => saves++ });
  s.select('anova'); s.edit({ groups: '4' }); assert.equal(saves, 2);
  const again = start(); again.restore(JSON.parse(JSON.stringify(s.snapshot())));
  assert.deepEqual(again.snapshot(), s.snapshot()); assert.equal(again.activeId, 'anova');
  for (const bad of [null, {}, { activeId: 'toString', drafts: { anova: { mode: 'odd', groups: 7 }, gone: {} } }]) {
    again.restore(bad); assert.deepEqual(again.stateOf('anova').draft, methods.anova.defaults);
  }
});

test('a converted value goes into a mode that uses its field', () => {
  const s = start(); s.select('two-sample'); s.calculate();
  s.place('two-sample', 'sd', '12'); assert.deepEqual([s.state.draft.mode, s.state.draft.sd, s.current()], ['means', '12', false]);
  s.select('gsd-efficacy'); s.edit({ spending: 'hsd' }, 'spending');
  const expected = { ...methods['gsd-efficacy'].defaults, spending: 'hsd' }; methods['gsd-efficacy'].fieldChanged('spending', expected);
  assert.deepEqual(s.state.draft, expected);
});

test('a report that cannot be built leaves the others alone', () => {
  const warnings = [], broken = { ...protocol, text() { throw Error('broken'); } };
  const s = start({ protocol: broken, warn: (...x) => warnings.push(x) }); s.select('two-sample'); s.calculate();
  const r = s.report(); assert.deepEqual(r.protocol(), { ok: false, value: 'Protocol text is not available for this result.' });
  assert.equal(warnings.length, 1); assert.equal(r.rcode().ok, true); assert.equal(r.whatIf().length, 3);
});

test('every method gives a full set of reports from its session', () => {
  const s = start();
  for (const m of Object.values(methods)) for (const mode of m.modes) {
    s.select(m.id); s.edit({ mode: mode.id }); assert.ok(s.calculate().ok, `${m.id}/${mode.id}`);
    const r = s.report(); assert.ok(r.planning().ok && r.protocol().ok && r.rcode().ok, m.id);
    assert.ok(r.curve().some(([n, power]) => n === s.state.outcome.summary.total && power === s.state.outcome.summary.criterion.achieved), m.id);
    assert.ok(r.text().endsWith('DISCLAIMER')); assert.doesNotMatch(r.text(), /undefined|NaN/, m.id);
    assert.ok(Array.isArray(s.advice()));
  }
});
