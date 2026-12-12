'use strict';
// Welch's t-test for two groups with different SDs: power at a given size, and the smallest size.
{
  const node = typeof module !== 'undefined';
  const { limits, planningError, checkedNumber, checkDirection, firstSampleSize, allocationMax, allocationRule } = node ? require('../../engine/planning.js') : globalThis.StatFighter.engine.planning;
  const { normalPower, tRejection } = node ? require('../../engine/distributions.js') : globalThis.StatFighter.engine.distributions;

  // Noncentral t with Satterthwaite df from the planning SDs.
  // effect = (mean1 − mean2) / SD1; sdRatio = SD2 / SD1.
  function checkWelch({ alpha, effect, sdRatio, alternative }) {
    checkedNumber('alpha', alpha, 'Alpha');
    checkedNumber('effect', Number.isFinite(effect) ? Math.abs(effect) : NaN, 'Absolute standardized difference');
    if (!Number.isFinite(sdRatio) || sdRatio < 0.01 || sdRatio > 100) throw new RangeError('The SD ratio must be between 0.01 and 100.');
    checkDirection(effect, alternative);
  }
  function welchPowerAt(p) {
    checkWelch(p);
    const { n, n2 } = p;
    if (!Number.isInteger(n) || !Number.isInteger(n2) || n < 2 || n2 < 2 || n + n2 > limits.total) throw new RangeError('Sample sizes must be whole numbers of at least two.');
    const a = 1 / n, b = p.sdRatio ** 2 / n2, df = (a + b) ** 2 / (a * a / (n - 1) + b * b / (n2 - 1));
    return { n, n2, total: n + n2, df, power: tRejection(df, Math.abs(p.effect) / Math.sqrt(a + b), p.alpha, p.alternative) };
  }
  function welchSampleSize(p) {
    checkWelch(p); checkedNumber('power', p.power, 'Target power'); checkedNumber('ratio', p.ratio, 'Allocation ratio');
    const second = allocationRule(p.ratio);
    // With Group 2 = round(Group 1 × ratio), Welch power can fall as Group 1 grows and then jump when
    // Group 2 gains a participant, so bisection can step over the smallest design. A z-test that knows
    // both SDs is at least as powerful at the same sizes, and its power never falls as n grows. Its
    // smallest size is therefore a lower bound: scanning up from there finds the first Welch design.
    const twoSided = p.alternative === 'two-sided', max = allocationMax(second);
    const bound = firstSampleSize(p.power - 1e-9, max, n => ({ n, power: normalPower(Math.abs(p.effect) / Math.sqrt(1 / n + p.sdRatio ** 2 / second(n)), p.alpha, twoSided) }));
    for (let n = bound.n; n <= max; n++) {
      const result = welchPowerAt({ ...p, n, n2: second(n) });
      if (result.power >= p.power) return result;
    }
    throw planningError('unattainable', 'No sample size within the 1,000,000-unit limit reaches the requested power.', { limit: limits.total });
  }

  const api = { welchPowerAt, welchSampleSize };
  if (node) module.exports = api;
  else (globalThis.StatFighter.modules['two-sample'] ??= {}).welch = api;
}
