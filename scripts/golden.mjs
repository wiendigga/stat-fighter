// The golden record: what every method returns and reports for a fixed set of inputs, in one file
// (tests/golden/results.json). It shows what a change does to the numbers and the wording. It does
// not say whether they are right: that is the job of the R references.
//   npm run golden              compare with the record and list the differences
//   npm run golden -- --update  rewrite the record after reviewing them
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const stats = require('../stats.js');
const { calculate, givenSize } = require('../src/application/calculate.js');
const methods = require('../journey/methods.js');
const protocol = require('../journey/protocol.js');
const rcode = require('../journey/rcode.js');
export const recordFile = new URL('../tests/golden/results.json', import.meta.url);

// Inputs beyond the defaults, for any method that has the field.
const variants = m => [
  { power: '0.95' }, { alpha: '0.01' },
  ...('ratio' in m.defaults ? [{ ratio: '0.3' }, { ratio: '2.5' }] : []),
  ...('looks' in m.defaults ? [{ looks: '2' }, { spending: 'pocock', futilitySpending: 'power', futilityParameter: '2' }] : []),
  ...('alternative' in m.defaults ? [{ alternative: 'greater' }] : []),
];
// Edge cases, including designs that must be refused.
const edges = [
  ['two-sample', { effect: '0.006' }], ['two-sample', { effect: '0.001' }], ['two-sample', { effect: '5', ratio: '0.1' }],
  ['two-sample', { mode: 'welch', mean1: '11', mean2: '0', sd1: '4', sd2: '4', ratio: '0.2' }],
  ['anova', { groups: '20', effect: '0.1' }], ['paired', { effect: '-0.4', alternative: 'less' }],
  ['vaccine-efficacy', { ve: '0.332' }], ['vaccine-efficacy', { ve: '0.31' }], ['vaccine-efficacy', { attackRate: '0' }],
  ['log-rank', { controlMedian: '' }], ['negative-binomial', { nullRatio: '1.15', rateRatio: '0.8' }],
  ['ni-proportions', { hypothesis: 'superiority', p1: '0.9', p2: '0.7', margin: '0.05' }],
  ['gsd-efficacy', { effect: '5' }],
  ['gsd-futility', { t1: '0.05', t2: '0.1', alpha: '0.2', power: '0.5', futilitySpending: 'hsd', futilityParameter: '40' }],
];

const sizeEdges = [
  ['two-sample', { n1: '13', n2: '37' }], ['two-sample', { mode: 'welch', sd2: '20', n1: '2', n2: '2' }], ['two-sample', { n1: '1' }], ['two-sample', { n1: '999999', n2: '2' }], ['two-sample', { n2: '50.5' }],
  ['regression', { n: '4' }], ['regression', { n: '5' }], ['ancova', { n1: '2', n2: '2', covariates: '3' }], ['vaccine-efficacy', { n: '5' }], ['vaccine-efficacy', { n: '30', ratio: '2' }],
  ['gsd-efficacy', { n: '201' }], ['gsd-efficacy', { n: '10', t1: '0.9', t2: '0.95' }], ['gsd-futility', { n: '60', power: '0.8' }], ['gsd-futility', { mode: 'fixed', n: '151' }],
];

// Ten significant digits: enough to notice a changed calculation, few enough to ignore the last
// digits, which may depend on the platform.
const precision = 'size-for-precision';
const digits = 10;
const shortText = text => text.replace(/\d+\.\d{9,}(?:e[+-]?\d+)?/g, x => String(Number(Number(x).toPrecision(digits))));
function tidy(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Number(value.toPrecision(digits)) : String(value);
  if (typeof value === 'string') return shortText(value);
  if (Array.isArray(value)) return value.map(tidy);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, tidy(v)]));
  return value;
}
const lines = text => text.replaceAll(rcode.checkedOn, 'DATE').split('\n');

function run(m, change, reports, objective) {
  const raw = { ...m.defaults, ...change }, answer = calculate({ method: m.id, objective, inputs: raw }, { methods, stats });
  if (answer.error?.cause) throw answer.error.cause;
  if (!answer.ok) { const { code, field, message } = answer.error; return { refused: { code, field, message } }; }
  const { parameters: p, result: r } = answer.record, out = { result: r, allocations: m.allocations(r, p) };
  if (reports) {
    const s = rcode.snippets(m, raw, p, r, { objective, disclaimer: 'DISCLAIMER' });
    Object.assign(out, {
      parameters: p, labels: m.labelsFor(raw), receipt: m.receipt(raw, p, r, objective), tables: (m.objectives[objective]?.tables?.(raw, p, r) ?? m.resultTables?.(raw, p, r)) ?? [],
      protocol: lines(protocol.text(m, raw, p, r, { objective, dropout: '0.1', version: 'VERSION', engine: 'ENGINE', disclaimer: 'DISCLAIMER', reproducible: true }).replaceAll('. ', '.\n')),
      r: { check: s.check, status: lines(s.status), verify: lines(s.verify), analysis: lines(s.analysis) },
    });
  }
  return tidy(out);
}
export function build() {
  const record = {};
  const add = (m, change, reports) => { record[`${m.id} ${Object.entries(change).map(([k, v]) => `${k}=${v}`).join(' ')}`] = run(m, change, reports); };
  for (const m of Object.values(methods)) for (const mode of m.modes) {
    add(m, { mode: mode.id }, true);
    for (const change of variants(m)) add(m, { mode: mode.id, ...change }, false);
  }
  for (const [id, change] of edges) add(methods[id], change, true);
  // The other question: which power at this size.
  const atSize = (m, change, reports) => { record[`${m.id} power-at-size ${Object.entries(change).map(([k, v]) => `${k}=${v}`).join(' ')}`] = run(m, change, reports, givenSize); };
  for (const m of Object.values(methods)) if (m.objectives[givenSize]) for (const mode of m.modes) atSize(m, { mode: mode.id }, true);
  const precise = (m, change, reports) => { record[`${m.id} size-for-precision ${Object.entries(change).map(([k, v]) => `${k}=${v}`).join(' ')}`] = run(m, change, reports, precision); };
  for (const m of Object.values(methods)) if (m.objectives[precision]) for (const { id: mode } of m.modesFor(precision)) {
    precise(m, { mode }, true); precise(m, { mode, confidence: '0.99' }, false);
    if ('reached' in m.defaults) precise(m, { mode, reached: 'average' }, true);
    if (mode === 'one') precise(m, { mode, interval: 'clopper-pearson' }, true);
  }
  for (const [id, change] of sizeEdges) atSize(methods[id], change, false);
  return record;
}

// Two texts that differ only in the last recorded digit of a number count as equal.
const numbers = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g;
const near = (a, b) => a === b || Math.abs(a - b) <= 1e-8 * Math.max(Math.abs(a), Math.abs(b));
function same(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return near(a, b);
  if (typeof a !== 'string' || typeof b !== 'string' || a.replace(numbers, '#') !== b.replace(numbers, '#')) return false;
  const x = a.match(numbers) ?? [], y = b.match(numbers) ?? [];
  return x.every((v, i) => v === y[i] || (/[.e]/.test(v) && near(Number(v), Number(y[i]))));
}
export function differences(before, after, path = '') {
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(key => differences(before[key], after[key], path ? `${path} › ${key}` : key));
  }
  return same(before, after) ? [] : [{ path, before, after }];
}
export const read = () => JSON.parse(readFileSync(recordFile, 'utf8'));
export const describe = list => list.map(d => `${d.path}\n  - ${JSON.stringify(d.before)}\n  + ${JSON.stringify(d.after)}`).join('\n');

// Short arrays and objects on one line, so a changed number is one changed line in a diff.
function print(value, indent = '') {
  const flat = JSON.stringify(value);
  if (flat === undefined || typeof value !== 'object' || value === null || flat.length + indent.length <= 140) return flat;
  const inner = `${indent} `, array = Array.isArray(value);
  const items = array ? value.map(v => inner + print(v, inner)) : Object.entries(value).map(([k, v]) => `${inner}${JSON.stringify(k)}: ${print(v, inner)}`);
  return `${array ? '[' : '{'}\n${items.join(',\n')}\n${indent}${array ? ']' : '}'}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const now = build(), count = Object.keys(now).length, update = process.argv.includes('--update');
  let old = {};
  try { old = read(); } catch (error) { if (!update || error.code !== 'ENOENT') throw error; }
  const list = differences(old, now), fresh = Object.keys(old).length === 0;
  if (list.length && !fresh) console.log(describe(list));
  if (update) { writeFileSync(recordFile, `${print(now)}\n`); console.log(`Recorded ${count} cases (${fresh ? 'new record' : `${list.length} differences`}).`); }
  else if (list.length) { console.log(`\n${list.length} differences in ${count} cases. If they are intended, run: npm run golden -- --update`); process.exitCode = 1; }
  else console.log(`Golden record: ${count} cases unchanged.`);
}
