'use strict';
// A planning session: what is being typed, what was calculated and whether the two still belong
// together. It knows no page, no storage and no fighters. An interface creates one, tells it what the
// user did, and shows what it holds. Any number of sessions can exist side by side.
{
  const node = typeof module !== 'undefined';
  const links = node ? require('./links.js') : globalThis.StatFighter.links;
  const service = node ? require('./calculate.js') : globalThis.StatFighter.calculate;
  const reports = node ? require('./reports.js') : globalThis.StatFighter.reports;

  const several = node ? require('./scenarios.js') : globalThis.StatFighter.scenarios;

  // env: { methods, stats, protocol, rcode, version, disclaimer }
  //   changed()             called whenever something worth saving has changed
  //   warn(message, error)  called for failures that the user only sees as a short notice
  function createSession({ methods, stats, changed = () => {}, warn, ...rest }) {
    const env = { stats, calculate: service, warn, ...rest };
    let saved = {}, questions = {}, activeId = Object.keys(methods)[0];
    // Per method:
    //   draft      the inputs as typed, all modes and planning extras included
    //   kept       this device's own draft, set aside while someone else's link is shown
    //   outcome    the last checked record
    //   stale      the inputs have changed since
    //   objective  the question asked
    const states = new Map();
    const known = id => Object.hasOwn(methods, id);
    function stateOf(id) {
      if (!known(id)) throw new Error(`Unknown method ${id}.`);
      if (!states.has(id)) {
        const m = methods[id], draft = { ...m.defaults };
        for (const key of Object.keys(draft)) if (typeof saved[id]?.[key] === 'string') draft[key] = saved[id][key];
        const objective = Object.hasOwn(m.objectives, questions[id] ?? '') ? questions[id] : service.objectiveFor(m);
        draft.mode = m.modeFor(objective, draft.mode);
        states.set(id, { draft, kept: null, outcome: null, stale: false, objective });
      }
      return states.get(id);
    }
    const state = () => stateOf(activeId), method = () => methods[activeId];
    // After any edit the shown draft is this device's own, and a result no longer matches it.
    function touched(s, { stale = true } = {}) { if (stale && s.outcome) s.stale = true; s.kept = null; changed(); }

    // ---- Saving: plain data in and out; where it is kept is the interface's business. ----
    const snapshot = () => {
      const all = Object.keys(methods).map(id => [id, stateOf(id)]);
      return { activeId, drafts: Object.fromEntries(all.map(([id, s]) => [id, s.kept ?? s.draft])), objectives: Object.fromEntries(all.filter(([id, s]) => s.objective !== service.objectiveFor(methods[id])).map(([id, s]) => [id, s.objective])) };
    };
    function restore(data) {
      saved = data?.drafts ?? {}; questions = data?.objectives ?? {}; states.clear();
      if (known(data?.activeId)) activeId = data.activeId;
    }

    function select(id) { stateOf(id); activeId = id; changed(); }

    // ---- What the user did ----
    // Inputs of the form. changedId names a choice that may reset other fields.
    function edit(values, changedId = null) {
      const s = state(), m = method();
      for (const key of Object.keys(m.defaults)) if (Object.hasOwn(values, key)) s.draft[key] = values[key];
      if (changedId) m.fieldChanged?.(changedId, s.draft);
      touched(s);
    }
    // Another question about the same plan. The assumptions stay; the old answer goes. From a size to
    // its power, the size just found is the natural start, unless sizes were already typed in.
    function ask(objective) {
      const s = state(), m = method(), found = current() ? s.outcome : null;
      if (!Object.hasOwn(m.objectives, objective) || objective === s.objective) return;
      const ids = objective === service.givenSize ? (m.sizes ?? []).map(size => size.id) : [];
      if (found?.objective === service.defaultObjective && ids.every(id => s.draft[id] === m.defaults[id])) {
        const sizes = m.sizes?.length === 2 ? [found.result.n, found.result.n2] : [found.result.n];
        ids.forEach((id, i) => { s.draft[id] = String(sizes[i]); });
      }
      s.objective = objective; s.outcome = null; s.stale = false;
      s.draft.mode = m.modeFor(objective, s.draft.mode);
      touched(s);
    }
    // A planning extra: never part of the calculation, so a result stays current.
    function setExtra(id, value) { const s = state(); s.draft[id] = value; touched(s, { stale: false }); }
    // One value brought in from outside the form. It switches to a mode that uses the field.
    function place(id, field, value) {
      const s = stateOf(id), m = methods[id];
      s.draft[field] = value;
      // A field that the current question does not have belongs to the usual one.
      if (!m.modesFor(s.objective).some(mode => mode.fields.includes(field)) && !(field in m.activeInputs(s.draft, s.objective))) { s.objective = service.objectiveFor(m); s.draft.mode = m.modeFor(s.objective, s.draft.mode); s.outcome = null; s.stale = false; }
      const modes = m.modesFor(s.objective);
      if (!modes.find(mode => mode.id === s.draft.mode)?.fields.includes(field)) {
        const owner = modes.find(mode => mode.fields.includes(field));
        if (owner) s.draft.mode = owner.id;
      }
      touched(s);
    }
    function calculate() {
      const s = state(), answer = service.calculate({ method: activeId, objective: s.objective, inputs: s.draft }, { methods, stats });
      if (answer.ok) { s.outcome = answer.record; s.stale = false; }
      else if (answer.error.cause) warn?.('Calculation failed.', answer.error.cause);
      return answer;
    }

    // ---- Links ----
    // Shows a link's inputs, and its result when the link asks for one. Returns a message or ''.
    function open(query) {
      const s = state(), link = links.read(query, method(), s.kept ?? s.draft);
      if (link) {
        s.kept ??= s.draft; s.draft = link.draft; s.objective = link.objective;
        // The answer to another question is not an outdated answer to this one.
        if (s.outcome?.objective !== s.objective) s.outcome = null;
        s.stale = Boolean(s.outcome) && !method().sameInputs(s.draft, s.outcome.inputs, s.objective);
      }
      if (query.get('run') !== '1') return link?.error ?? '';
      s.outcome = null; s.stale = false;
      if (link?.error) return link.error;
      const answer = calculate();
      return answer.ok ? '' : answer.error.message;
    }
    const current = () => Boolean(state().outcome && !state().stale);
    // The address of what is shown: the result while it is current, otherwise the draft.
    const link = () => { const s = state(), run = current(); return links.write(method(), run ? report().raw : s.draft, { objective: s.objective, run }); };

    // ---- What there is to say ----
    const report = () => { const s = state(); return s.outcome && reports({ method: method(), record: s.outcome, draft: s.draft }, env); };
    // The checked parameters of the current draft, or null while it is incomplete or invalid.
    function parameters() { const s = state(); try { return method().objectives[s.objective].normalize(s.draft); } catch { return null; } }

    // What the assumptions amount to, such as an effect size from means and an SD. It ignores inputs
    // that the question does not ask for.
    function derived() {
      const { draft, objective } = state(), m = method();
      const own = m.objectives[objective];
      if (own.derive) return own.derive(draft);
      return m.derive(m.objectives[objective].complete?.(draft) ?? draft, objective);
    }

    // ---- Several values of one or two inputs, around the current result ----
    const variable = () => { const s = state(); return s.outcome ? several.variable(method(), s.outcome.inputs, s.outcome.objective) : []; };
    const suggest = id => { const s = state(); return several.suggest(method(), s.outcome.inputs, s.outcome.objective, id); };
    const preferred = () => { const s = state(); return several.preferred(method(), s.outcome.inputs, s.outcome.objective); };
    // first, second: { id, text }. The table belongs to the current result; see scenarios.js.
    function vary(first, second = null) {
      if (!current()) return { ok: false, error: { field: 'first', message: 'Calculate first, then vary the result.' } };
      return several.scenarios({ method: method(), base: state().outcome, first, second }, { methods, stats, warn });
    }

    // Unusual but valid inputs. Advisory only; never blocks a calculation.
    function advice() {
      const m = method(), p = parameters(), out = [];
      if (!p) return out;
      const record = current() ? state().outcome : null;
      if (['d', 'dᶻ'].includes(m.effectSymbol) && Math.abs(p.effect) > 1) out.push(`${m.effectSymbol} = ${Number(Math.abs(p.effect).toPrecision(3))} is a huge effect. Most real treatments land well below 1. Is this optimistic?`);
      // The power asked for, or the power found.
      const power = service.objectives[state().objective].relation ? p.power : record?.summary.criterion.measure === 'power' ? record.summary.criterion.achieved : undefined;
      if (power < .8) out.push(`Power ${(power * 100).toFixed(2)}% misses a real effect more than one time in five.`);
      if (p.ratio !== undefined && (p.ratio > 3 || p.ratio < 1 / 3)) out.push(`Allocation beyond 3:1 buys the same ${service.objectives[state().objective].measure === 'power' ? 'power' : 'precision'} with a lot more total sample.`);
      if (!m.marginPlanning && p.alpha > .05) out.push(`Alpha ${p.alpha} is lenient. Check what your field and reviewers accept.`);
      const { groups, unit } = record?.summary ?? { groups: [] };
      if (groups.length) {
        const smallest = Math.min(...groups.map(g => g.size));
        if (smallest < 10) out.push(`Only ${smallest} ${groups.length > 1 ? 'per group' : unit}. Approximations and normality checks get shaky this small.`);
      }
      out.push(...(m.advice?.(p, record?.result ?? null) ?? []));
      return out;
    }

    return {
      get activeId() { return activeId; }, get method() { return method(); }, get state() { return state(); },
      stateOf, snapshot, restore, select, ask, edit, derived, setExtra, place, calculate, open, current, link, report, variable, preferred, suggest, vary, parameters, advice,
    };
  }

  if (node) module.exports = createSession;
  else globalThis.StatFighter.createSession = createSession;
}
