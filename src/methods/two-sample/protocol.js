'use strict';
// Protocol sentences: hypothesis and test, assumptions and result, caveat.
{
  // words: the phrases that all protocol texts share (journey/protocol.js).
  function protocol(raw, p, r, { num, level, provide, twoGroups, meansSd, normalT, SOURCE }) {
    const welch = raw.mode === 'welch';
    const test = welch ? 'Welch’s unequal-variance t-test' : 'a two-sample t-test with pooled variance';
    const assume = raw.mode === 'means' ? meansSd(raw, p.effect)
      : welch ? `Assuming means of ${num(raw.mean1)} and ${num(raw.mean2)} [units] (difference ${num(raw.mean1 - raw.mean2)}) and standard deviations of ${num(raw.sd1)} in [test group] and ${num(raw.sd2)} in [reference group] ${SOURCE}, corresponding to a standardised effect of d = ${num(p.effect)} relative to the first standard deviation,`
      : `Assuming a standardised mean difference (Cohen’s d) of ${num(p.effect)} ${SOURCE},`;
    return [`The primary endpoint, [primary endpoint], will be compared between [test group] and [reference group] using ${test} at ${level(p)}.`,
      `${assume} ${twoGroups(p, r)} ${provide(p, r)}`,
      welch ? 'Power uses a noncentral t approximation with Satterthwaite degrees of freedom.' : normalT];
  }

  if (typeof module !== 'undefined') module.exports = protocol;
  else (globalThis.StatFighter.modules['two-sample'] ??= {}).protocol = protocol;
}
