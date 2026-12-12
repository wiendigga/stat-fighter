'use strict';
// The one way from inputs to a result. A request names a method, the question asked (the objective)
// and the inputs; the answer is a checked record or a coded error. The form, links, the what-if
// table, the golden record and the R checks all come through here. This file knows no page, no
// storage, no fighters and no particular method, and it never assumes that a design has power.
{
  // The questions a method can answer. A method lists the ones it supports under `objectives` and
  // supplies for each: inputs(raw), normalize(raw), solve(stats, p) and criterion(p, r).
  //   measure   what the criterion is about
  //   relation  how the achieved value must compare with the target; none when nothing is targeted
  const objectives = {
    'size-for-power': { label: 'sample size', solvesFor: 'size', measure: 'power', relation: 'at-least' },
    'power-at-size': { label: 'power', solvesFor: 'power', measure: 'power' },
    'size-for-precision': { label: 'sample size for precision', solvesFor: 'size', measure: 'halfWidth', relation: 'at-most' },
  };
  const defaultObjective = 'size-for-power', givenSize = 'power-at-size';
  // What a method is asked when nobody says otherwise.
  const objectiveFor = method => Object.hasOwn(method.objectives, defaultObjective) ? defaultObjective : Object.keys(method.objectives)[0];
  // What a size counts. 'units' is for sizes brought in from elsewhere, whose unit is not known here.
  const kinds = ['participants', 'pairs', 'events', 'cases', 'units'];

  // Covers rounding in the numerical integration, not the user's target.
  const tolerance = 1e-9;
  const validCount = value => Number.isInteger(value) && value >= 1;
  const percent = value => `${(100 * value).toFixed(2)}%`;
  const decimal = value => String(Number(value.toPrecision(6)));
  //   label   heading for the achieved value;  format  the value as text
  //   share   true when the value is a proportion that a meter can show
  const measures = {
    power: { noun: 'power', label: 'ACHIEVED POWER', format: percent, share: true, valid: v => Number.isFinite(v) && v >= 0 && v <= 1, missed: (a, t) => `reaches ${percent(a)} power, below the target of ${percent(t)}` },
    halfWidth: { noun: 'precision', label: 'HALF WIDTH', format: value => `± ${decimal(value)}`, share: false, valid: v => Number.isFinite(v) && v > 0, missed: (a, t) => `gives a half width of ${decimal(a)}, above the target of ${decimal(t)}` },
  };
  const refuse = (code, message) => { throw Object.assign(new RangeError(message), { code }); };

  // The last gate before a result may be shown, saved, shared or exported. Returns the summary:
  // { kind, unit, total, groups: [{ label, size }], looks?, criterion: { measure, relation?, target?, achieved } }
  function accept(method, objectiveId, p, r) {
    const { measure, relation } = objectives[objectiveId], { noun, valid, missed } = measures[measure];
    const { achieved, target } = r ? method.objectives[objectiveId].criterion(p, r) : {};
    if (!valid(achieved)) refuse('numerical', `The ${noun} of this design could not be computed. Check for extreme inputs.`);
    const summary = { ...method.describe(p, r), criterion: { measure, ...(relation ? { relation, target } : {}), achieved } };
    const { total, groups, looks } = summary;
    if (!validCount(total) || groups.some(g => !validCount(g.size)) || (groups.length && groups.reduce((sum, g) => sum + g.size, 0) !== total)) refuse('numerical', 'This design did not give valid whole-number sizes. Check for extreme inputs.');
    if (looks && (looks.at(-1) !== total || looks.some((n, k) => !validCount(n) || (k && n <= looks[k - 1])))) refuse('infeasible', 'The interim looks of this design cannot be told apart after rounding.');
    if (relation && !(relation === 'at-least' ? achieved >= target - tolerance : achieved <= target + tolerance)) refuse('below-target', `The best design found ${missed(achieved, target)}, so it is not reported as a result.`);
    return summary;
  }

  // From parameters that are already checked (the what-if table changes one of them). Throws.
  function solve(method, objectiveId, parameters, stats) {
    const result = method.objectives[objectiveId].solve(stats, parameters);
    return { result, summary: accept(method, objectiveId, parameters, result) };
  }

  const failed = (code, message, field = null, cause) => ({ ok: false, error: { code, field, message, ...(cause ? { cause } : {}) } });

  // request: { method: id, objective?: id, inputs: { mode, … } as text, as typed }
  // Returns { ok: true, record } or { ok: false, error: { code, field, message } }; never throws.
  function calculate({ method: id, objective: objectiveId = defaultObjective, inputs }, { methods, stats }) {
    const method = Object.hasOwn(methods, id) ? methods[id] : null;
    if (!method) return failed('unknown-method', 'This method is not available.');
    if (!Object.hasOwn(method.objectives, objectiveId)) return failed('unknown-objective', `${method.name} cannot answer this question.`);
    try {
      const parameters = method.objectives[objectiveId].normalize(inputs);
      const { result, summary } = solve(method, objectiveId, parameters, stats);
      return { ok: true, record: { method: id, methodVersion: method.version, engine: stats.version, objective: objectiveId, inputs: method.activeInputs(inputs, objectiveId), parameters, result, summary } };
    } catch (error) {
      if (error instanceof RangeError) return failed(error.code ?? 'invalid-input', error.message, error.field);
      return failed('internal', 'The calculation failed unexpectedly. Please check your inputs.', null, error);
    }
  }

  const api = { calculate, solve, objectives, measures, defaultObjective, givenSize, objectiveFor, kinds };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.StatFighter.calculate = api;
}
