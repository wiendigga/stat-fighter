'use strict';
// A test method, not part of the app: a mean estimated with a confidence interval of a given full
// width (known SD). It has no effect size, no alpha and no power, so it shows whether shared code
// assumes any of these. Used by the Node tests and by browser-qa.html.
{
  const build = stats => {
    const z = confidence => stats.normalCritical((1 - confidence) / 2);
    const positive = (raw, id) => { const v = Number(raw[id]); if (!(v > 0)) throw Object.assign(new RangeError(`${id} must be positive.`), { field: id }); return v; };
    const width = (p, n) => 2 * z(p.confidence) * p.sd / Math.sqrt(n);
    const field = (label, hint) => ({ label, hint, min: 0 });
    return {
      id: 'mean-precision', name: 'Confidence interval for a mean', unit: 'observations', totalLabel: 'OBSERVATIONS', dropout: false,
      defaults: { mode: 'sd', sd: '10', confidence: '0.95', width: '4' }, modes: [{ id: 'sd', label: 'Known SD', fields: ['sd'] }],
      fields: { sd: field('Population SD', 'Known SD.'), confidence: field('Confidence level', '0.95 means 95%.'), width: field('Interval width', 'Full width.') },
      allocations: r => [['Observations', r.n]],
      assumptions: 'Independent observations with a known SD.', allocationRule: 'Smallest whole number of observations.',
      objectives: {
        'size-for-precision': {
          inputs: () => ['sd', 'confidence', 'width'], tuningFields: ['confidence', 'width'],
          normalize: raw => ({ sd: positive(raw, 'sd'), confidence: positive(raw, 'confidence'), width: positive(raw, 'width') }),
          solve: (_, p) => { const n = Math.ceil((2 * z(p.confidence) * p.sd / p.width) ** 2); return { n, total: n, width: width(p, n) }; },
          criterion: (p, r) => ({ achieved: r.width / 2, target: p.width / 2 }),
        },
      },
    };
  };
  if (typeof module !== 'undefined') module.exports = build;
  else globalThis.meanPrecision = build;
}
