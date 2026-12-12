'use strict';
// t-tests with equal variances: two samples, pairs, one sample.
{
  const node = typeof module !== 'undefined';
  const { limits, alternatives, checkedNumber, firstSampleSize } = node ? require('./planning.js') : globalThis.StatFighter.engine.planning;
  const { chiSquareQuadrature, rejectionPower, criticalT } = node ? require('./distributions.js') : globalThis.StatFighter.engine.distributions;
  const designs = new Set(['two-sample', 'paired', 'one-sample']);

  // Fixed integer allocations expose the same evaluator used by the solver.
  function tPowerAt(design, { alpha, effect, alternative, n, n2 = 0 }) {
    if (!designs.has(design)) throw new RangeError('Choose a supported t-test.');
    checkedNumber('alpha', alpha, 'Alpha');
    checkedNumber('effect', Number.isFinite(effect) ? Math.abs(effect) : NaN, 'Absolute effect size');
    if (!alternatives.has(alternative)) throw new RangeError('Choose an alternative hypothesis.');
    if ((alternative === 'greater' && effect < 0) || (alternative === 'less' && effect > 0)) {
      throw new RangeError('The effect size sign must match the direction of the alternative.');
    }
    const independent = design === 'two-sample';
    if (!Number.isInteger(n) || n < 2 || (independent && (!Number.isInteger(n2) || n2 < 2))) {
      throw new RangeError('Sample sizes must be whole numbers of at least two.');
    }
    n2 = independent ? n2 : 0;
    const total = n + n2;
    if (total > limits.total) throw new RangeError('Sample size exceeds the 1,000,000-unit limit.');
    return tPowerCore(design, { alpha, effect, alternative, n, n2 });
  }
  // Private evaluator: callers validate their own alpha, including Bonferroni's smaller threshold.
  function tPowerCore(design, { alpha, effect, alternative, n, n2 = 0 }) {
    const independent = design === 'two-sample', total = n + n2;
    const df = independent ? total - 2 : n - 1;
    const ncp = Math.abs(effect) * (independent ? 1 / Math.sqrt(1 / n + 1 / n2) : Math.sqrt(n));
    const quadrature = chiSquareQuadrature(df);
    const twoSided = alternative === 'two-sided';
    const critical = criticalT(twoSided ? alpha / 2 : alpha, quadrature);
    const achieved = rejectionPower(critical, ncp, twoSided, quadrature);
    if (!Number.isFinite(achieved)) throw new Error('Power calculation failed.');
    return { n, n2, total, df, power: Math.min(1, achieved) };
  }

  function sampleSize(design, { alpha, power, effect, alternative, ratio = 1 }) {
    if (!designs.has(design)) throw new RangeError('Choose a supported t-test.');
    checkedNumber('alpha', alpha, 'Alpha');
    checkedNumber('power', power, 'Target power');
    checkedNumber('effect', Number.isFinite(effect) ? Math.abs(effect) : NaN, 'Absolute effect size');
    if (!alternatives.has(alternative)) throw new RangeError('Choose an alternative hypothesis.');
    if ((alternative === 'greater' && effect < 0) || (alternative === 'less' && effect > 0)) {
      throw new RangeError('The effect size sign must match the direction of the alternative.');
    }

    const independent = design === 'two-sample';
    if (independent) checkedNumber('ratio', ratio, 'Allocation ratio');
    const secondGroup = (n) => independent ? Math.max(2, Math.round(n * ratio)) : 0;
    function evaluate(n) {
      return tPowerAt(design, { alpha, effect, alternative, n, n2: secondGroup(n) });
    }

    let max = limits.total;
    if (independent) {
      let lo = 2;
      while (lo < max) {
        const mid = Math.ceil((lo + max) / 2);
        if (mid + secondGroup(mid) > limits.total) max = mid - 1;
        else lo = mid;
      }
    }

    return firstSampleSize(power, max, evaluate);
  }

  const api = { tPowerAt, tPowerCore, sampleSize };
  if (node) module.exports = api;
  else globalThis.StatFighter.engine.tTest = api;
}
