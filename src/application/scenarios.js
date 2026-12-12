'use strict';
// Several parameter values: the same question asked again with one or two inputs varied. Every
// combination is a calculation of its own through calculate.js, with its own checks, so one that
// fails leaves the others alone. All inputs that are not varied stay exactly as typed: with means
// and an SD entered, varying the SD keeps the difference in units and changes the effect size.
{
  const node = typeof module !== 'undefined';
  const service = node ? require('./calculate.js') : globalThis.StatFighter.calculate;
  const limits = { first: 12, second: 5 };
  const same = (a, b) => Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b));
  const tidy = x => Number(x.toPrecision(12));

  // The inputs that can take several values: the numbers that count in this mode.
  function variable(method, inputs, objective) {
    const repeat = method.modesFor(objective).find(mode => mode.id === inputs.mode)?.repeat;
    // Inputs that only work together cannot vary alone: those a method names, and a number of groups
    // that decides which group means are asked for.
    const tied = method.tied?.(inputs) ?? [];
    return Object.keys(method.activeInputs(inputs, objective))
      .filter(id => !['mode', 'alternative', repeat?.count, ...tied].includes(id) && !method.fieldView(id, inputs, objective).options)
      .map(id => ({ id, label: method.fieldView(id, inputs, objective).label }));
  }

  // The input to offer first: the variability if this mode asks for one, else the effect.
  function preferred(method, inputs, objective) {
    const ids = variable(method, inputs, objective).map(x => x.id), own = method.inputFields(inputs, objective).filter(id => ids.includes(id));
    return own.find(id => /^(sd|cv)/i.test(id)) ?? own[0] ?? ids[0];
  }
  // Values to start from: the usual ones for this field, or two round steps of about 10% either way.
  // Values that the method would refuse at once are left out.
  function suggest(method, inputs, objective, id) {
    const f = method.fieldView(id, inputs, objective), here = Number(inputs[id]), share = f.min >= 0 && f.max <= 1;
    const raw = here === 0 ? .1 : share ? .25 * Math.min(here, 1 - here) : .1 * Math.abs(here), unit = 10 ** Math.floor(Math.log10(raw)), m = raw / unit;
    const step = Math.max(unit * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10), Number(f.step) === 1 ? 1 : 0);
    const around = [-2, -1, 1, 2].map(k => Number((here + k * step).toPrecision(6)));
    const accepted = x => { try { method.objectives[objective].normalize({ ...inputs, [id]: String(x) }); return true; } catch { return false; } };
    return [here, ...(f.presets?.map(Number) ?? around).filter(x => !same(x, here) && accepted(x))].sort((a, b) => a - b).join(', ');
  }

  // "8, 10, 12" or "8 10 12", "8 to 14 by 2", and "0,4; 0,5" with decimal commas. Returns sorted
  // numbers without repeats, or throws a RangeError to show.
  function parseValues(text, max) {
    const fail = message => { throw new RangeError(message); }, source = String(text ?? '').trim();
    if (!source) fail('Enter the values to try, for example 8, 10, 12.');
    let values;
    const range = source.replaceAll(',', '.').match(/^(\S+)\s+to\s+(\S+)\s+by\s+(\S+)$/i);
    if (range) {
      const [from, to, by] = range.slice(1).map(Number);
      if (![from, to, by].every(Number.isFinite) || !(by > 0) || to < from) fail('Write a range as: 8 to 14 by 2.');
      const steps = Math.floor((to - from) / by + 1e-9);
      if (steps >= max) fail(`That makes more than ${max} values. Use a larger step.`);
      values = Array.from({ length: steps + 1 }, (_, i) => tidy(from + i * by));
    } else {
      // "0,4 0,5" and "0,4, 0,5" could be two numbers or four: ask instead of guessing.
      if (!source.includes(';') && (/(?:^|[\s,])-?0,\d/.test(source) || (/\d,\d/.test(source) && /\d\s+[-.\d]/.test(source)))) fail('Write decimals with a point, or separate the values with semicolons.');
      const parts = source.includes(';') ? source.split(';').map(x => x.trim().replace(',', '.')) : source.split(/[,\s]+/);
      const odd = parts.find(x => x !== '' && !Number.isFinite(Number(x)));
      if (odd !== undefined) fail(`“${odd}” is not a number.`);
      values = parts.filter(Boolean).map(Number);
    }
    values = values.sort((a, b) => a - b).filter((x, i, all) => !i || !same(x, all[i - 1]));
    if (!values.length) fail('Enter the values to try, for example 8, 10, 12.');
    if (values.length > max) fail(`At most ${max} values here.`);
    return values;
  }

  // base: the checked record to vary. first, second: { id, text }; second may be missing.
  // Returns { ok: false, error: { field, message } } or { ok: true, table }. Nothing is calculated
  // yet: table.step() does one combination and says whether more are left, so an interface can show
  // progress and stay responsive.
  function scenarios({ method, base, first, second = null }, env) {
    const inputs = base.inputs, objective = base.objective, choices = variable(method, inputs, objective);
    const axes = [];
    for (const [field, axis] of [['first', first], ['second', second]]) {
      if (!axis?.id) continue;
      const choice = choices.find(x => x.id === axis.id);
      if (!choice) return { ok: false, error: { field, message: 'Choose an input to vary.' } };
      if (axes[0]?.id === axis.id) return { ok: false, error: { field, message: 'Choose two different inputs.' } };
      try { axes.push({ ...choice, values: parseValues(axis.text, limits[field]) }); }
      catch (error) { if (!(error instanceof RangeError)) throw error; return { ok: false, error: { field, message: error.message } }; }
    }
    if (!axes.length) return { ok: false, error: { field: 'first', message: 'Choose an input to vary.' } };
    const [a, b] = axes, ask = service.objectives[objective];
    const cells = a.values.flatMap(x => (b?.values ?? [null]).map(y => {
      const values = b ? [x, y] : [x];
      return { values, current: axes.every((axis, i) => same(Number(inputs[axis.id]), values[i])), done: false };
    }));
    let next = 0;
    function step() {
      if (next >= cells.length) return false;
      const cell = cells[next++], own = { ...inputs, ...Object.fromEntries(axes.map((axis, i) => [axis.id, String(cell.values[i])])) };
      const answer = service.calculate({ method: method.id, objective, inputs: own }, env);
      if (answer.error?.cause) env.warn?.('Calculation failed.', answer.error.cause);
      Object.assign(cell, { done: true, inputs: own, ...(answer.ok ? { record: answer.record, summary: answer.record.summary } : { error: answer.error.message }) });
      return next < cells.length;
    }
    const at = (i, j = 0) => cells[i * (b?.values.length ?? 1) + j];

    // One line per combination with all its inputs, so the table can be read without the app.
    function csv() {
      const quote = value => /[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value);
      const { label } = service.measures[ask.measure], ids = Object.keys(inputs).filter(id => id !== 'mode');
      const most = cells.reduce((best, c) => (c.summary?.groups.length ?? 0) > best.length ? c.summary.groups : best, []);
      const name = label[0] + label.slice(1).toLowerCase(), unit = base.summary.unit;
      const header = ['Method', 'Input mode', ...ids.map(id => method.fieldView(id, inputs, objective).label ?? 'Alternative'), `Total (${unit})`, ...most.map(g => `${g.label} (${unit})`), name, 'Problem'];
      const rows = cells.map(c => [method.textsFor(objective).name, method.modesFor(objective).find(mode => mode.id === inputs.mode).label, ...ids.map(id => c.inputs?.[id] ?? ''),
        c.summary?.total ?? '', ...most.map((_, i) => c.summary?.groups[i]?.size ?? ''), c.summary?.criterion.achieved ?? '', c.error ?? '']);
      return [header, ...rows].map(row => row.map(quote).join(',')).join('\n');
    }
    return { ok: true, table: { base, axes, cells, at, step, csv, solvesFor: ask.solvesFor, measure: ask.measure, get done() { return next >= cells.length; } } };
  }

  const api = { scenarios, variable, preferred, suggest, parseValues, limits };
  if (node) module.exports = api;
  else globalThis.StatFighter.scenarios = api;
}
