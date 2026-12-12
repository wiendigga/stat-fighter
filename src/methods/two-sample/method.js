'use strict';
// Two independent groups, one mean each: the pooled t-test and Welch's test. This folder is the
// model for new methods; docs/adding-a-method.md walks through it.
{
  const node = typeof module !== 'undefined', own = node ? null : globalThis.StatFighter.modules['two-sample'];
  const { fail, number, positive, numeric, sdField, twoSizes } = (node ? require('../registry.js') : globalThis.StatFighter.registry).inputs;
  const { allocationRule } = node ? require('../../engine/planning.js') : globalThis.StatFighter.engine.planning;
  const { tPowerAt, sampleSize } = node ? require('../../engine/t-test.js') : globalThis.StatFighter.engine.tTest;
  const { welchPowerAt, welchSampleSize } = node ? require('./welch.js') : own.welch;
  const protocol = node ? require('./protocol.js') : own.protocol, rcode = node ? require('./rcode.js') : own.rcode;

  const { id: precision, means } = node ? require('../precision.js') : globalThis.StatFighter.precision;

  const estimate = means({
    name: 'Difference between two means · confidence interval', ratio: true,
    what: { sentence: 'The difference in mean [primary endpoint] between [test group] and [reference group]', sdOf: '', data: 'outcomes within each group' },
    modes: [{ id: 'means', label: 'Common SD', fields: ['sd'] }, { id: 'welch', label: 'Two SDs · Welch', fields: ['sd1', 'sd2'] }],
    read(raw) {
      if (raw.mode === 'means') { const sd = positive(raw, 'sd', 'Common SD'); return { design: 'pooled', sd, sd2: sd }; }
      const sd = positive(raw, 'sd1', 'Group 1 SD'), sd2 = positive(raw, 'sd2', 'Group 2 SD');
      if (!(sd2 / sd >= .01 && sd2 / sd <= 100)) fail('sd2', 'The two SDs may differ by at most a factor of 100.');
      return { design: 'welch', sd, sd2 };
    },
    assumptions: 'Independent observations and groups with normally distributed outcomes. With one SD, both groups share it and the interval pools the variances. With two SDs, the interval is Welch’s, and how much its width varies is approximated with Satterthwaite degrees of freedom; in simulations with only 4 to 6 per group the stated probability was 1 to 3 percentage points too high. The means themselves do not matter. Results count complete, analyzable participants; dropout is not included.',
    R: (p, t) => ({
      analysis: `# dat: one row per participant; y = outcome, group = factor with two levels.\nt.test(y ~ group, data = dat, var.equal = ${p.design === 'welch' ? 'FALSE' : 'TRUE'}, conf.level = ${t.R(p.confidence)})$conf.int`,
      simulate: 'dat <- data.frame(group = factor(rep(c("A", "B"), each = 30)), y = rnorm(60, rep(c(105, 100), each = 30), 10))',
    }),
  });

  const method = {
    id: 'two-sample', version: '2', signed: true, effectSymbol: 'd', name: 'Two-sample t-test · pooled or Welch', unit: 'participants', totalLabel: 'TOTAL PARTICIPANTS',
    defaults: { mode: 'effect', effect: '0.5', alpha: '0.05', power: '0.8', alternative: 'two-sided', mean1: '105', mean2: '100', sd: '10', sd1: '10', sd2: '10', ratio: '1', ...estimate.defaults },
    modes: [{ id: 'effect', label: 'Effect size d', fields: ['effect'] }, { id: 'means', label: 'Means + SD', fields: ['mean1', 'mean2', 'sd'] }, { id: 'welch', label: 'Means + two SDs · Welch', fields: ['mean1', 'mean2', 'sd1', 'sd2'] }],
    objectives: { [precision]: estimate.objective },
    fields: { ...estimate.fields,
      effect: numeric('Effect size · d', 'Signed difference ÷ the appropriate population SD.', { min: -5, max: 5 }),
      mean1: numeric('Group 1 mean', 'Expected population mean.'), mean2: numeric('Group 2 mean', 'Use the same units as Group 1.'), sd: sdField('Common SD'),
      sd1: sdField('Group 1 SD', 'Population SD in Group 1.'), sd2: sdField('Group 2 SD', 'Population SD in Group 2; may differ from Group 1.'),
      ratio: numeric('Allocation · n₂ / n₁', 'Group 2 relative to Group 1.', { min: 0.1, max: 10, presets: ['0.5', '1', '2'] }),
    },
    sizes: twoSizes(),
    tuningFields: ['alpha', 'power', 'ratio'], effectErrorField: 'mean1', signConvention: 'Group 1 minus Group 2',
    formula: '(mean₁ − mean₂) / SD', formulaFor: raw => raw.mode === 'welch' ? '(mean₁ − mean₂) / SD₁ · Welch–Satterthwaite df' : '(mean₁ − mean₂) / SD', effectHint: 'Two independent groups. One common SD, or two SDs in Welch mode.',
    design(raw) {
      if (raw.mode !== 'welch') return {};
      const sd1 = positive(raw, 'sd1', 'Group 1 SD'), sd2 = positive(raw, 'sd2', 'Group 2 SD'), sdRatio = sd2 / sd1;
      if (!Number.isFinite(sdRatio) || sdRatio < 0.01 || sdRatio > 100) fail('sd2', 'The two SDs may differ by at most a factor of 100.');
      return { welch: true, sdRatio };
    },
    effect: raw => raw.mode === 'effect' ? number(raw, 'effect', 'effect size') : (number(raw, 'mean1', 'Group 1 mean') - number(raw, 'mean2', 'Group 2 mean')) / positive(raw, raw.mode === 'welch' ? 'sd1' : 'sd', raw.mode === 'welch' ? 'Group 1 SD' : 'Common SD'),
    solve: (_, p) => p.welch ? welchSampleSize(p) : sampleSize('two-sample', p),
    powerAt: (_, p, n) => (p.welch ? welchPowerAt : q => tPowerAt('two-sample', q))({ ...p, n, n2: allocationRule(p.ratio)(n) }),
    allocations: r => [['Group 1', r.n], ['Group 2', r.n2]],
    additionalReceipt: (raw, p, r) => p.welch ? [['Variance model', 'Welch–Satterthwaite, unequal SDs · approximate'], ['SD₂ / SD₁', p.sdRatio], ['Welch df at this size', r.df.toFixed(4)]] : [['Variance model', 'Pooled, common SD']],
    allocationRule: 'Smallest integer Group 1 size that reaches target power. Group 2 = max(2, round(Group 1 × ratio)), with half ties rounded up.',
    assumptions: 'Independent observations and groups and normally distributed outcomes within each group. Effect and means modes assume a common population SD and plan the pooled-variance Student t-test. Welch mode plans Welch’s unequal-variance test approximately: a noncentral t with Satterthwaite degrees of freedom computed from your planning SDs. Results count complete, analyzable participants; dropout is not included.',
    help: { sd1: ['Group SDs for Welch', 'Enter each group’s anticipated population SD in the outcome’s units. Welch mode standardizes by the Group 1 SD and uses Satterthwaite degrees of freedom; with equal SDs and equal groups it reproduces the pooled test.'], sd2: ['Group 2 SD', 'The anticipated population SD in Group 2, in the same units as Group 1. Unequal SDs combined with unequal allocation are exactly where Welch matters.'] },
    protocol, rcode,
  };

  if (node) module.exports = method;
  else own.method = method;
}
