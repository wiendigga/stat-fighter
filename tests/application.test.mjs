// The application layer: one calculation path, objectives, structured results, enrolment and links.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const stats = require('../stats.js');
const methods = require('../journey/methods.js');
const protocol = require('../journey/protocol.js');
const rcode = require('../journey/rcode.js');
const service = require('../src/application/calculate.js');
const enrolment = require('../src/application/enrolment.js');
const links = require('../src/application/links.js');
const env = { methods, stats };
const ask = (method, change = {}, objective) => service.calculate({ method, objective, inputs: { ...methods[method].defaults, ...change } }, env);
const modes = Object.values(methods).flatMap(m => m.modes.map(mode => [m, mode.id]));
const queryOf = link => new URLSearchParams(link.split('?')[1]);
const reports = (m, raw, p, r) => [protocol.text(m, raw, p, r, { dropout: '0.1', version: 'x', engine: 'x', disclaimer: '' }), rcode.snippets(m, raw, p, r)];

test('the form and a shared link give the same record, and reports need only the active inputs', () => {
  const changes = m => [{}, { power: '0.85' }, ...('looks' in m.defaults ? [{ looks: '2', t2: 'not used' }, { spending: 'hsd' }] : []), ...('groups' in m.defaults ? [{ groups: '4', groupMean4: '108' }] : [])];
  for (const [m, mode] of modes) for (const change of changes(m)) {
    const label = `${m.id}/${mode} ${JSON.stringify(change)}`, raw = { ...m.defaults, mode, ...change };
    const form = ask(m.id, { mode, ...change });
    assert.ok(form.ok, label);
    const link = links.read(queryOf(links.write(m, raw, { run: true })), m);
    assert.deepEqual([link.run, link.error, link.objective], [true, '', 'size-for-power'], label);
    assert.deepEqual(service.calculate({ method: m.id, objective: link.objective, inputs: link.draft }, env), form, label);
    const { inputs, parameters: p, result: r } = form.record;
    const active = { ...inputs, ...Object.fromEntries(m.shownExtras(raw).map(id => [id, raw[id]])) };
    assert.deepEqual(reports(m, active, p, r), reports(m, raw, p, r), label);
    assert.deepEqual(m.receipt(active, p, r), m.receipt(raw, p, r), label);
  }
});

test('errors are coded and name the field; a programming error is not shown as a result or thrown', () => {
  const code = answer => { assert.equal(answer.ok, false); assert.equal(answer.record, undefined); return [answer.error.code, answer.error.field]; };
  assert.deepEqual(code(service.calculate({ method: 'toString', inputs: {} }, env)), ['unknown-method', null]);
  assert.deepEqual(code(ask('two-sample', {}, 'size-for-precision')), ['unknown-objective', null]);
  assert.deepEqual(code(ask('two-sample', { effect: '' })), ['invalid-input', 'effect']);
  assert.deepEqual(code(ask('two-sample', { mode: 'other' })), ['invalid-input', 'mode']);
  assert.deepEqual(code(ask('two-sample', { effect: '0.001' })), ['unattainable', null]);
  assert.deepEqual(code(ask('gsd-efficacy', { effect: '5' })), ['infeasible', null]);
  const broken = service.calculate({ method: 'two-sample', inputs: methods['two-sample'].defaults }, { methods, stats: {} });
  assert.deepEqual(code(broken), ['internal', null]); assert.ok(broken.error.cause instanceof TypeError);
});

test('every mode has a structured result whose groups add up', () => {
  const expected = { paired: 'pairs', 'signed-rank': 'pairs', 'log-rank': 'events', 'vaccine-efficacy': 'cases' };
  const sequential = { effect: 'participants', hazard: 'events', fixed: 'units' };
  for (const [m, mode] of modes) {
    const label = `${m.id}/${mode}`, { result: r, parameters: p, summary: s } = ask(m.id, { mode }).record;
    assert.equal(s.kind, m.id.startsWith('gsd-') ? sequential[mode] : expected[m.id] ?? 'participants', label);
    assert.ok(service.kinds.includes(s.kind), label);
    assert.equal(s.total, r.total, label); assert.equal(s.unit, m.labelsFor({ ...m.defaults, mode }).unit, label);
    assert.deepEqual(s.criterion, { measure: 'power', relation: 'at-least', target: p.power, achieved: r.power }, label);
    if (s.groups.length) assert.equal(s.groups.reduce((a, g) => a + g.size, 0), s.total, label);
    assert.equal(s.groups.length > 0, ['participants', 'pairs'].includes(s.kind), label);
    assert.equal(Boolean(s.looks), m.id.startsWith('gsd-'), label);
  }
  assert.deepEqual(ask('two-sample', { ratio: '2' }).record.summary.groups, [{ label: 'Group 1', size: 48 }, { label: 'Group 2', size: 96 }]);
  assert.deepEqual(ask('gsd-efficacy').record.summary.groups.map(g => g.size), [86, 86]);
  assert.equal(ask('anova', { groups: '5' }).record.summary.groups.length, 5);
});

// A method of another kind: no effect size, no alpha and no power.
const estimate = require('./fixtures/mean-precision.js')(stats);

test('a method with a precision objective and no power runs through the same service', () => {
  const m = methods.define(estimate), own = { methods: { [m.id]: m }, stats }, request = { method: m.id, objective: 'size-for-precision', inputs: m.defaults };
  assert.equal(methods[m.id], undefined); assert.equal(m.solve, undefined);
  const { record } = service.calculate(request, own);
  assert.equal(record.result.total, 97);   // (2 × 1.959964 × 10 / 4)² = 96.04
  assert.deepEqual(record.summary, { kind: 'participants', unit: 'observations', total: 97, groups: [{ label: 'Observations', size: 97 }], criterion: { measure: 'width', relation: 'at-most', target: 4, achieved: record.result.width } });
  assert.doesNotMatch(JSON.stringify(record), /power|alpha/);
  assert.equal(service.calculate({ ...request, inputs: { ...m.defaults, width: '0' } }, own).error.field, 'width');
  assert.equal(service.calculate({ ...request, objective: undefined }, own).error.code, 'unknown-objective');
  // Too wide, or not computable: refused in words about width.
  const failing = result => { const bad = methods.define({ ...estimate, objectives: { 'size-for-precision': { ...estimate.objectives['size-for-precision'], solve: () => result } } }); return service.calculate(request, { methods: { [bad.id]: bad }, stats }).error; };
  assert.deepEqual([failing({ n: 90, total: 90, width: 4.13 }).code, failing({ n: 90, total: 90, width: NaN }).code, failing({ n: 9.5, total: 9.5, width: 3 }).code], ['below-target', 'numerical', 'numerical']);
  assert.match(failing({ n: 90, total: 90, width: 4.13 }).message, /interval width of 4\.13, above the target of 4/);
  // Its link is version 2: an older copy of the app refuses it instead of planning for power.
  const link = links.write(m, m.defaults, { objective: 'size-for-precision' });
  assert.equal(link, '#arena?v=2&test=mean-precision&objective=size-for-precision&mode=sd&sd=10&confidence=0.95&width=4');
  assert.deepEqual(links.read(queryOf(link), m), { objective: 'size-for-precision', draft: m.defaults, run: false, error: '' });
});

test('an objective may have no target: power at a given size', () => {
  const base = methods['one-sample'], m = methods.define({
    ...estimate, id: 'power-only', objectives: { 'power-at-size': {
      inputs: () => ['effect', 'n'], normalize: raw => ({ effect: Number(raw.effect), n: Number(raw.n), alpha: .05, alternative: 'two-sided' }),
      solve: (s, p) => s.tPowerAt('one-sample', { ...p, n2: 0 }), criterion: (p, r) => ({ achieved: r.power }),
    } },
  });
  const { record } = service.calculate({ method: m.id, objective: 'power-at-size', inputs: { mode: 'sd', effect: '0.5', n: '20' } }, { methods: { [m.id]: m }, stats });
  assert.deepEqual(record.summary.criterion, { measure: 'power', achieved: base.powerAt(stats, { effect: .5, alpha: .05, alternative: 'two-sided' }, 20).power });
  assert.equal(record.summary.total, 20);
});

test('an incomplete method is refused when it is defined', () => {
  assert.throws(() => methods.define({ id: 'x', modes: [], defaults: {} }), /no name; .*no allocations\(\); no input modes; .*at least one objective/);
  assert.throws(() => methods.define({ ...estimate, objectives: { guess: {} } }), /unknown objective guess/);
  assert.throws(() => methods.define({ ...estimate, objectives: { 'size-for-precision': { solve() {} } } }), /lacks inputs\(\)/);
});

test('the registry refuses gaps and duplicates, and a method needs no fighter', () => {
  const { createRegistry } = require('../src/methods/registry.js'), own = createRegistry(), m = own.register(estimate);
  assert.deepEqual(Object.keys(own.methods), ['mean-precision']); assert.equal(own.methods['mean-precision'], m);
  assert.throws(() => own.register(estimate), /already a method mean-precision/);
  assert.equal(createRegistry().register(m), m);   // already built: taken as it is
  const { sd, ...fields } = estimate.fields, { width, ...defaults } = estimate.defaults;
  assert.throws(() => methods.define({ ...estimate, fields }), /no field sd/);
  assert.throws(() => methods.define({ ...estimate, defaults }), /no default for width/);
  assert.throws(() => methods.define({ ...estimate, defaults: { ...estimate.defaults, mode: 'odd' } }), /default mode/);
  assert.throws(() => methods.define({ ...estimate, kind: 'apples' }), /unknown kind apples/);
  assert.throws(() => methods.define({ ...estimate, modes: [estimate.modes[0], estimate.modes[0]] }), /same id/);
  assert.equal(methods['mean-precision'], undefined);
});

test('renaming every table and receipt label leaves the protocol text and the R code unchanged', () => {
  for (const [m, mode] of modes) {
    const raw = { ...m.defaults, mode }, { parameters: p, result: r } = ask(m.id, { mode }).record, before = reports(m, raw, p, r);
    const renamed = Object.create(m, {
      resultTables: { value: () => [{ title: 'renamed', rows: [['renamed', 'x']] }] }, receipt: { value: () => [['renamed', 'x']] },
      allocations: { value: (...args) => m.allocations(...args).map(([, v]) => ['renamed', v]) },
    });
    assert.deepEqual(reports(renamed, raw, p, r), before, `${m.id}/${mode}`);
  }
});

test('enrolment: plain numbers in, plain numbers out', () => {
  assert.deepEqual(enrolment.withDropout({ total: 128, groups: [{ size: 64 }, { size: 64 }] }, .2), { total: 160, groups: [80, 80] });
  assert.deepEqual(enrolment.withDropout({ total: 90, groups: [{ size: 45 }, { size: 45 }] }, .1), { total: 100, groups: [50, 50] });
  assert.deepEqual(enrolment.withDropout({ total: 35, groups: [] }, 0), { total: 35, groups: [] });
  const cases = enrolment.fromCases({ cases: 160, ve: .6, ratio: 1, attackRate: .02, nonEvaluable: .1 });
  assert.deepEqual([cases.evaluable, cases.participants, cases.groups], [11429, 12699, [6350, 6349]]);   // 160 / 0.014, then / 0.9
  // Everyone followed for exactly one median without loss: half of them have an event.
  const events = enrolment.fromEvents({ events: 100, hr: 1, allocation: .5, controlMedian: 12, accrual: 0, followUp: 12, loss: 0 }, stats);
  assert.ok(Math.abs(events.overall - .5) < 1e-12); assert.deepEqual([events.participants, events.groups], [200, [100, 100]]);
  assert.throws(() => enrolment.fromCases({ cases: 160, ve: .6, ratio: 1, attackRate: 1e-300, nonEvaluable: 0 }), { code: 'infeasible' });
});

test('links from before this version open to the same inputs', () => {
  for (const [m, mode] of modes) {
    // The old form: version 1, every input of every mode, no objective.
    const raw = { ...m.defaults, mode, power: '0.85', ...('sd' in m.defaults ? { sd: '9.5' } : {}) };
    const old = links.read(new URLSearchParams({ v: '1', test: m.id, ...raw, run: '1' }), m);
    assert.deepEqual(old, { objective: 'size-for-power', draft: raw, run: true, error: '' }, `${m.id}/${mode}`);
  }
  const m = methods['two-sample'];
  assert.equal(links.read(new URLSearchParams('test=two-sample'), m), null);
  assert.equal(links.read(new URLSearchParams('test=two-sample&effect=0.7'), m).draft.effect, '0.7');
  assert.match(links.read(new URLSearchParams('v=99&test=two-sample'), m).error, /unsupported version/);
  assert.match(links.read(new URLSearchParams('v=2&test=two-sample&objective=size-for-precision'), m).error, /cannot answer/);
  const odd = links.read(new URLSearchParams('v=1&test=two-sample&mode=odd'), m);
  assert.equal(odd.draft.mode, 'effect'); assert.match(odd.error, /Unknown input mode/);
});

test('links carry the active inputs only; a reload keeps what was typed in other modes', () => {
  const m = methods['two-sample'], own = { ...m.defaults, effect: '0.7', mean1: '111' }, link = links.write(m, own);
  assert.equal(link, '#arena?v=1&test=two-sample&objective=size-for-power&mode=effect&effect=0.7&alpha=0.05&power=0.8&ratio=1&alternative=two-sided&dropout=0');
  assert.deepEqual(links.read(queryOf(link), m, own).draft, own);
  // Someone else's link never mixes with this device's draft.
  assert.equal(links.read(queryOf(link), m, { ...own, effect: '0.6' }).draft.mean1, '105');
  const bell = methods['gsd-efficacy'], two = queryOf(links.write(bell, { ...bell.defaults, looks: '2', mode: 'hazard' }));
  for (const id of ['t2', 'spendingParameter', 'effect', 'fixedSize', 'dropout']) assert.equal(two.has(id), false, id);
  for (const id of ['t1', 'hazardRatio', 'controlMedian', 'loss']) assert.equal(two.has(id), true, id);
});

test('the application layer runs without a page or storage, in the order index.html loads it', () => {
  const context = { Intl, URLSearchParams }; context.globalThis = context; vm.createContext(context);
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const scripts = [...page.matchAll(/<script defer src="\.\/([^"]+)"/g)].map(x => x[1]);
  for (const file of scripts.slice(0, scripts.indexOf('journey/content.js'))) vm.runInContext(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), context, { filename: file });
  const app = context.StatFighter;
  assert.deepEqual([...Object.keys(app.methods)], Object.keys(methods));
  for (const id of Object.keys(methods)) {
    const answer = app.calculate.calculate({ method: id, inputs: app.methods[id].defaults }, app);
    assert.equal(JSON.stringify(answer), JSON.stringify(ask(id)), id);
  }
  assert.ok(app.links && app.enrolment && app.protocol && app.rcode);
});
