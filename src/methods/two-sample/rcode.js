'use strict';
// R code: `verify` recomputes size and power with an independent package, `analysis` is the test on
// real data. What each part must contain is described in docs/adding-a-method.md.
{
  // tools: number formatting and R helpers that all snippets share (journey/rcode.js).
  function rcode(raw, p, r, { R, alt, target, search, forSize, report, twoGroupSearch }) {
    if (p.welch) {
      const delta = Number(raw.mean1) - Number(raw.mean2), sign = p.alternative === 'less' ? -1 : 1;
      return {
        packages: ['MESS'], check: 'exact', note: '',
        verify: `library(MESS)
delta <- ${R(sign * delta)}; sd1 <- ${R(raw.sd1)}; sd.ratio <- ${R(p.sdRatio)}
alpha <- ${R(p.alpha)}${target(p)}; alt <- "${p.alternative === 'two-sided' ? 'two.sided' : 'one.sided'}"
half_up <- function(x) floor(x + 0.5)
# The package wants the smaller group first, so the groups (and their SDs) swap when Group 1 is larger:
welch_test <- function(ratio, ...) {
  if (ratio >= 1) power_t_test(delta = delta, sd = sd1, sd.ratio = sd.ratio, ratio = ratio, sig.level = alpha, alternative = alt, df.method = "welch", strict = TRUE, ...)
  else power_t_test(delta = delta, sd = sd1 * sd.ratio, sd.ratio = 1 / sd.ratio, ratio = 1 / ratio, sig.level = alpha, alternative = alt, df.method = "welch", strict = TRUE, ...)
}
power_at <- function(n1, n2) welch_test(n2 / n1, n = min(n1, n2))$power
${forSize(p, r, `# (a) Package sample size for the requested allocation, not rounded (very small designs can fail here):
print(try(welch_test(${R(p.ratio)}, power = target), silent = TRUE))
# (b) The app's rounding rule with the package's power, and power at the app's sizes. Welch power can
# dip as Group 1 grows, so every size is tried in turn. A z-test that knows both SDs is at least as
# powerful, so the search can start at the smallest size that is enough for the z-test:
ratio <- ${R(p.ratio)}
n2_of <- function(n1) max(2, half_up(n1 * ratio))
z_power <- function(n1) {
  crit <- qnorm(alpha / (if (alt == "two.sided") 2 else 1), lower.tail = FALSE)
  shift <- delta / sqrt(sd1^2 / n1 + (sd1 * sd.ratio)^2 / n2_of(n1))
  pnorm(crit, shift, lower.tail = FALSE) + (if (alt == "two.sided") pnorm(-crit, shift) else 0)
}
n1 <- 2
while (z_power(n1) < target - 1e-9) n1 <- n1 + 1
while (power_at(n1, n2_of(n1)) < target) n1 <- n1 + 1
sf_n <- n1 + n2_of(n1)`)}
sf_power <- power_at(${r.n}, ${r.n2})
${report}`,
        analysis: `# dat: one row per participant; y = outcome, group = factor with two levels.
t.test(y ~ group, data = dat)   # Welch's t-test (var.equal = FALSE is the default)`,
        simulate: 'dat <- data.frame(group = factor(rep(c("A", "B"), each = 30)), y = rnorm(60, rep(c(105, 100), each = 30), rep(c(10, 15), each = 30)))',
      };
    }
    return {
      packages: ['pwr'], check: 'exact', note: '',
      verify: `library(pwr)
d <- ${R(p.effect)}; alpha <- ${R(p.alpha)}${target(p)}; alt <- "${alt(p.alternative)}"
${search(p)}
power_at <- function(n1, n2) pwr.t2n.test(n1 = n1, n2 = n2, d = d, sig.level = alpha, alternative = alt)$power
${forSize(p, r, `# (a) Package sample size per group for equal allocation:
print(pwr.t.test(d = d, sig.level = alpha, power = target, type = "two.sample", alternative = alt))
n_equal <- ceiling(pwr.t.test(d = d, sig.level = alpha, power = target, type = "two.sample", alternative = alt)$n)
# (b) The app's allocation rule with the package's power, and power at the app's sizes:
${twoGroupSearch(p.ratio)}`)}
sf_power <- power_at(${r.n}, ${r.n2})
${report}`,
      analysis: `# dat: one row per participant; y = outcome, group = factor with two levels.
t.test(y ~ group, data = dat, var.equal = TRUE)   # pooled two-sample t-test`,
      simulate: 'dat <- data.frame(group = factor(rep(c("A", "B"), each = 30)), y = rnorm(60, rep(c(105, 100), each = 30), 10))',
    };
  }

  if (typeof module !== 'undefined') module.exports = rcode;
  else (globalThis.StatFighter.modules['two-sample'] ??= {}).rcode = rcode;
}
