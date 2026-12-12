'use strict';
// Precision of confidence intervals: how wide an interval will be, and the smallest size at which it
// is narrow enough. Half widths throughout; for an interval that is not symmetric, half its length.
{
  const node = typeof module !== 'undefined';
  const { limits, planningError, firstSampleSize, allocationMax, allocationRule } = node ? require('./planning.js') : globalThis.StatFighter.engine.planning;
  const { normalCritical, chiSquareQuadrature, criticalT, gammaTail, regularizedBeta } = node ? require('./distributions.js') : globalThis.StatFighter.engine.distributions;

  // Smallest n with reached(n) >= goal. Bisection finds a candidate; the sizes just below it are then
  // tried in turn, because rounding the second group can make a design slightly worse as n grows.
  function smallest(reached, goal, max, window) {
    let found;
    try { found = firstSampleSize(goal, max, n => ({ n, power: reached(n) }), 2).n; }
    catch (error) {
      if (error.code !== 'unattainable') throw error;
      throw planningError('unattainable', 'No sample size within the 1,000,000-unit limit gives an interval this narrow.', { limit: limits.total });
    }
    for (let n = Math.max(2, found - window); n < found; n++) if (reached(n) >= goal) return n;
    return found;
  }

  // ---- Means: t intervals. The SD will be estimated, so the half width itself is random. ----
  // design: 'one' (a mean, or the mean of paired differences), 'pooled' or 'welch' (two groups).
  // For Welch the estimated variance is treated as chi-square with Satterthwaite degrees of freedom
  // at the planning SDs, the same approximation as for Welch power.
  function meanSpread({ design, sd, sd2 = sd, n, n2 = 0 }) {
    if (design === 'one') return { df: n - 1, se: sd / Math.sqrt(n) };
    if (design === 'pooled') return { df: n + n2 - 2, se: sd * Math.sqrt(1 / n + 1 / n2) };
    const a = sd * sd / n, b = sd2 * sd2 / n2;
    return { df: (a + b) ** 2 / (a * a / (n - 1) + b * b / (n2 - 1)), se: Math.sqrt(a + b) };
  }
  // Half width = t × se × √(V / df), V ~ chi-square(df).
  function meanPrecisionAt(p) {
    const { df, se } = meanSpread(p), quadrature = chiSquareQuadrature(df), { scales, weights, sum } = quadrature;
    const atTrueSd = criticalT((1 - p.confidence) / 2, quadrature) * se;
    let meanScale = 0;
    for (let i = 0; i < scales.length; i++) meanScale += weights[i] * scales[i];
    // Chance that the half width is at most w.
    const chance = w => 1 - gammaTail(df / 2, df * (w / atTrueSd) ** 2 / 2);
    return { n: p.n, n2: p.n2 ?? 0, total: p.n + (p.n2 ?? 0), df, expected: atTrueSd * meanScale / sum, atTrueSd, chance };
  }
  // The half width that is not exceeded with the given probability.
  function assuredHalfWidth({ chance, atTrueSd }, assurance) {
    let lo = 0, hi = atTrueSd;
    while (chance(hi) < assurance) hi *= 2;
    for (let i = 0; i < 80 && hi - lo > 1e-14 * hi; i++) { const mid = (lo + hi) / 2; if (chance(mid) < assurance) lo = mid; else hi = mid; }
    return hi;
  }
  // assurance: the probability of reaching the target, or null to reach it on average.
  function meanPrecision(p) {
    const { chance, ...at } = meanPrecisionAt(p);
    return { ...at, halfWidth: p.assurance === null ? at.expected : assuredHalfWidth({ chance, atTrueSd: at.atTrueSd }, p.assurance), ...(p.target ? { probability: chance(p.target) } : {}) };
  }
  function meanPrecisionSize(p) {
    const second = p.design === 'one' ? () => 0 : allocationRule(p.ratio), max = p.design === 'one' ? limits.total : allocationMax(second);
    const reached = n => { const at = meanPrecisionAt({ ...p, n, n2: second(n) }); return p.assurance === null ? p.target / at.expected : at.chance(p.target); };
    const n = smallest(reached, p.assurance ?? 1, max, p.design === 'welch' ? 5 + Math.ceil(2 / p.ratio) : 3);
    return meanPrecision({ ...p, n, n2: second(n) });
  }

  // ---- Proportions ----
  function wilson(x, n, z) {
    const p = x / n, z2 = z * z, centre = (p + z2 / (2 * n)) / (1 + z2 / n), half = z / (1 + z2 / n) * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n));
    return [x === 0 ? 0 : centre - half, x === n ? 1 : centre + half];
  }
  function betaQuantile(q, a, b) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (regularizedBeta(mid, a, b) < q) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }
  const clopperPearson = (x, n, confidence) => [x === 0 ? 0 : betaQuantile((1 - confidence) / 2, x, n - x + 1), x === n ? 1 : betaQuantile((1 + confidence) / 2, x + 1, n - x)];
  // Counts of a binomial with their probabilities, out to 8 SDs. With a large SD every k-th count
  // stands for its neighbours: for smooth functions the sum is then still accurate to many digits.
  function binomialNodes(n, p) {
    const sd = Math.sqrt(n * p * (1 - p)), stride = Math.max(1, Math.floor(sd / 8)), mode = Math.min(n, Math.floor((n + 1) * p)), out = [[mode, 1]];
    for (const direction of [-1, 1]) {
      let weight = 1;
      for (let x = mode, i = 1; ; i++) {
        if (direction > 0) { if (x >= n) break; weight *= (n - x) / (x + 1) * p / (1 - p); x++; }
        else { if (x <= 0) break; weight *= x / (n - x + 1) * (1 - p) / p; x--; }
        if (weight < 1e-15) break;
        if (i % stride === 0) out.push([x, weight]);
      }
    }
    const sum = out.reduce((total, [, w]) => total + w, 0);
    return out.map(([x, w]) => [x, w / sum]);
  }
  // Expected half width of the interval for one proportion (method 'wilson' or 'clopper-pearson').
  function proportionPrecisionAt({ p, confidence, method, n }) {
    const z = normalCritical((1 - confidence) / 2);
    const halfWidth = binomialNodes(n, p).reduce((sum, [x, w]) => { const [l, u] = method === 'wilson' ? wilson(x, n, z) : clopperPearson(x, n, confidence); return sum + w * (u - l) / 2; }, 0);
    return { n, total: n, halfWidth, expected: halfWidth };
  }
  // Newcombe's hybrid score interval for p1 − p2, from the two Wilson intervals (Newcombe 1998,
  // method 10), with n in each group.
  function differencePrecisionAt({ p1, p2, confidence, n }) {
    const z = normalCritical((1 - confidence) / 2);
    const parts = p => binomialNodes(n, p).map(([x, w]) => { const [l, u] = wilson(x, n, z); return [w, (x / n - l) ** 2, (u - x / n) ** 2]; });
    const first = parts(p1), second = parts(p2);
    let halfWidth = 0;
    for (const [w1, down1, up1] of first) for (const [w2, down2, up2] of second) halfWidth += w1 * w2 * (Math.sqrt(down1 + up2) + Math.sqrt(up1 + down2)) / 2;
    return { n, n2: n, total: 2 * n, halfWidth, expected: halfWidth };
  }
  function proportionPrecisionSize(p) {
    const n = smallest(size => p.target / proportionPrecisionAt({ ...p, n: size }).halfWidth, 1, limits.total, 5);
    return proportionPrecisionAt({ ...p, n });
  }
  function differencePrecisionSize(p) {
    const n = smallest(size => p.target / differencePrecisionAt({ ...p, n: size }).halfWidth, 1, limits.total / 2, 5);
    return differencePrecisionAt({ ...p, n });
  }

  const api = { meanPrecision, meanPrecisionSize, proportionPrecisionAt, proportionPrecisionSize, differencePrecisionAt, differencePrecisionSize, wilson, clopperPearson };
  if (node) module.exports = api;
  else globalThis.StatFighter.engine.intervals = api;
}
