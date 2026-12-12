// Several parameter values: independent calculations around one result.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const stats = require('../stats.js');
const methods = require('../journey/methods.js');
const protocol = require('../journey/protocol.js');
const rcode = require('../journey/rcode.js');
const createSession = require('../src/application/session.js');
const { parseValues } = require('../src/application/scenarios.js');
const start = (own = methods) => createSession({ methods: own, stats, protocol, rcode, version: 'x', disclaimer: '' });
const begin = (id, change = {}, objective) => { const s = start(); s.select(id); if (objective) s.ask(objective); s.edit(change); assert.ok(s.calculate().ok); return s; };
const run = answer => { assert.ok(answer.ok, answer.error?.message); while (answer.table.step()); return answer.table; };

test('values: lists, ranges, decimal commas with semicolons, and no guessing', () => {
  assert.deepEqual(parseValues('12, 8 10, 8', 12), [8, 10, 12]); assert.deepEqual(parseValues('8,10,12', 12), [8, 10, 12]); assert.deepEqual(parseValues('8, 10,12', 12), [8, 10, 12]);
  assert.deepEqual(parseValues('0,4; 0,5', 12), [.4, .5]); assert.deepEqual(parseValues('8 to 14 by 2', 12), [8, 10, 12, 14]);
  assert.deepEqual(parseValues('0.1 to 0.5 by 0.1', 12), [.1, .2, .3, .4, .5]); assert.deepEqual(parseValues('-1 TO 1 by 1', 12), [-1, 0, 1]);
  for (const bad of ['', ' ', 'x', '8, y', '5 to 1 by 1', '1 to 5 by 0', '1 to 9 by x', '0,4 0,5', '0,4, 0,5', '0,5', '1 to 100 by 1', '1 2 3 4 5 6 7 8 9 10 11 12 13', '1e999', ', ,']) assert.throws(() => parseValues(bad, 12), RangeError, bad);
});

test('varying the SD keeps the difference in units; each value equals its own calculation', () => {
  const s = begin('two-sample', { mode: 'means' }), table = run(s.vary({ id: 'sd', text: '8, 10, 12' }, { id: 'power', text: '0.8 0.9' }));
  assert.deepEqual(table.cells.map(c => c.summary.total), [84, 110, 128, 172, 184, 246]);
  assert.deepEqual(table.cells.map(c => c.record.parameters.effect), [.625, .625, .5, .5, 5 / 12, 5 / 12]);
  assert.deepEqual(table.cells.filter(c => c.current).map(c => c.values), [[10, .8]]); assert.equal(table.at(2, 1).summary.total, 246);
  for (const cell of table.cells) { const own = start(); own.select('two-sample'); own.edit(cell.inputs); assert.deepEqual(own.calculate().record, cell.record); }
  assert.equal(s.state.outcome.summary.total, 128); assert.equal(s.state.draft.sd, '10'); assert.equal(s.current(), true);
});

test('a value that cannot work leaves the others alone', () => {
  const table = run(begin('two-sample', { mode: 'means' }).vary({ id: 'sd', text: '0, 10, 1e9' }));
  assert.deepEqual(table.cells.map(c => c.summary?.total), [undefined, 128, undefined]);
  assert.match(table.cells[0].error, /greater than zero/); assert.match(table.cells[2].error, /between/);
});

test('settings that make no sense are refused at their field', () => {
  const s = begin('two-sample'), field = (...args) => { const answer = s.vary(...args); assert.equal(answer.ok, false); return answer.error.field; };
  assert.equal(field({ id: 'sd', text: '1 2' }), 'first');   // not an input of this mode
  assert.equal(field({ id: 'effect', text: '' }), 'first'); assert.equal(field({ id: 'effect', text: '.4' }, { id: 'effect', text: '.5' }), 'second');
  assert.equal(field({ id: 'effect', text: '.4' }, { id: 'power', text: '.6 .7 .8 .9 .95 .99' }), 'second'); assert.equal(field({ id: '', text: '' }), 'first');
  s.edit({ effect: '0.6' }); assert.match(s.vary({ id: 'effect', text: '.4' }).error.message, /Calculate first/);
  assert.ok(!begin('anova', { mode: 'means' }).variable().some(x => x.id === 'groups')); assert.ok(begin('anova').variable().some(x => x.id === 'groups'));
  assert.ok(!begin('gsd-efficacy').variable().some(x => ['looks', 'spending', 'alternative', 'mode'].includes(x.id)));
});

test('every method, mode and question offers values that work and include the current one', () => {
  for (const m of Object.values(methods)) for (const objective of Object.keys(m.objectives)) for (const { id: mode } of m.modesFor(objective)) {
    const label = `${m.id}/${mode}/${objective}`, s = begin(m.id, { mode }, objective), first = s.preferred();
    const table = run(s.vary({ id: first, text: s.suggest(first) })), here = table.cells.filter(c => c.current);
    assert.equal(here.length, 1, label); assert.deepEqual(here[0].summary, s.state.outcome.summary, label);
    assert.ok(table.cells.filter(c => c.summary).length >= 3, `${label}: ${s.suggest(first)}`);
    for (const { id } of s.variable()) assert.ok(parseValues(s.suggest(id), 12).length >= 1, `${label}: ${id}`);
    assert.doesNotMatch(table.csv(), /undefined|NaN|null/, label);
  }
});

test('CSV: one line per combination with all its inputs', () => {
  const table = run(begin('two-sample', { mode: 'means' }).vary({ id: 'sd', text: '0, 10' })), lines = table.csv().split('\n');
  assert.equal(lines[0], 'Method,Input mode,Group 1 mean,Group 2 mean,Common SD,Alpha · α,Target power,Allocation · n₂ / n₁,Alternative,Total (participants),Group 1 (participants),Group 2 (participants),Achieved power,Problem');
  assert.equal(lines[1], 'Two-sample t-test · pooled or Welch,Means + SD,105,100,0,0.05,0.8,1,two-sided,,,,,Common SD must be greater than zero.');
  assert.match(lines[2], /,10,0\.05,0\.8,1,two-sided,128,64,64,0\.80145955\d+,$/); assert.equal(lines.length, 3);
  assert.match(run(begin('two-sample').vary({ id: 'effect', text: '0.001' })).csv(), /"No sample size within the 1,000,000-unit[^"]*"$/);   // text with commas is quoted
});

test('a method without power can be varied too', () => {
  const own = require('../src/methods/registry.js').createRegistry(); own.register(require('./fixtures/mean-precision.js')(stats));
  const s = start(own.methods); s.calculate();
  const table = run(s.vary({ id: 'width', text: '3, 4, 5' })); assert.deepEqual(table.cells.map(c => c.summary.total), [171, 97, 62]);
  assert.doesNotMatch(table.csv(), /power/i); assert.equal(table.measure, 'halfWidth');
});
