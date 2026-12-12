'use strict';
// Arena links: what a shared result or a draft looks like in the address bar. Field ids are public;
// every form ever written must stay readable.
{
  const node = typeof module !== 'undefined';
  const { defaultObjective, objectiveFor } = node ? require('./calculate.js') : globalThis.StatFighter.calculate;
  // Version 1 asks for a sample size for power. Copies of the app from before objectives read it and
  // ignore the objective, so any other question is written as version 2, which they refuse instead
  // of answering the wrong question.
  const versions = ['1', '2'];

  // Only the inputs that count in the chosen mode, and the planning extras that mode shows.
  function write(method, raw, { objective = defaultObjective, run = false } = {}) {
    const inputs = method.activeInputs(raw, objective);
    for (const id of method.shownExtras(raw)) if (raw[id] !== undefined) inputs[id] = raw[id];
    return `#arena?${new URLSearchParams({ v: objective === defaultObjective ? '1' : '2', test: method.id, objective, ...inputs, ...(run ? { run: '1' } : {}) })}`;
  }

  // query: URLSearchParams. own: this device's draft for the method.
  // Returns null for a link without inputs, else { objective, draft, run, error }.
  // An input the link leaves out gets its default, as it always did. The exception is a link that
  // says the same as the device's own draft (a reload): then the values typed in other modes stay.
  function read(query, method, own = null) {
    const keys = Object.keys(method.defaults);
    if (!query.has('v') && !keys.some(key => query.has(key))) return null;
    let error = '', objective = query.get('objective') ?? objectiveFor(method);
    if (query.has('v') && !versions.includes(query.get('v'))) error = 'This arena link uses an unsupported version. Choose a fighter from Quick Select.';
    else if (!Object.hasOwn(method.objectives, objective)) error = 'This link asks a question that this fighter cannot answer. Check your inputs and calculate again.';
    if (!Object.hasOwn(method.objectives, objective)) objective = objectiveFor(method);
    let draft = { ...method.defaults };
    for (const key of keys) if (query.has(key)) draft[key] = query.get(key);
    if (method.modeFor(objective, draft.mode) !== draft.mode) { if (query.has('mode')) error = 'Unknown input mode in this link. Choose an input mode and check your values.'; draft.mode = method.modeFor(objective); }
    if (own && method.sameInputs(draft, own, objective)) {
      const shown = method.shownExtras(draft);
      draft = { ...own, ...Object.fromEntries(keys.filter(key => query.has(key) || shown.includes(key)).map(key => [key, draft[key]])) };
    }
    return { objective, draft, run: query.get('run') === '1', error };
  }

  const api = { write, read };
  if (node) module.exports = api;
  else globalThis.StatFighter.links = api;
}
