'use strict';
// From a planned size to the number of people to enrol. Plain arithmetic on numbers: no text, no
// formatting, no page. Optional second steps; none of them changes the planned size.
{
  // Guards against a ceiling that rounds up only because of floating-point noise.
  const up = value => Math.ceil(value - 1e-9);
  const tooMany = message => { throw Object.assign(new RangeError(message), { code: 'infeasible' }); };

  // Enough in every group that the planned size remains after a proportion d drops out.
  function withDropout({ total, groups }, d) {
    if (!groups.length) return { total: up(total / (1 - d)), groups: [] };
    const sizes = groups.map(g => up(g.size / (1 - d)));
    return { total: sizes.reduce((a, b) => a + b, 0), groups: sizes };
  }

  // Enough that the expected number of observed events at the end of follow-up is the target:
  // exponential event and loss times, uniform accrual, then additional follow-up for everyone.
  // hr is group 1 / group 2; controlMedian belongs to group 2; loss is a proportion per time unit.
  function fromEvents({ events, hr, allocation, controlMedian, accrual, followUp, loss }, stats) {
    const control = Math.LN2 / controlMedian, dropoutHazard = -Math.log1p(-loss);
    const observed = hazard => stats.eventProbability({ hazard, dropoutHazard, accrual, followUp });
    const eventProbability = [observed(hr * control), observed(control)];
    const overall = allocation * eventProbability[0] + (1 - allocation) * eventProbability[1], participants = up(events / overall);
    if (!Number.isSafeInteger(participants)) tooMany('Almost no events are expected with these times, so enrolment cannot be calculated.');
    const first = Math.round(participants * allocation);
    return { participants, groups: [first, participants - first], eventProbability, overall };
  }

  // Vaccine trials: from cases to evaluable and enrolled participants. ratio is vaccine : placebo.
  function fromCases({ cases, ve, ratio, attackRate, nonEvaluable }) {
    const perPerson = (ratio * attackRate * (1 - ve) + attackRate) / (1 + ratio);
    const evaluable = up(cases / perPerson), participants = up(evaluable / (1 - nonEvaluable));
    if (!Number.isSafeInteger(participants)) tooMany('The placebo attack rate is too small to calculate enrolment.');
    const vaccinated = Math.round(participants * ratio / (1 + ratio));
    return { participants, groups: [vaccinated, participants - vaccinated], evaluable, perPerson };
  }

  const api = { withDropout, fromEvents, fromCases };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.StatFighter.enrolment = api;
}
