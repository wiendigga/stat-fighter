'use strict';
// "Which size for this precision?" for a mean, a paired mean, a difference between two means, one
// proportion and a difference between two proportions. Several methods share it: each adds what
// means(), or proportions, returns to its own description. No effect size, no test and no power.
{
  const node = typeof module !== 'undefined';
  const { fail, number, positive, numeric } = (node ? require('./registry.js') : globalThis.StatFighter.registry).inputs;
  const { meanPrecision, meanPrecisionSize, proportionPrecisionSize, differencePrecisionSize } = node ? require('../engine/intervals.js') : globalThis.StatFighter.engine.intervals;
  const id = 'size-for-precision';
  const short = x => String(Number(x.toPrecision(6))), percent = x => `${Number((100 * x).toPrecision(6))}%`;

  const commonFields = halfWidth => ({
    halfWidth, confidence: numeric('Confidence level', '0.95 means a 95% confidence interval.', { min: .5, max: .999, presets: ['0.9', '0.95', '0.99'] }),
  });
  const ranged = (raw, fields, key) => { const f = fields[key], v = number(raw, key, f.label.toLowerCase()); if (v < f.min || v > f.max) fail(key, `${f.label} must be between ${f.min} and ${f.max}.`); return v; };
  const criterion = (p, r) => ({ achieved: r.halfWidth, target: p.target });

  // ---- Means ----
  const meanFields = {
    ...commonFields(numeric('Half width · ±', 'In outcome units: 5 means the estimate ± 5.', { min: 0 })),
    reached: { label: 'The half width is reached', hint: 'The observed SD varies, and the interval with it.', options: [{ value: 'assured', label: 'With a stated probability' }, { value: 'average', label: 'On average' }] },
    assurance: numeric('Probability of reaching it', '0.80: in 80% of such studies the interval is narrow enough.', { min: .5, max: .99, presets: ['0.8', '0.9', '0.95'] }),
  };
  const meanDefaults = { halfWidth: '5', confidence: '0.95', reached: 'assured', assurance: '0.8' };
  // what: the estimate in words. modes: input modes that ask for SDs only. read(raw): the SDs, as
  // { design, sd, sd2 }. ratio: true for two groups.
  function means({ name, what, modes, read, ratio = false, assumptions, R }) {
    const welch = p => p.design === 'welch';
    return {
      defaults: meanDefaults, fields: meanFields,
      objective: {
        modes, refreshOn: ['reached'],
        texts: {
          name, notice: 'Plans how precise the estimate will be. No hypothesis test and no power is involved.',
          calculationNote: `Half width = t × SE, with t from ${ratio ? 'n₁ + n₂ − 2 degrees of freedom (Welch: Satterthwaite degrees of freedom at the planning SDs)' : 'n − 1 degrees of freedom'} and the SE from the SD that the study will observe. Its spread follows from the chi-square distribution of the observed variance.`,
          allocationRule: `Smallest ${ratio ? 'Group 1 size' : 'size'} at which the half width is at most the target, with the stated probability or on average.${ratio ? ' Group 2 = max(2, round(Group 1 × ratio)), with half ties rounded up.' : ''}`,
          assumptions,
        },
        tuningFields: raw => ['halfWidth', 'confidence', 'reached', ...(raw.reached === 'average' ? [] : ['assurance']), ...(ratio ? ['ratio'] : [])],
        inputs(raw) { return [...modes.find(mode => mode.id === raw.mode)?.fields ?? [], ...this.tuningFields(raw)]; },
        normalize(raw) {
          if (!modes.some(mode => mode.id === raw.mode)) fail('mode', 'Choose an input mode.');
          const spread = read(raw), target = positive(raw, 'halfWidth', 'Half width'), confidence = ranged(raw, meanFields, 'confidence');
          if (!['assured', 'average'].includes(raw.reached)) fail('reached', 'Choose how the half width is to be reached.');
          const out = { ...spread, target, confidence, assurance: raw.reached === 'average' ? null : ranged(raw, meanFields, 'assurance') };
          if (ratio) { out.ratio = number(raw, 'ratio', 'allocation'); if (out.ratio < .1 || out.ratio > 10) fail('ratio', 'Allocation must be between 0.1 and 10.'); }
          if (!(target / spread.sd > 1e-6 && target / spread.sd < 1e6)) fail('halfWidth', 'The half width and the SD must be of comparable size.');
          return out;
        },
        solve: (stats, p) => meanPrecisionSize(p),
        criterion, criterionLabel: p => p.assurance === null ? 'EXPECTED HALF WIDTH' : `HALF WIDTH, ${percent(p.assurance)} SURE`,
        derive(raw) {
          try { const p = this.normalize(raw); return `${percent(p.confidence)} CI · ESTIMATE ± ${short(p.target)} · FULL WIDTH ${short(2 * p.target)}`; } catch (error) { return error.message; }
        },
        tables: (raw, p, r) => [{ title: 'Precision at this size', rows: [
          ['Expected half width', `± ${short(r.expected)}`],
          ...(p.assurance === null ? [] : [[`Half width not exceeded with ${percent(p.assurance)} probability`, `± ${short(r.halfWidth)}`]]),
          [`Probability that it is at most ± ${short(p.target)}`, percent(Number(r.probability.toPrecision(4)))], ['Expected full width', short(2 * r.expected)]] }],
        receipt: (raw, p, r) => [['Degrees of freedom', Number(r.df.toFixed(4))], ['Full width to reach', 2 * p.target]],
        protocol(raw, p, r, { num, N, SOURCE, list }) {
          const size = p.design === 'one' ? `${N(r.n)} ${what.units}` : `${N(r.n)} participants in [test group] and ${N(r.n2)} in [reference group] (${N(r.total)} in total)`;
          const sds = welch(p) ? `standard deviations of ${num(p.sd)} in [test group] and ${num(p.sd2)} in [reference group]` : `a${p.design === 'pooled' ? ' common' : ''} standard deviation ${what.sdOf}of ${num(p.sd)}`;
          return [`${what.sentence} will be estimated with a two-sided ${num(100 * p.confidence)}% confidence interval based on ${welch(p) ? 'Welch’s t distribution for unequal variances' : 'the t distribution'}.`,
            p.assurance === null ? `Assuming ${sds} [units] ${SOURCE}, ${size} are needed for an expected half width of at most ${num(p.target)} [units] (expected: ${num(r.expected)}).`
              : `Assuming ${sds} [units] ${SOURCE}, ${size} are needed so that the half width of the interval is at most ${num(p.target)} [units] with a probability of at least ${num(100 * p.assurance)}% (expected half width: ${num(r.expected)}).`,
            `The calculation assumes normally distributed ${what.data}. The sample size is based on the precision of the estimate, not on the power of a hypothesis test.`];
        },
        rcode(raw, p, r, t) {
          const second = p.design === 'one' ? '' : `\nn2_of <- function(n1) max(2, floor(n1 * ${t.R(p.ratio)} + 0.5))`, args = p.design === 'one' ? 'n' : 'n, n2_of(n)';
          const spread = { one: `half_at <- function(n) {\n  df <- n - 1; se <- sd1 / sqrt(n)`, pooled: `half_at <- function(n, n2) {\n  df <- n + n2 - 2; se <- sd1 * sqrt(1 / n + 1 / n2)`, welch: `half_at <- function(n, n2) {\n  a <- sd1^2 / n; b <- sd2^2 / n2; se <- sqrt(a + b)\n  df <- (a + b)^2 / (a^2 / (n - 1) + b^2 / (n2 - 1))   # Satterthwaite` }[p.design];
          const average = p.assurance === null;
          return {
            packages: [], check: welch(p) ? 'formula' : 'exact', note: '', ...R(p, t), simTolerance: average ? .02 * p.target : .03,
            verify: `# The half width of the interval, with R's own t, chi-square and gamma functions.
sd1 <- ${t.R(p.sd)}${p.design === 'one' ? '' : `; sd2 <- ${t.R(p.sd2)}`}; conf <- ${t.R(p.confidence)}; target_half <- ${t.R(p.target)}${average ? '' : `; assurance <- ${t.R(p.assurance)}`}${second}
${spread}
  t <- qt((1 - conf) / 2, df, lower.tail = FALSE)
  ${average ? 't * se * sqrt(2 / df) * exp(lgamma((df + 1) / 2) - lgamma(df / 2))   # expected half width' : 't * se * sqrt(qchisq(assurance, df) / df)   # not exceeded with the stated probability'}
}
# Every size in turn, from 2:
n <- 2
while (half_at(${args}) > target_half) n <- n + 1
sf_n <- ${p.design === 'one' ? 'n' : 'n + n2_of(n)'}
sf_half <- half_at(${p.design === 'one' ? r.n : `${r.n}, ${r.n2}`})
# Simulated studies at the app's size:
set.seed(1989)
half <- replicate(${Math.max(200, Math.min(4000, Math.floor(1e7 / r.total)))}, ${p.design === 'one' ? `diff(t.test(rnorm(${r.n}, 0, sd1), conf.level = conf)$conf.int) / 2` : `diff(t.test(rnorm(${r.n}, 0, sd1), rnorm(${r.n2}, 0, sd2), var.equal = ${welch(p) ? 'FALSE' : 'TRUE'}, conf.level = conf)$conf.int) / 2`})
sf_sim <- ${average ? 'mean(half)' : 'mean(half <= target_half)'}
cat("Simulated ${average ? 'mean half width' : 'probability of reaching the target'}:", sf_sim, "\\n")
${t.reportHalf}`,
          };
        },
      },
    };
  }

  // ---- Proportions ----
  const proportionFields = {
    ...commonFields(numeric('Half width · ±', 'In proportion units: 0.05 means ± 5 percentage points.', { min: 0, max: .5, presets: ['0.03', '0.05', '0.1'] })),
    interval: { label: 'Interval', hint: 'Wilson comes close to the stated level. Clopper–Pearson never falls below it and needs more participants.', options: [{ value: 'wilson', label: 'Wilson score' }, { value: 'clopper-pearson', label: 'Clopper–Pearson (exact)' }] },
  };
  const intervalName = p => p.design === 'difference' ? 'Newcombe hybrid score' : p.method === 'wilson' ? 'Wilson score' : 'Clopper–Pearson';
  const probability = (raw, key, label) => { const v = number(raw, key, label); if (!(v > 0 && v < 1)) fail(key, `${label} must be strictly between zero and one.`); return v; };
  const proportions = {
    defaults: { halfWidth: '0.05', confidence: '0.95', interval: 'wilson' }, fields: proportionFields,
    objective: {
      modes: [{ id: 'one', label: 'One proportion', fields: ['proportion1'] }, { id: 'proportions', label: 'Difference · two groups', fields: ['proportion1', 'proportion2'] }],
      fieldFor: (key, raw) => key === 'proportion1' && raw.mode === 'one' ? { label: 'Expected proportion', hint: 'Anticipated proportion, strictly between 0 and 1. 0.5 is the most cautious choice.' } : null,
      texts: {
        name: 'Proportion or risk difference · confidence interval', notice: 'Plans how precise the estimate will be. No hypothesis test and no power is involved.',
        calculationNote: 'Expected half width: half the length of the interval, averaged over the binomial counts that the planning proportions give. One proportion: Wilson score or Clopper–Pearson interval. Difference: Newcombe’s hybrid score interval, built from the two Wilson intervals.',
        allocationRule: 'Smallest size at which the expected half width is at most the target. Two groups have equal sizes.',
        assumptions: 'Independent participants with the same event probability within each group. The intervals are not symmetric around the estimate, so the half width is half of their length. The target is met on average over studies; a single study can give a somewhat wider interval, above all if the observed proportion lies nearer to one half than planned. Results count complete, analyzable participants.',
      },
      tuningFields: raw => ['halfWidth', 'confidence', ...(raw.mode === 'one' ? ['interval'] : [])],
      inputs(raw) { return [...this.modes.find(mode => mode.id === raw.mode)?.fields ?? [], ...this.tuningFields(raw)]; },
      normalize(raw) {
        if (!this.modes.some(mode => mode.id === raw.mode)) fail('mode', 'Choose an input mode.');
        const one = raw.mode === 'one', p1 = probability(raw, 'proportion1', one ? 'Expected proportion' : 'Group 1 proportion');
        const out = one ? { design: 'single', p: p1, method: raw.interval } : { design: 'difference', p1, p2: probability(raw, 'proportion2', 'Group 2 proportion') };
        if (one && !['wilson', 'clopper-pearson'].includes(raw.interval)) fail('interval', 'Choose an interval.');
        out.target = positive(raw, 'halfWidth', 'Half width');
        if (out.target >= .5) fail('halfWidth', 'The half width must be below 0.5.');
        return { ...out, confidence: ranged(raw, proportionFields, 'confidence') };
      },
      solve: (stats, p) => p.design === 'single' ? proportionPrecisionSize(p) : differencePrecisionSize(p),
      criterion, criterionLabel: () => 'EXPECTED HALF WIDTH',
      derive(raw) {
        try { const p = this.normalize(raw); return `${percent(p.confidence)} ${intervalName(p)} CI · HALF WIDTH ${short(100 * p.target)} PERCENTAGE POINTS · FULL WIDTH ${short(200 * p.target)}`; } catch (error) { return error.message; }
      },
      tables: (raw, p, r) => [{ title: 'Precision at this size', rows: [['Interval', intervalName(p)], ['Expected half width', `± ${short(r.halfWidth)}`], ['Expected full width', short(2 * r.halfWidth)]] }],
      receipt: (raw, p) => [...(p.design === 'single' ? [] : [['Interval', intervalName(p)]]), ['Full width to reach', 2 * p.target]],
      protocol(raw, p, r, { num, pc, N, SOURCE }) {
        const level = `a two-sided ${num(100 * p.confidence)}% ${intervalName(p)} confidence interval`, goal = `an expected half width of at most ${pc(p.target)} percentage points (expected: ${pc(r.halfWidth)})`;
        const basis = 'Half width means half the length of the interval, which is not symmetric around the estimate. The sample size is based on the precision of the estimate, not on the power of a hypothesis test.';
        return p.design === 'single'
          ? [`The proportion of participants with [primary endpoint] will be estimated with ${level}.`, `Assuming a proportion of ${pc(p.p)}% ${SOURCE}, ${N(r.total)} participants are needed for ${goal}.`, basis]
          : [`The difference between [test group] and [reference group] in the proportion of participants with [primary endpoint] will be estimated with ${level}.`, `Assuming proportions of ${pc(p.p1)}% and ${pc(p.p2)}% ${SOURCE}, ${N(r.n)} participants per group (${N(r.total)} in total) are needed for ${goal}.`, basis];
      },
      rcode(raw, p, r, t) {
        // Start near the answer of the simple normal formula, then step: the exact sums grow with n.
        const search = `n <- max(2, ceiling(qnorm((1 + conf) / 2)^2 * ${p.design === 'single' ? 'p * (1 - p)' : '(p1 * (1 - p1) + p2 * (1 - p2))'} / target_half^2))
while (half_at(n) > target_half) n <- n + 1
while (n > 2 && half_at(n - 1) <= target_half) n <- n - 1`;
        if (p.design === 'single') {
          const method = p.method === 'wilson' ? 'wilson' : 'exact';
          return {
            packages: ['binom'], check: 'exact', note: '',
            verify: `library(binom)
p <- ${t.R(p.p)}; conf <- ${t.R(p.confidence)}; target_half <- ${t.R(p.target)}
# Half of the package's expected interval length:
half_at <- function(n) binom.length(p, n, conf.level = conf, methods = "${method}")$length / 2
${search}
sf_n <- n
sf_half <- half_at(${r.n})
${t.reportHalf}`,
            analysis: `# x = participants with the event, n = all participants.
library(binom)
binom.confint(x, n, conf.level = ${t.R(p.confidence)}, methods = "${method}")`, simulate: 'x <- 60; n <- 200',
          };
        }
        const newcombe = `newcombe <- function(x1, x2, n, conf) {   # limits for p1 - p2 from the two Wilson intervals
  a <- binom.confint(x1, n, conf.level = conf, methods = "wilson"); b <- binom.confint(x2, n, conf.level = conf, methods = "wilson")
  d <- a$mean - b$mean
  cbind(lower = d - sqrt((a$mean - a$lower)^2 + (b$upper - b$mean)^2), upper = d + sqrt((a$upper - a$mean)^2 + (b$mean - b$lower)^2))
}`;
        return {
          packages: ['binom'], check: 'formula', note: '', simTolerance: .02 * p.target,
          verify: `library(binom)
p1 <- ${t.R(p.p1)}; p2 <- ${t.R(p.p2)}; conf <- ${t.R(p.confidence)}; target_half <- ${t.R(p.target)}
${newcombe}
# Expected half width over all counts with a noticeable probability:
half_at <- function(n) {
  x1 <- qbinom(1e-13, n, p1):qbinom(1e-13, n, p1, lower.tail = FALSE); x2 <- qbinom(1e-13, n, p2):qbinom(1e-13, n, p2, lower.tail = FALSE)
  a <- binom.confint(x1, n, conf.level = conf, methods = "wilson"); b <- binom.confint(x2, n, conf.level = conf, methods = "wilson")
  down <- sqrt(outer((a$mean - a$lower)^2, (b$upper - b$mean)^2, "+")); up <- sqrt(outer((a$upper - a$mean)^2, (b$mean - b$lower)^2, "+"))
  sum(outer(dbinom(x1, n, p1), dbinom(x2, n, p2)) * (down + up)) / 2
}
${search}
sf_n <- 2 * n
sf_half <- half_at(${r.n})
# Simulated studies at the app's size:
set.seed(1989)
ci <- newcombe(rbinom(4000, ${r.n}, p1), rbinom(4000, ${r.n}, p2), ${r.n}, conf)
sf_sim <- mean(ci[, "upper"] - ci[, "lower"]) / 2
cat("Simulated mean half width:", sf_sim, "\\n")
${t.reportHalf}`,
          analysis: `# x1, x2 = participants with the event; n1, n2 = participants per group.
library(binom)
a <- binom.confint(x1, n1, conf.level = ${t.R(p.confidence)}, methods = "wilson"); b <- binom.confint(x2, n2, conf.level = ${t.R(p.confidence)}, methods = "wilson")
d <- a$mean - b$mean
c(difference = d, lower = d - sqrt((a$mean - a$lower)^2 + (b$upper - b$mean)^2), upper = d + sqrt((a$upper - a$mean)^2 + (b$mean - b$lower)^2))   # Newcombe`,
          simulate: 'x1 <- 60; x2 <- 45; n1 <- 100; n2 <- 100',
        };
      },
    },
  };

  const api = { id, means, proportions };
  if (node) module.exports = api;
  else globalThis.StatFighter.precision = api;
}
