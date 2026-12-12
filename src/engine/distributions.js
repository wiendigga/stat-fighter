'use strict';
// Normal, (non)central t, gamma, beta and binomial: tails, critical values and rejection probabilities.
{
  const node = typeof module !== 'undefined';
  const rootTwoPi = Math.sqrt(2 * Math.PI);

  // Standard-normal upper tail. Use the erf series near zero and a
  // continued fraction for the complementary incomplete gamma function in the tail.
  function normalTail(x) {
    const abs = Math.abs(x);
    let tail = 0;
    if (abs < 2) {
      const square = abs * abs / 2;
      let term = abs;
      let sum = term;
      for (let k = 1; Math.abs(term) > 1e-16; k++) {
        term *= -square / k;
        sum += term / (2 * k + 1);
      }
      tail = 0.5 - sum / rootTwoPi;
    } else if (abs < 38) {
      const square = abs * abs / 2;
      let b = square + 0.5;
      let c = 1e100;
      let d = 1 / b;
      let fraction = d;
      for (let k = 1; k <= 200; k++) {
        const a = -k * (k - 0.5);
        b += 2;
        c = b + a / c;
        d = 1 / (b + a * d);
        const change = c * d;
        fraction *= change;
        if (Math.abs(change - 1) < 2e-15) break;
        if (k === 200) throw new Error('Normal tail integration did not converge.');
      }
      tail = Math.exp(-square) * abs / (2 * rootTwoPi) * fraction;
    }
    return x < 0 ? 1 - tail : tail;
  }

  // If V ~ chi-square(df), the conditional rejection probabilities are
  // normal tails given V. Integrate in z = sqrt(df / 2) * log(V / df),
  // where the density stays well scaled even for large df.
  function chiSquareQuadrature(df) {
    const shape = df / 2;
    const scale = Math.sqrt(shape);
    function logDensity(z) {
      const logRatio = z / scale;
      return shape * (logRatio - Math.expm1(logRatio));
    }

    function bound(direction) {
      let outer = 1;
      while (logDensity(direction * outer) > -44) outer *= 2;
      let inner = 0;
      for (let i = 0; i < 32; i++) {
        const mid = (inner + outer) / 2;
        if (logDensity(direction * mid) > -44) inner = mid;
        else outer = mid;
      }
      return direction * outer;
    }

    // Composite Simpson rule with finer spacing at low degrees of freedom.
    const lo = bound(-1);
    const hi = bound(1);
    const intervals = 2 * Math.ceil((hi - lo) / (df < 8 ? 0.08 : 0.16));
    const scales = new Float64Array(intervals + 1);
    const weights = new Float64Array(intervals + 1);
    let sum = 0;
    for (let i = 0; i <= intervals; i++) {
      const z = lo + i * (hi - lo) / intervals;
      const factor = i === 0 || i === intervals ? 1 : i % 2 ? 4 : 2;
      scales[i] = Math.exp(z / (2 * scale));
      weights[i] = factor * Math.exp(logDensity(z));
      sum += weights[i];
    }
    return { scales, weights, sum, lo, hi, normalizer: sum * (hi - lo) / intervals / 3 };
  }

  function rejectionPower(critical, ncp, twoSided, quadrature) {
    const { scales, weights, sum } = quadrature;
    let power = 0;
    for (let i = 0; i < scales.length; i++) {
      const threshold = critical * scales[i];
      const upper = normalTail(threshold - ncp);
      const lower = twoSided ? normalTail(threshold + ncp) : 0;
      power += weights[i] * (upper + lower);
    }
    return power / sum;
  }

  function criticalT(alphaTail, quadrature) {
    let lo = 0;
    let hi = 1;
    while (rejectionPower(hi, 0, false, quadrature) > alphaTail) hi *= 2;
    while (hi - lo > 2e-12 * (1 + lo)) {
      const mid = (lo + hi) / 2;
      if (rejectionPower(mid, 0, false, quadrature) > alphaTail) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function normalCritical(alpha) {
    let lo = 0, hi = 10;
    for (let i = 0; i < 64; i++) {
      const mid = (lo + hi) / 2;
      if (normalTail(mid) > alpha) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  function normalPower(signal, alpha, twoSided) {
    const critical = normalCritical(alpha / (twoSided ? 2 : 1));
    return Math.min(1, normalTail(critical - signal) + (twoSided ? normalTail(critical + signal) : 0));
  }

  // Shared noncentral-t rejection probability with any positive (also fractional) df.
  function tRejection(df, ncp, alpha, alternative) {
    const quadrature = chiSquareQuadrature(df), twoSided = alternative === 'two-sided';
    const achieved = rejectionPower(criticalT(twoSided ? alpha / 2 : alpha, quadrature), ncp, twoSided, quadrature);
    if (!Number.isFinite(achieved)) throw new Error('Power calculation failed.');
    return Math.max(0, Math.min(1, achieved));
  }

  // Lanczos approximation with g = 7. Compute the ratio Γ(b) / Γ(a + b)
  // without subtracting two large log-gamma values at high residual df.
  const lanczosCoefficients = [
    676.5203681218851, -1259.1392167224028, 771.3234287776531,
    -176.6150291621406, 12.507343278686905, -0.13857109526572012,
    9.984369578019572e-6, 1.5056327351493116e-7,
  ];

  function lanczosSum(z) {
    let sum = 0.9999999999998099;
    for (let i = 0; i < lanczosCoefficients.length; i++) {
      sum += lanczosCoefficients[i] / (z + i);
    }
    return sum;
  }

  function logBeta(a, b) {
    const logGammaA = Math.log(rootTwoPi * lanczosSum(a))
      + (a - 0.5) * Math.log(a + 6.5) - (a + 6.5);
    const offset = b + 6.5;
    return logGammaA + a - a * Math.log(offset) - (a + b - 0.5) * Math.log1p(a / offset)
      + Math.log(lanczosSum(b) / lanczosSum(a + b));
  }

  // Modified Lentz evaluation of the incomplete beta continued fraction.
  function betaFraction(x, a, b) {
    const nonzero = (value) => Math.abs(value) < 1e-100 ? 1e-100 : value;
    let c = 1;
    let d = 1 / nonzero(1 - (a + b) * x / (a + 1));
    let fraction = d;
    for (let m = 1; m <= 1000; m++) {
      const even = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
      d = 1 / nonzero(1 + even * d);
      c = nonzero(1 + even / c);
      fraction *= c * d;

      const odd = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
      d = 1 / nonzero(1 + odd * d);
      c = nonzero(1 + odd / c);
      const change = c * d;
      fraction *= change;
      if (Math.abs(change - 1) < 2e-15) return fraction;
    }
    throw new Error('F distribution calculation did not converge.');
  }

  function logGamma(a) {
    return Math.log(rootTwoPi * lanczosSum(a)) + (a - .5) * Math.log(a + 6.5) - (a + 6.5);
  }
  // Regularized upper incomplete gamma: series below a+1, continued fraction above it.
  function gammaTail(a, x) {
    if (x === 0) return 1;
    const kernel = Math.exp(a * Math.log(x) - x - logGamma(a));
    if (x < a + 1) {
      let term = 1 / a, sum = term;
      for (let i = 1; i < 10000; i++) {
        term *= x / (a + i); sum += term;
        if (term < sum * 2e-15) return Math.max(0, 1 - kernel * sum);
      }
    } else {
      let b = x + 1 - a, c = 1e100, d = 1 / b, h = d;
      const nonzero = v => Math.abs(v) < 1e-100 ? 1e-100 : v;
      for (let i = 1; i < 10000; i++) {
        const an = -i * (i - a); b += 2;
        d = 1 / nonzero(an * d + b); c = nonzero(b + an / c);
        const delta = d * c; h *= delta;
        if (Math.abs(delta - 1) < 2e-15) return Math.min(1, kernel * h);
      }
    }
    throw new Error('Chi-square integration did not converge.');
  }

  function regularizedBeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const kernel = Math.exp(a * Math.log(x) + b * Math.log1p(-x) - logBeta(a, b));
    return x < (a + 1) / (a + b + 2) ? kernel * betaFraction(x, a, b) / a : 1 - kernel * betaFraction(1 - x, b, a) / b;
  }
  // P(X <= c) for X ~ Binomial(n, p) = I_{1−p}(n − c, c + 1).
  function binomialCdf(c, n, p) {
    if (c < 0) return 0;
    if (c >= n) return 1;
    return regularizedBeta(1 - p, n - c, c + 1);
  }

  const api = { rootTwoPi, normalTail, normalCritical, normalPower, chiSquareQuadrature, rejectionPower, criticalT, tRejection, logBeta, betaFraction, gammaTail, regularizedBeta, binomialCdf };
  if (node) module.exports = api;
  else globalThis.StatFighter.engine.distributions = api;
}
