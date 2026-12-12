'use strict';
// Limits, error codes and the searches for a smallest size. Shared by all methods; no distributions.
{
  const node = typeof module !== 'undefined';
  const limits = {
    alpha: { min: 0.0001, max: 0.2 },
    power: { min: 0.5, max: 0.999 },
    effect: { min: 0.001, max: 5 },
    ratio: { min: 0.1, max: 10 },
    groups: { min: 2, max: 20 },
    total: 1_000_000,
    cases: 50_000,
  };
  // Every planning failure carries a stable code, so callers never have to read the message.
  // unattainable: no size within the limit reaches the target; incomplete-check: a candidate exists but
  // cannot be confirmed within the limit; infeasible: the design cannot be carried out as rounded;
  // numerical: the calculation did not converge.
  function planningError(code, message, detail = {}) {
    return Object.assign(new RangeError(message), { code, ...detail });
  }
  const count = value => value.toLocaleString('en-US');

  const alternatives = new Set(['two-sided', 'greater', 'less']);

  function checkedNumber(name, value, label) {
    const { min, max } = limits[name];
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new RangeError(`${label} must be between ${min} and ${max}.`);
    }
    return value;
  }

  // Smallest size reaching the target, by doubling and bisection. This is only valid when power does
  // not decrease in n under the caller's allocation rule. Welch and the exact vaccine test break that
  // condition and have their own searches (src/methods/two-sample/welch.js, scanSampleSize).
  function firstSampleSize(power, max, evaluate, minimum = 2) {
    let lower = minimum - 1;
    let upper = evaluate(minimum);
    while (upper.power < power && upper.n < max) {
      lower = upper.n;
      upper = evaluate(Math.min(max, upper.n * 2));
    }
    if (upper.power < power) {
      throw planningError('unattainable', 'No sample size within the 1,000,000-unit limit reaches the requested power.', { limit: limits.total });
    }
    while (upper.n - lower > 1) {
      const candidate = evaluate(Math.floor((lower + upper.n) / 2));
      if (candidate.power < power) lower = candidate.n;
      else upper = candidate;
    }
    return upper;
  }

  // Largest first-group size whose allocation stays within the total cap.
  function allocationMax(secondGroup) {
    let lo = 2, max = limits.total;
    while (lo < max) {
      const mid = Math.ceil((lo + max) / 2);
      if (mid + secondGroup(mid) > limits.total) max = mid - 1;
      else lo = mid;
    }
    return max;
  }
  const allocationRule = ratio => n => Math.max(2, Math.round(n * ratio));
  function checkDirection(effect, alternative) {
    if (!alternatives.has(alternative)) throw new RangeError('Choose an alternative hypothesis.');
    if ((alternative === 'greater' && effect < 0) || (alternative === 'less' && effect > 0)) throw new RangeError('The effect size sign must match the direction of the alternative.');
  }

  const api = { limits, planningError, count, alternatives, checkedNumber, checkDirection, firstSampleSize, allocationMax, allocationRule };
  if (node) module.exports = api;
  else globalThis.StatFighter.engine.planning = api;
}
