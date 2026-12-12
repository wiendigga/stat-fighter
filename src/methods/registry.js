'use strict';
// How a method is described, and the list of methods an app offers. A method needs no fighter: menus
// are the interface's business. See docs/adding-a-method.md.
{
  const node = typeof module !== 'undefined';
  const service = node ? require('../application/calculate.js') : globalThis.StatFighter.calculate;
  // ---- Helpers for fields and for reading what was typed ----
  const fail = (field, message) => { const error = new RangeError(message); error.field = field; throw error; };
  const number = (raw, key, label) => {
    if (raw[key] == null || !String(raw[key]).trim() || !Number.isFinite(Number(raw[key]))) fail(key, `Enter a finite number for ${label}.`);
    return Number(raw[key]);
  };
  const positive = (raw, key, label) => {
    const value = number(raw, key, label);
    if (value <= 0) fail(key, `${label} must be greater than zero.`);
    return value;
  };
  const numeric = (label, hint, extra = {}) => ({ label, hint, step: 'any', ...extra });
  const commonFields = {
    alpha: numeric('Alpha · α', '0.05 means a 5% Type I error rate.', { min: 0.0001, max: 0.2, presets: ['0.01', '0.05', '0.1'] }),
    power: numeric('Target power', '0.80 means 80% power.', { min: 0.5, max: 0.999, presets: ['0.8', '0.9', '0.95'] }),
  };
  const sdField = (label = 'Population SD', hint = 'Positive population standard deviation.') => numeric(label, hint, { min: 0 });

  // A method that would fail later, in front of a user, is refused here and all its gaps are named.
  function check(method) {
    const problems = [], need = (ok, problem) => { if (!ok) problems.push(problem); }, text = value => typeof value === 'string' && value !== '';
    for (const part of ['id', 'name', 'unit', 'totalLabel']) need(text(method[part]), `no ${part}`);
    need(typeof method.allocations === 'function', 'no allocations()');
    need(typeof method.kind === 'function' || service.kinds.includes(method.kind), `unknown kind ${method.kind}`);
    const modes = method.modes ?? [], defaults = method.defaults ?? {}, ids = modes.map(mode => mode.id);
    need(modes.length, 'no input modes'); need(new Set(ids).size === ids.length, 'two input modes with the same id');
    need(ids.includes(defaults.mode), 'its default mode is not one of its modes');
    const objectives = Object.entries(method.objectives);
    need(objectives.length, 'a method needs at least one objective');
    for (const [id, objective] of objectives) {
      need(Object.hasOwn(service.objectives, id), `unknown objective ${id}`);
      for (const part of ['inputs', 'normalize', 'solve', 'criterion']) need(typeof objective[part] === 'function', `objective ${id} lacks ${part}()`);
    }
    const tuning = objectives.flatMap(([id]) => method.tuningFor(id));
    const used = [...method.designFields, ...modes.flatMap(mode => [...(mode.fields ?? []), ...(mode.repeat ? Array.from({ length: mode.repeat.max }, (_, i) => `${mode.repeat.prefix}${i + 1}`) : [])]), ...tuning, ...(method.extraFields ?? [])];
    for (const id of new Set(used)) { need(method.fields[id]?.label, `no field ${id}`); need(typeof defaults[id] === 'string', `no default for ${id}`); }
    if (method.signed) need(typeof defaults.alternative === 'string', 'no default for alternative');
    if (problems.length) throw new Error(`Method ${method.id ?? '(without id)'} is incomplete: ${problems.join('; ')}.`);
  }

  const built = new WeakSet();
  // Builds a method from its description, without listing it. Every method answers at least one
  // question. One with a `solve` answers "which size for this power?", derived here from its fields;
  // further objectives are given in full under `objectives` (see src/application/calculate.js).
  function define(spec) {
    const objectives = {
      ...(spec.solve ? { [service.defaultObjective]: {
        inputs: raw => [...method.shownDesignFields(raw), ...method.inputFields(raw), ...method.tuningFields, ...(method.signed ? ['alternative'] : [])],
        normalize: raw => method.normalize(raw),
        solve: (stats, p) => spec.solve(stats, p, spec.id),
        criterion: (p, r) => ({ achieved: r.power, target: p.power }),
      } } : {}),
      ...spec.objectives,
    };
    const method = {
      version: '1', designFields: [], tuningFields: ['alpha', 'power'], kind: 'participants',
      ...spec,
      objectives,
      fields: { ...commonFields, ...spec.fields },
      // The ids of the inputs that count in the chosen mode, with their values as typed. Values kept
      // for other modes are left out. Links, the record and the stale check all use this list.
      activeInputs(raw, objective = service.defaultObjective) {
        return Object.fromEntries(['mode', ...this.objectives[objective].inputs(raw)].filter(id => raw[id] !== undefined).map(id => [id, raw[id]]));
      },
      sameInputs(a, b, objective) { return JSON.stringify(this.activeInputs(a, objective)) === JSON.stringify(this.activeInputs(b, objective)); },
      // The fields that set the question's demands: alpha and power, or a confidence level and a width.
      tuningFor(objective) { return this.objectives[objective].tuningFields ?? (objective === service.defaultObjective ? this.tuningFields : []); },
      // What a result counts, for anything that must not guess it from labels: kind (see
      // service.kinds), unit, total and the groups that add up to it. Groups are empty when the size
      // is not a sum of planned groups: events and cases fall as they may.
      describe(p, r) {
        const kind = typeof this.kind === 'function' ? this.kind(p) : this.kind;
        const groups = this.groupSizes ? this.groupSizes(p, r) : ['participants', 'pairs'].includes(kind) ? this.allocations(r, p).slice(0, r.n2 ? 2 : 1) : [];
        return { kind, unit: this.labelsFor(p).unit, total: r.total, groups: groups.map(([label, size]) => ({ label, size })), ...(r.looks ? { looks: r.looks } : {}) };
      },
      // Further numbers that tables, protocol text and R code share, by stable name. Labels are
      // for readers only: nothing looks a number up by its label.
      details: () => ({}),
      ...(spec.details ? { details: spec.details } : {}),
      normalize(raw) {
        if (!this.modes.some(mode => mode.id === raw.mode)) fail('mode', 'Choose an input mode.');
        const design = this.design(raw);
        const effect = this.effect(raw, design);
        const range = this.effectRange ?? { min: 0.001, max: 5, label: this.signed ? 'The absolute effect size' : 'Cohen’s f' };
        const magnitude = this.signed ? Math.abs(effect) : effect;
        if (!Number.isFinite(effect) || magnitude < range.min || magnitude > range.max) {
          fail(raw.mode === 'effect' ? 'effect' : this.effectErrorField, `${range.label} must be between ${range.min} and ${range.max}.`);
        }
        const parameters = { ...design, effect };
        for (const id of this.tuningFields) {
          const f = this.fields[id], value = number(raw, id, f.label);
          if (value < f.min || value > f.max) fail(id, `${f.label} must be between ${f.min} and ${f.max}.`);
          parameters[id] = value;
        }
        if (this.signed) {
          if (!['two-sided', 'greater', 'less'].includes(raw.alternative)) fail('alternative', 'Choose an alternative hypothesis.');
          if ((raw.alternative === 'greater' && effect < 0) || (raw.alternative === 'less' && effect > 0)) fail('alternative', `The effect sign must match the chosen direction: ${this.signConvention}.`);
          parameters.alternative = raw.alternative;
        }
        if (this.validateParameters) this.validateParameters(parameters, raw);
        return parameters;
      },
      derive(raw) {
        if (!this.effect) return '';
        if (raw.mode === 'effect') return this.effectHint;
        try {
          const effect = this.effect(raw, this.design(raw));
          if (!Number.isFinite(effect)) return 'Check the effect inputs.';
          return `DERIVED ${this.effectSymbol} = ${Number(effect.toPrecision(7))} · ${this.formulaFor?.(raw) ?? this.formula}`;
        } catch (error) { return error.message; }
      },
      inputFields(raw) {
        const mode = this.modes.find(mode => mode.id === raw.mode);
        if (!mode) return [];
        if (!mode.repeat) return mode.fields;
        const { count, prefix, min, max } = mode.repeat, n = Number(raw[count]);
        return [...mode.fields, ...Array.from({ length: Number.isInteger(n) && n >= min && n <= max ? n : 0 }, (_, i) => `${prefix}${i + 1}`)];
      },
      // A method may relabel or hide a field depending on other inputs (fieldFor); the arena and
      // the receipt both read fields through fieldView, and hidden design fields are skipped.
      fieldView(id, raw) { return { ...this.fields[id], ...(this.fieldFor?.(id, raw) ?? {}) }; },
      shownDesignFields(raw) { return this.designFields.filter(id => !this.fieldView(id, raw).hidden); },
      // Extras shown after a result. A method may choose them per input mode (extrasFor: Bell and
      // Towel show the dropout allowance for participants, the enrolment step for events). Every
      // extra key stays out of activeInputs, so editing one never stales a result.
      get extraKeys() { return [...(this.dropout === false ? [] : ['dropout']), ...(this.extraFields ?? [])]; },
      shownExtras(raw) { return this.extrasFor?.(raw) ?? this.extraKeys; },
      // Result labels and unit; a method whose unit depends on the input mode overrides them (labels).
      labelsFor(raw) { return { unit: this.unit, totalLabel: this.totalLabel, scoreLabel: this.scoreLabel ?? 'REQUIRED SAMPLE SIZE', extraTitle: this.extraTitle ?? 'PLANNING EXTRAS', countNote: `Complete, analyzable ${this.unit}.`, ...(this.labels?.(raw) ?? {}) }; },
      receipt(raw, parameters, result, objective = service.defaultObjective) {
        const rows = [['Input mode', this.modes.find(mode => mode.id === raw.mode).label]];
        for (const id of [...this.shownDesignFields(raw), ...this.inputFields(raw)]) rows.push([this.fieldView(id, raw).label, raw[id]]);
        if (objective === service.defaultObjective) rows.push([`Effect ${this.effectSymbol} / alpha`, `${parameters.effect} / ${parameters.alpha}`]);
        else for (const id of this.tuningFor(objective)) rows.push([this.fieldView(id, raw).label, raw[id]]);
        if (this.signed) rows.push(['Alternative', parameters.alternative]);
        if (this.calculationNote) rows.push(['Calculation model', this.calculationNote]);
        // A method that plans cases has an allocation but no group sizes, so no actual ratio to report.
        if (parameters.ratio !== undefined) rows.push([this.ratioLabel ?? 'Requested n₂ / n₁', parameters.ratio]);
        if (parameters.ratio !== undefined && result.n2) rows.push(['Actual n₂ / n₁', (result.n2 / result.n).toFixed(4)]);
        if (this.additionalReceipt) rows.push(...this.additionalReceipt(raw, parameters, result));
        return rows;
      },
    };
    // For callers that hold a method and only want its sample size. Throws when there is none.
    if (spec.solve) method.solve = (stats, parameters) => service.solve(method, service.defaultObjective, parameters, stats).result;
    if (spec.derive) method.derive = spec.derive;
    if (spec.receipt) method.receipt = spec.receipt;
    // Dropout allowance is an optional display-only line on the result; the verified number never changes.
    if (method.dropout !== false) method.defaults = { ...method.defaults, dropout: '0' };
    check(method); built.add(method);
    return method;
  }

  // A list of methods: a plain object by id, so callers can look one up or go through them in order.
  function createRegistry() {
    const methods = {};
    // Takes a description, or a method that is already built (by define).
    function register(spec) {
      const method = built.has(spec) ? spec : define(spec);
      if (Object.hasOwn(methods, method.id)) throw new Error(`There is already a method ${method.id}.`);
      return methods[method.id] = method;
    }
    Object.defineProperties(methods, { define: { value: define }, register: { value: register } });
    return { methods, register };
  }

  const api = { define, createRegistry, inputs: { fail, number, positive, numeric, sdField } };
  if (node) module.exports = api;
  else globalThis.StatFighter.registry = api;
}
