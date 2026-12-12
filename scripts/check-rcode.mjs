// Dev-only: runs every R snippet from journey/rcode.js with Rscript and compares it with the app.
//   npm run check:r                  run the checks and record the table
//   npm run check:r -- --compare     run the checks only, leave the recorded table alone
// Needs R with pwr, PowerTOST, gsDesign, MKpower, MESS (and MASS, survival). Not part of npm test.
// Writes the result table to tests/reference/rcode-provenance.txt and exits 1 on any failure.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const methods = require('../journey/methods.js');
const stats = require('../stats.js');
const { calculate, givenSize } = require('../src/application/calculate.js');
const rcode = require('../journey/rcode.js');
const context = { StatFighter: {} };
context.globalThis = context;
vm.runInNewContext(readFileSync(new URL('../journey/content.js', import.meta.url), 'utf8'), context);
const disclaimer = context.StatFighter.content.disclaimer.copy;

const dir = mkdtempSync(join(tmpdir(), 'sf-rcheck-'));
const runR = code => { const file = join(dir, 'snippet.R'); writeFileSync(file, code); return execFileSync('Rscript', ['--vanilla', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }); };

// Cases: defaults for every input mode, alpha 0.01 / power 0.9, a non-default allocation where the
// method has one, and a few direction and design variants.
const extra = {
  'two-sample': [{ ratio: '2' }, { alternative: 'greater' }, { mode: 'welch', sd2: '15', ratio: '1.5' }, { mode: 'welch', sd2: '15', ratio: '0.5' }, { mode: 'welch', mean1: '100', mean2: '104', sd2: '6', ratio: '0.75', alternative: 'less' },
    { mode: 'welch', mean1: '11', mean2: '0', sd1: '4', sd2: '4', ratio: '0.2' }],
  ancova: [{ ratio: '2', covariates: '2' }],
  'ni-proportions': [{ ratio: '2' }, { benefit: 'lower', p1: '0.2', p2: '0.2' }, { hypothesis: 'superiority', p1: '0.9', p2: '0.7', margin: '0.05' }],
  'negative-binomial': [{ ratio: '2' }, { nullRatio: '1.15', rateRatio: '0.8' }],
  'vaccine-efficacy': [{ ratio: '2' }, { attackRate: '0' }, { ve: '0.332' }],
  'non-inferiority': [{ benefit: 'lower', effect: '0.1' }],
  'mann-whitney': [{ alternative: 'greater' }],
  proportions: [{ alternative: 'greater' }],
  correlation: [{ alternative: 'less', effect: '-0.3' }],
  'gsd-efficacy': [{ spending: 'power', spendingParameter: '2' }, { spending: 'hsd', spendingParameter: '-4', looks: '2' }, { spending: 'pocock' }],
  'gsd-futility': [{ futilitySpending: 'power', futilityParameter: '2' }, { mode: 'hazard', loss: '' }],
  'log-rank': [{ allocation: '0.6', mode: 'hazard-ratio', hazardRatio: '0.6' }],
};
const cases = [];
// And "which size for this precision?".
const precision = 'size-for-precision';
const precise = {
  'one-sample': [{ mode: 'means', reached: 'average' }, { mode: 'means', halfWidth: '2', confidence: '0.9', assurance: '0.95' }], paired: [{ mode: 'differences', halfWidth: '3', confidence: '0.99' }],
  'two-sample': [{ mode: 'means', reached: 'average', ratio: '2' }, { mode: 'welch', sd2: '20', ratio: '0.5' }, { mode: 'welch', sd2: '4', reached: 'average' }],
  proportions: [{ mode: 'one', interval: 'clopper-pearson' }, { mode: 'one', proportion1: '0.03', halfWidth: '0.02' }, { mode: 'one', interval: 'clopper-pearson', proportion1: '0.9', confidence: '0.99' }, { mode: 'proportions', proportion1: '0.1', proportion2: '0.05', halfWidth: '0.1' }],
};
// The other question, "which power at this size?": every input mode, and unequal or small sizes.
const sizes = {
  'two-sample': [{ n1: '13', n2: '37' }, { mode: 'welch', sd2: '15', n1: '40', n2: '25', alternative: 'greater' }, { mode: 'welch', sd2: '6', n1: '3', n2: '9' }],
  ancova: [{ n1: '40', n2: '70', covariates: '2' }], 'ni-proportions': [{ n1: '300', n2: '150', benefit: 'lower', p1: '0.2', p2: '0.2' }],
  'negative-binomial': [{ n1: '150', n2: '300' }], 'vaccine-efficacy': [{ n: '30', ratio: '2' }], 'tost-crossover': [{ n: '9' }],
  'gsd-efficacy': [{ n: '90', looks: '2', spending: 'hsd', spendingParameter: '-4' }], 'gsd-futility': [{ n: '120', power: '0.8' }, { n: '300', futilitySpending: 'power', futilityParameter: '2' }],
};
for (const [id, m] of Object.entries(methods)) {
  for (const mode of m.modes) cases.push([id, { mode: mode.id }]);
  cases.push([id, { alpha: m.defaults.alpha === '0.025' ? '0.01' : '0.01', power: '0.9' }]);
  for (const x of extra[id] ?? []) cases.push([id, x]);
  for (const x of [...m.modes.map(mode => ({ mode: mode.id })), ...(sizes[id] ?? [])]) cases.push([id, x, givenSize]);
  if (m.objectives[precision]) for (const x of [...m.modesFor(precision).map(mode => ({ mode: mode.id })), ...precise[id]]) cases.push([id, x, precision]);
}

// Every number the R code must print. A missing or non-finite one is a failure, never a match.
const finite = (problems, name, value) => { const ok = value !== undefined && value !== 'NA' && value !== '' && Number.isFinite(Number(value)); if (!ok) problems.push(`${name} missing or not finite (${value})`); return ok; };
const compareBounds = (problems, name, text, expected) => {
  const b = text === '-' ? [] : text.split(';');
  if (b.length !== expected.length) { problems.push(`${name}: ${b.length} bounds, expected ${expected.length}`); return; }
  if (!b.every(x => finite(problems, name, x))) return;
  const worst = Math.max(...b.map((x, i) => Math.abs(Number(x) - expected[i])));
  if (!(worst < 1e-3)) problems.push(`${name} Δ ${worst}`);
};
const rows = [], failures = [];
const fmt = x => x === undefined || Number.isNaN(x) ? '—' : String(Number(Number(x).toPrecision(6)));
for (const [id, change, objective] of cases) {
  const m = methods[id], raw = { ...m.defaults, ...change };
  const answer = calculate({ method: id, objective, inputs: raw }, { methods, stats });
  if (!answer.ok) { failures.push(`${id} ${JSON.stringify(change)}: app rejected the case (${answer.error.message})`); continue; }
  const { parameters: p, result: r } = answer.record, appEnrol = m.details(raw, p, r).enrolment?.participants;
  const s = rcode.snippets(m, raw, p, r, { objective, disclaimer });
  const label = `${id}${objective ? ` ${objective}` : ''} ${Object.entries(change).map(([k, v]) => `${k}=${v}`).join(' ')}`;
  let out;
  const t0 = Date.now();
  try {
    out = runR(`${s.verify}\ncat("SF_CHECK", sf_n, if (exists("sf_half")) sf_half else sf_power, if (exists("sf_sim")) sf_sim else NA, if (exists("sf_enrol")) sf_enrol else NA, if (exists("sf_bounds")) paste(sf_bounds, collapse = ";") else "-", if (exists("sf_futility")) paste(sf_futility, collapse = ";") else "-", "\\n")\n`);
  } catch (error) { failures.push(`${label}: verify failed\n${error.stderr}`); continue; }
  const line = out.split('\n').find(l => l.startsWith('SF_CHECK'));
  if (!line) { failures.push(`${label}: the R code printed no result`); continue; }
  const [, nR, powerR, simR, enrolR, boundsR, futilityR] = line.trim().split(/\s+/);
  // The second number is the power, or the half width relative to its target.
  const half = objective === precision, found = half ? r.halfWidth : r.power, scale = half ? p.target : 1;
  const dN = Number(nR) - r.total, dP = (Number(powerR) - found) / scale, sim = Number(simR), expectSim = half && p.assurance ? r.probability : found;
  const problems = [];
  finite(problems, 'N', nR); finite(problems, half ? 'half width' : 'power', powerR);
  if (s.check === 'close') { if (Math.abs(dN) > 1) problems.push(`N ${nR} vs ${r.total}`); if (!(Math.abs(dP) < 0.01)) problems.push(`power Δ ${dP}`); }
  else { if (dN !== 0) problems.push(`N ${nR} vs ${r.total}`); if (!(Math.abs(dP) < (half ? 1e-6 : 1e-4))) problems.push(`${half ? 'half width' : 'power'} Δ ${dP}`); }
  if ((s.check === 'formula' || (half && simR !== 'NA')) && !(Math.abs(sim - expectSim) < s.simTolerance)) problems.push(`simulation ${sim} vs ${expectSim}`);
  compareBounds(problems, 'efficacy bounds', boundsR, r.design?.efficacy ?? []);
  compareBounds(problems, 'futility bounds', futilityR, r.design?.futility ?? []);
  // Enrolment must be in both or in neither: an invalid planning input drops it from the R code too.
  if ((enrolR === 'NA') !== (appEnrol === undefined)) problems.push(`enrol ${enrolR} vs ${appEnrol ?? 'none'}`);
  else if (appEnrol !== undefined && Number(enrolR) !== appEnrol) problems.push(`enrol ${enrolR} vs ${appEnrol}`);
  // The analysis code must parse and run on simulated data.
  try { runR(`set.seed(1)\nsuppressMessages({\n${s.simulate}\n${s.analysis}\n${s.exercise}\n})\ninvisible(NULL)\n`); } catch (error) { problems.push(`analysis failed: ${String(error.stderr).split('\n').filter(Boolean).slice(-2).join(' ')}`); }
  rows.push([label, s.check, r.total, nR, fmt(found), fmt(powerR), Number.isNaN(sim) ? '—' : fmt(sim), problems.length ? 'FAIL' : 'ok']);
  if (problems.length) failures.push(`${label}: ${problems.join('; ')}`);
  process.stdout.write(`${problems.length ? 'FAIL' : 'ok  '} ${label} (${Date.now() - t0} ms)${problems.length ? ` — ${problems.join('; ')}` : ''}\n`);
}
const versions = runR('for (p in c("pwr", "PowerTOST", "gsDesign", "MKpower", "MESS", "MASS", "survival", "binom")) cat(p, as.character(packageVersion(p)), "\\n"); cat(R.version.string, "\\n")').trim();
rmSync(dir, { recursive: true, force: true });
const widths = [0, 1, 2, 3, 4, 5, 6, 7].map(i => Math.max(...[['case', 'check', 'app N', 'R N', 'app value', 'R value', 'simulated', 'result'], ...rows].map(row => String(row[i]).length)));
const table = [['case', 'check', 'app N', 'R N', 'app value', 'R value', 'simulated', 'result'], ...rows].map(row => row.map((c, i) => String(c).padEnd(widths[i])).join('  ').trimEnd()).join('\n');
const text = `R cross-check of journey/rcode.js (scripts/check-rcode.mjs)\nRun: ${new Date().toLocaleDateString('sv-SE')}\n${versions}\n\nexact: same N, |Δpower| < 1e-4 · close: N within 1, |Δpower| < 0.01, bounds within 1e-3 · formula: restated formula exact and simulation within 0.02 (0.04 for Mann–Whitney, whose Noether formula is documented as conservative under a normal shift).\nThe value is the power, or the half width for size-for-precision (same to 1e-6 of the target; simulations of the half width within 2% of the target, of its probability within 0.03).\nEvery analysis snippet was also run on simulated data.\n\n${table}\n\n${failures.length ? `FAILURES (${failures.length}):\n${failures.join('\n')}` : `All ${rows.length} cases passed.`}\n`;
const record = !process.argv.includes('--compare');
if (record) writeFileSync(new URL('../tests/reference/rcode-provenance.txt', import.meta.url), text);
console.log(`\n${failures.length ? `${failures.length} failure(s)` : `All ${rows.length} cases passed.`} ${record ? 'Table written to tests/reference/rcode-provenance.txt.' : 'Compare only: the recorded table is unchanged.'}`);
if (failures.length) { console.log(failures.join('\n')); process.exit(1); }
