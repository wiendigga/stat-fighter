'use strict';
// The arena reads as a round in progress. The fighter's bar is power, The Null's bar is the type II
// error that remains, and the clock shows alpha. The verified result is written to the live region
// at once; the fight sequence is decoration on top of it, skippable and absent without effects.
{
  const kit = globalThis.StatFighter.kit;
  const { content, session, escape, fmt, pct } = kit;
  const { convert, calculate } = globalThis.StatFighter;
  let arenaError = '';
  let fightTimers = [];
  let finishFight = null;
  let stepWired = false;

  const questions = { 'size-for-power': 'Sample size', 'power-at-size': 'Power at my size', 'size-for-precision': 'Size for a precision' };

  // ---- Fields ----
  // Number fields get their own ▼ ▲ buttons and arrow keys, driven by methods.stepValue: one
  // ladder for every field (proportions toward the nearer end, other values by ~5–10%). The
  // browser's spinner is hidden because it can only step by a fixed amount.
  const bounds = f => `${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}`;
  const numberInput = (attrs, f, value, label) => `<div class="j-num"><button type="button" class="j-step" data-step="-1" tabindex="-1" aria-label="Decrease ${escape(label)}">▼</button><input ${attrs} type="number" step="any" inputmode="decimal"${bounds(f)} value="${escape(value)}"><button type="button" class="j-step" data-step="1" tabindex="-1" aria-label="Increase ${escape(label)}">▲</button></div>`;
  function stepInput(input, direction) {
    const m = kit.method, id = input.name;
    const f = id === 'dropout' ? { min: 0, max: .9 } : m.fieldView(id, kit.state.draft, kit.state.objective);
    const next = kit.methods.stepValue(input.value, direction, f);
    if (next === null) return;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function field(id, extra = false) {
    const m = kit.method, f = m.fieldView(id, kit.state.draft, kit.state.objective), value = kit.state.draft[id];
    if (f.hidden) return '';
    const attrs = `id="j-${id}" name="${id}" ${extra ? `data-extra="${id}"` : 'required'} aria-describedby="j-hint-${id}"`;
    const control = f.options
      ? `<select ${attrs}>${f.options.map(option => `<option value="${escape(option.value)}" ${value === option.value ? 'selected' : ''}>${escape(option.label)}</option>`).join('')}</select>`
      : numberInput(attrs, f, value, f.label);
    const link = convert?.links[m.id]?.[id], convertLink = link ? `<a class="j-text-link j-convert-link" href="#convert?${new URLSearchParams({ tool: link[0], to: `${m.id}.${id}` })}" aria-label="Convert a value for ${escape(f.label)} in the Training Room">convert ⇄</a>` : '';
    return `<div class="j-field"><div class="j-field-label"><label for="j-${id}">${f.label}</label>${kit.helpButton(id, `Help with ${f.label}`)}</div>${control}<small id="j-hint-${id}">${f.hint}</small>${convertLink}${f.presets ? `<div class="j-presets" aria-label="${f.label} presets">${f.presets.map(v => `<button type="button" data-preset="${id}:${v}" aria-label="Set ${f.label} to ${v}">${v}</button>`).join('')}</div>` : ''}</div>`;
  }
  const designFields = () => kit.method.designFields.map(id => field(id)).join('');
  const tuningFields = () => kit.method.tuningFor(kit.state.objective, kit.state.draft).map(id => field(id)).join('');
  function effectFields() {
    const m = kit.method, selected = m.modesFor(kit.state.objective).find(mode => mode.id === kit.state.draft.mode);
    return `<div class="j-fields effect-fields${selected?.repeat ? ' j-repeat-fields' : ''}">${m.inputFields(kit.state.draft, kit.state.objective).map(id => field(id)).join('')}</div>${selected?.repeat ? '<p class="j-small">All group means have equal weight. Change the group count above; hidden group values are retained.</p>' : ''}`;
  }

  // Life bars stand for power and type II error, and some taunts are about power. A question that is
  // not about power has neither.
  const objective = () => calculate.objectives[kit.state.objective];
  const aboutPower = () => objective().measure === 'power';
  // Finding a size always wins: the size is whatever it takes. At a size that was given, the fight can
  // be lost, and then nobody celebrates.
  const asksPower = () => objective().solvesFor === 'power';
  const won = () => !asksPower() || kit.state.outcome.summary.criterion.achieved >= .8;
  const taunts = () => aboutPower() ? content.cpu.taunts : content.cpu.taunts.filter(line => !/power/i.test(line));

  // ---- Corner: advice, the fighter's line and The Null's ----
  const resultLine = () => kit.pick(!aboutPower() ? content.lines.precise : won() ? kit.pool(kit.fighter, 'resultTitle') : content.lines.underpowered);
  function bubbleText() {
    const f = kit.fighter, s = kit.state;
    if (arenaError) return { text: arenaError, tone: 'error' };
    if (s.outcome && s.stale) return { text: kit.pick(content.lines.stale), tone: 'stale' };
    if (s.outcome) return { text: resultLine(), tone: won() ? 'win' : 'advice' };
    const tip = session.advice()[0];
    return tip ? { text: tip, tone: 'advice' } : { text: kit.pick(kit.pool(f, 'waiting')), tone: '' };
  }
  // The Null's corner: a taunt while waiting, a grudging line after a fresh result, silent otherwise.
  function nullText() {
    const s = kit.state;
    if (arenaError || (s.outcome && s.stale)) return '';
    return s.outcome && won() ? kit.pick(aboutPower() ? content.cpu.defeats : content.lines.nullPrecise, 2) : kit.pick(taunts(), 1);
  }
  function refreshCorner() {
    const bubble = kit.root.querySelector('#j-bubble'), b = bubbleText();
    if (bubble) { bubble.textContent = b.text; bubble.dataset.tone = b.tone; }
    const nullBubble = kit.root.querySelector('#j-null-bubble'), taunt = nullText();
    if (nullBubble) { nullBubble.textContent = taunt; nullBubble.hidden = !taunt; }
    const box = kit.root.querySelector('#j-advice'), tips = session.advice();
    if (box) { box.hidden = !tips.length; box.querySelector('ul').innerHTML = tips.map(t => `<li>${escape(t)}</li>`).join(''); }
    const clock = kit.root.querySelector('#j-clock b');
    if (clock) clock.textContent = kit.state.draft.alpha;
  }

  // ---- Life bars ----
  function bars() {
    const s = kit.state, you = kit.root.querySelector('#j-you-bar'), cpu = kit.root.querySelector('#j-null-bar');
    if (!you) { kit.root.querySelector('.j-ring')?.classList.toggle('stale', Boolean(s.outcome && s.stale)); return; }
    const ring = kit.root.querySelector('.j-ring');
    ring.classList.toggle('stale', Boolean(s.outcome && s.stale));
    if (s.outcome) {
      const power = s.outcome.result.power;
      you.style.width = `${power * 100}%`; cpu.style.width = `${(1 - power) * 100}%`;
      kit.root.querySelector('#j-you-label').textContent = `POWER ${pct(power)}`;
      kit.root.querySelector('#j-null-label').textContent = `TYPE II ${pct(1 - power)}`;
    } else {
      const target = objective().relation ? Number(s.draft.power) : NaN;
      you.style.width = Number.isFinite(target) ? `${Math.min(1, Math.max(0, target)) * 100}%` : '0%'; cpu.style.width = '100%';
      kit.root.querySelector('#j-you-label').textContent = asksPower() ? 'POWER ?' : `TARGET ${Number.isFinite(target) ? pct(target) : '?'}`;
      kit.root.querySelector('#j-null-label').textContent = 'TYPE II ?';
    }
    ring.classList.toggle('awaiting', !s.outcome);
  }

  // ---- Result panel ----
  function waiting() {
    const m = kit.method;
    return `<div class="j-waiting"><div class="j-versus" aria-hidden="true">VS</div><h2>THE NULL</h2><p>“${escape(kit.pick(taunts(), 1))}”</p><p>Set your parameters.<br>${asksPower() ? 'Find the power.' : m.waitingAction ?? 'Find the sample size.'}<br>Make a grand entrance.</p><div class="j-empty-score">${asksPower() ? 'POWER' : 'N'} = ?</div><span class="j-kicker">AWAITING YOUR MOVE</span></div>`;
  }
  function headline() {
    const { outcome, stale } = kit.state, m = kit.method, f = kit.fighter;
    if (!outcome) return waiting();
    const { parameters: p, result: r } = outcome, v = m.labelsFor(outcome.inputs), c = session.report().criterion;
    return `<div class="j-result-head j-victory-head"><p class="j-kicker">${stale ? 'PARAMETERS CHANGED' : won() ? 'K.O. / CALCULATION COMPLETE' : 'TIME UP / CALCULATION COMPLETE'}</p><h2 class="j-slant">${stale ? 'REMATCH?' : won() ? 'YOU WIN' : 'LOW POWER'}</h2><p class="j-victory-line">${stale ? 'Ready for a rematch?' : escape(resultLine())}</p></div>
      ${stale ? '<p class="j-stale" role="status">Previous result — recalculate to update. Copy and share are paused.</p>' : ''}
      ${asksPower() ? `<div class="j-score"><span>${c.label}</span><strong>${c.text}</strong><span>WITH ${fmt.format(r.total)} ${escape(v.unit.toUpperCase())}</span></div>`
        : `<div class="j-score"><span>${v.scoreLabel}</span><strong>${fmt.format(r.total)}</strong><span>${v.totalLabel}</span></div>`}
      <div class="j-group-counts">${m.allocations(r, p).map(([label, value]) => `<div>${escape(label.toUpperCase())}<strong>${fmt.format(value)}</strong></div>`).join('')}</div>
      ${asksPower() ? '' : `<div class="j-power-label"><span>${c.label}</span><b>${c.text}</b></div>`}
      ${c.share ? `<meter min="0" max="1" value="${c.value}" aria-label="Achieved ${c.measure}">${c.text}</meter>` : ''}
      <p class="j-small">${c.targetText ? `Target ${c.targetText} · ` : ''}${escape(v.countNote)}</p>
      <p class="j-small j-disclaimer">${escape(content.disclaimer.short)}</p>
      ${m.modelNote(outcome.objective) ? `<p class="j-small j-calculation-note">${escape(m.modelNote(outcome.objective))}</p>` : ''}`;
  }

  const tableHtml = t => `<div class="j-table-wrap" tabindex="0" role="region" aria-label="${escape(t.title)}"><table class="j-table${t.columns ? ' j-wide' : ''}"><caption>${escape(t.title)}</caption>${t.columns ? `<thead><tr>${t.columns.map(c => `<th scope="col">${escape(c)}</th>`).join('')}</tr></thead>` : ''}<tbody>${t.rows.map(row => t.columns ? `<tr>${row.map(c => `<td>${escape(c)}</td>`).join('')}</tr>` : `<tr><th scope="row">${escape(row[0])}</th><td>${escape(row[1])}</td></tr>`).join('')}</tbody></table></div>${t.note ? `<p class="j-small">${escape(t.note)}</p>` : ''}`;
  function extrasOut(report) {
    const { ok, value } = report.planning();
    if (!ok) return `<p class="j-small">${escape(value)}</p>`;
    return `${value.enrolLine ? `<p class="j-dropout-out">${escape(value.enrolLine)}</p>` : ''}${value.tables.map(tableHtml).join('')}`;
  }
  const rBlock = (id, title, status, code, stale) => `<details class="j-receipt j-rcode"><summary>${title}</summary><p class="j-small">${escape(status)}</p><pre id="j-${id}" tabindex="0">${escape(code)}</pre><button class="j-button" data-copy="${id}" ${stale ? 'disabled' : ''}>COPY R CODE</button></details>`;
  // ---- Panels below the result. Each shows one report; afterResult picks those the result offers. ----
  const planningPanel = report => `<section class="j-extras" aria-labelledby="j-extras-title">
        <h3 id="j-extras-title">${escape(kit.method.labelsFor(report.record.inputs).extraTitle)}</h3>
        <div class="j-fields">${report.extras.map(id => id === 'dropout' ? dropoutField() : field(id, true)).join('')}</div>
        <div id="j-extras-out" aria-live="polite">${extrasOut(report)}</div>
      </section>`;
  const curvePanel = offers => `<section class="j-curve-box" aria-labelledby="j-curve-title"><h3 id="j-curve-title">${[offers.curve && 'POWER CURVE', offers.whatIf && 'WHAT IF?'].filter(Boolean).join(' / ')}</h3><div id="j-curve"><p class="j-small">Charging the power curve…</p></div></section>`;
  const receiptPanel = report => `<details class="j-receipt"><summary>View the calculation receipt</summary><dl><dt>Method</dt><dd>${report.texts.name}</dd>${report.receipt().map(([label, value]) => `<dt>${escape(label)}</dt><dd>${escape(value)}</dd>`).join('')}<dt>Engine / method</dt><dd>${report.record.engine} / ${report.record.methodVersion}</dd></dl><p>${report.rule}</p></details>`;
  const protocolPanel = (report, stale) => {
    const text = report.protocol();
    return `<details class="j-receipt j-protocol"><summary>Protocol text · sample size section</summary><p class="j-small">A draft. Replace everything in [brackets] and check every number against your own assumptions. ${escape(content.disclaimer.short)}</p><pre id="j-protocol-text" tabindex="0">${escape(text.value)}</pre><button class="j-button" data-copy="protocol" ${stale || !text.ok ? 'disabled' : ''}>COPY PROTOCOL TEXT</button></details>`;
  };
  const codePanels = (report, stale) => {
    const s = report.rcode(), off = stale || !s.ok;
    return rBlock('r-verify', 'R code · check this result', s.status, s.verify, off) + rBlock('r-analysis', 'R code · analyse the data', 'Runnable R for the matching analysis. Your data go in a data frame called dat, with the columns described in the comments.', s.analysis, off);
  };
  function afterResult() {
    const { outcome, stale } = kit.state, m = kit.method;
    if (!outcome) return '';
    const report = session.report(), { offers } = report;
    return [offers.planning && planningPanel(report), (offers.curve || offers.whatIf) && curvePanel(offers), scenarioPanel(report, stale), receiptPanel(report), offers.protocol && protocolPanel(report, stale), offers.rcode && codePanels(report, stale)].filter(Boolean).join('') + `
      <button class="j-edit-inputs j-text-link" data-edit-inputs type="button">↑ Edit parameters / Rematch</button>
      <div class="j-result-actions"><button class="j-button" data-copy="result" ${stale ? 'disabled' : ''}>COPY RESULT</button><button class="j-button" data-copy="link" ${stale ? 'disabled' : ''}>COPY LINK</button></div>
      <p id="j-copy-status" class="j-small" role="status"></p><textarea id="j-manual-copy" aria-label="Result or link to copy" readonly hidden></textarea>`;
  }
  const dropoutField = () => `<div class="j-field"><div class="j-field-label"><label for="j-dropout">Dropout allowance</label>${kit.helpButton('dropout', 'Help with dropout allowance')}</div>${numberInput('id="j-dropout" name="dropout" data-extra="dropout" aria-describedby="j-hint-dropout"', { min: 0, max: .9 }, kit.state.draft.dropout ?? '0', 'dropout allowance')}<small id="j-hint-dropout">Proportion expected to drop out, e.g. 0.1. Shown separately; the result above is unchanged.</small><div class="j-presets" aria-label="Dropout presets">${['0', '0.1', '0.2'].map(v => `<button type="button" data-preset="dropout:${v}" aria-label="Set dropout to ${v}">${v}</button>`).join('')}</div></div>`;

  // ---- Power curve and what-if table, from the method's own fixed-size evaluator ----
  function curveSvg(points, { inputs, parameters: p, result: r }) {
    const W = 320, H = 168, L = 36, R = 10, T = 10, B = 26;
    const xs = points.map(([x]) => x), x0 = Math.min(...xs), x1 = Math.max(...xs);
    const X = x => L + (x - x0) / Math.max(1, x1 - x0) * (W - L - R), Y = y => T + (1 - y) * (H - T - B);
    const path = points.map(([x, y], i) => `${i ? 'H' : 'M'}${X(x).toFixed(1)}${i ? ` V${Y(y).toFixed(1)}` : ` ${Y(y).toFixed(1)}`}`).join(' ');
    const first = points[0], last = points.at(-1);
    // Describe what was drawn. Power can dip between the sampled sizes (exact tests, Welch), so the
    // text claims neither a steady rise nor a first crossing that was not computed.
    const label = `Power curve, sampled at ${points.length} sizes from ${fmt.format(first[0])} (power ${pct(first[1])}) to ${fmt.format(last[0])} ${kit.method.labelsFor(inputs).unit} (power ${pct(last[1])}). ${asksPower() ? 'Your' : 'The planned'} size is ${fmt.format(r.total)}, with power ${pct(r.power)}${objective().relation ? ` for a target of ${pct(p.power)}` : ''}.${r.first && r.first < r.total ? ` Power first reaches the target at ${fmt.format(r.first)} but dips below it again before ${fmt.format(r.total)}.` : ''}`;
    return `<svg class="j-curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escape(label)}" shape-rendering="crispEdges">
      ${[0, .5, 1].map(y => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}"/><text x="${L - 4}" y="${Y(y) + 3}" text-anchor="end">${y * 100}%</text>`).join('')}
      ${objective().relation ? `<line class="target" x1="${L}" x2="${W - R}" y1="${Y(p.power)}" y2="${Y(p.power)}"/>` : ''}
      <path class="line" d="${path}"/>
      <rect class="you" x="${X(r.total) - 4}" y="${Y(r.power) - 4}" width="8" height="8"/>
      ${[x0, r.total, x1].map((x, i) => i !== 1 && Math.abs(X(x) - X(r.total)) < 52 ? '' : `<text x="${X(x)}" y="${H - 8}" text-anchor="${['start', 'middle', 'end'][i]}">${fmt.format(x)}</text>`).join('')}
    </svg>`;
  }
  function drawCurve() {
    const report = session.report(), target = kit.root.querySelector('#j-curve');
    if (!report || !target) return;
    const points = report.offers.curve ? report.curve() : [];
    const rows = !report.offers.whatIf ? '' : report.whatIf().map(x => x.error
      ? `<tr><th scope="row">${pct(x.target)}</th><td colspan="2">${escape(x.error)}</td></tr>`
      : `<tr${x.current ? ' class="current"' : ''}><th scope="row">${pct(x.target)}</th><td>${fmt.format(x.total)}</td><td>${pct(x.power)}</td></tr>`).join('');
    target.innerHTML = `${points.length > 1 ? curveSvg(points, report.record) : ''}${rows && `<table class="j-table j-whatif"><caption>What if you wanted more power?</caption><thead><tr><th scope="col">Target</th><th scope="col">${escape(kit.method.labelsFor(report.record.inputs).totalLabel.toLowerCase())}</th><th scope="col">Achieved</th></tr></thead><tbody>${rows}</tbody></table>`}`;
  }

  // ---- Several values: a table, a plot and a CSV for one or two varied inputs ----
  // Settings and the finished table stay with the fighter until the next calculation.
  const scenarioState = new Map();
  let scenarioRun = 0;
  function scenarioSettings(report) {
    const known = scenarioState.get(kit.activeId);
    if (known?.record === report.record) return known;
    const ids = session.variable().map(x => x.id), kept = axis => axis && ids.includes(axis.id) ? axis : null;
    // After a new calculation the choices stay if they still exist; the old table goes.
    const first = kept(known?.first) ?? { id: session.preferred() };
    const settings = { record: report.record, first: { ...first, text: first.text ?? session.suggest(first.id) }, second: kept(known?.second) ?? { id: '', text: '' }, table: null };
    scenarioState.set(kit.activeId, settings);
    return settings;
  }
  function scenarioPanel(report, stale) {
    const choices = session.variable();
    if (!choices.length) return '';
    const known = scenarioState.get(kit.activeId);
    const set = stale ? known ?? { first: { id: choices[0].id, text: '' }, second: { id: '', text: '' } } : scenarioSettings(report);
    const axis = (which, title, hint) => `<div class="j-field"><div class="j-field-label"><label for="j-vary-${which}">${title}</label>${which === 'first' ? kit.helpButton('scenarios', 'Help with several values') : ''}</div>
        <select id="j-vary-${which}" data-vary="${which}" ${stale ? 'disabled' : ''}>${which === 'second' ? '<option value="">Nothing else</option>' : ''}${choices.map(x => `<option value="${x.id}" ${x.id === set[which].id ? 'selected' : ''}>${escape(x.label)}</option>`).join('')}</select>
        <input id="j-vary-${which}-values" data-vary-values="${which}" type="text" autocomplete="off" spellcheck="false" aria-label="${title}: values" aria-describedby="j-vary-${which}-hint" value="${escape(set[which].text)}" ${stale ? 'disabled' : ''} ${set[which].id ? '' : 'hidden'}><small id="j-vary-${which}-hint">${hint}</small></div>`;
    return `<section class="j-scenarios" aria-labelledby="j-scenarios-title"><h3 id="j-scenarios-title">SEVERAL VALUES</h3>
        <p class="j-small">See how the answer changes. Everything you do not vary stays as entered.</p>
        <div class="j-fields">${axis('first', 'Vary', 'For example 8, 10, 12 or 8 to 14 by 2. Up to 12 values.')}${axis('second', 'And vary', 'Optional. Up to 5 values.')}</div>
        <p id="j-vary-error" class="j-error" role="alert" hidden></p>
        <button class="j-button" type="button" data-vary-run ${stale ? 'disabled' : ''}>COMPARE</button>
        <div id="j-vary-out">${set.table?.done ? scenarioHtml(set.table, stale) : ''}</div></section>`;
  }
  const valueText = x => String(Number(x.toPrecision(6)));
  const measureText = (table, value) => calculate.measures[table.measure].format(value);
  // The answer of one combination: a size, or the power that a given size has.
  const answerOf = (table, cell) => table.solvesFor === 'size' ? cell.summary?.total : cell.summary?.criterion.achieved;
  const answerText = (table, cell) => cell.error ? '—' : table.solvesFor === 'size' ? fmt.format(cell.summary.total) : measureText(table, cell.summary.criterion.achieved);
  const answerName = table => table.solvesFor === 'size' ? kit.method.labelsFor(table.base.inputs).totalLabel.toLowerCase() : 'power';
  // The combinations without an answer, each reason once; a value that fails throughout is named alone.
  function scenarioProblems(table) {
    const [a, b] = table.axes, out = new Map(), add = (message, where) => out.set(message, [...(out.get(message) ?? []), where]);
    const failsAlways = (axis, value, cells) => cells.every(cell => cell.error && cell.error === cells[0].error) && (add(cells[0].error, `${axis.label} ${valueText(value)}`), true);
    const left = !b ? a.values.map((_, i) => i).filter(i => !failsAlways(a, a.values[i], [table.at(i)])) : a.values.map((_, i) => i).filter(i => !failsAlways(a, a.values[i], b.values.map((_, j) => table.at(i, j))));
    if (b && left.length) b.values.forEach((y, j) => {
      const cells = left.map(i => table.at(i, j));
      if (!failsAlways(b, y, cells)) for (const cell of cells) if (cell.error) add(cell.error, `${a.label} ${valueText(cell.values[0])} with ${b.label} ${valueText(y)}`);
    });
    return [...out];
  }

  function scenarioHtml(table, stale) {
    const [a, b] = table.axes, label = calculate.measures[table.measure].label.toLowerCase();
    const mark = cell => cell.current ? ' class="current"' : '';
    const name = answerName(table), caption = `${name[0].toUpperCase()}${name.slice(1)} by ${a.label}${b ? ` and ${b.label}` : ''}`;
    const grid = b
      ? `<thead><tr><th scope="col">${escape(a.label)}</th>${b.values.map(y => `<th scope="col">${valueText(y)}</th>`).join('')}</tr></thead><tbody>${a.values.map((x, i) => `<tr><th scope="row">${valueText(x)}</th>${b.values.map((_, j) => `<td${mark(table.at(i, j))}>${answerText(table, table.at(i, j))}</td>`).join('')}</tr>`).join('')}</tbody>`
      : `<thead><tr><th scope="col">${escape(a.label)}</th><th scope="col">${escape(table.solvesFor === 'size' ? answerName(table) : 'size')}</th><th scope="col">${escape(label)}</th></tr></thead><tbody>${table.cells.map(cell => `<tr${mark(cell)}><th scope="row">${valueText(cell.values[0])}</th><td>${cell.error ? '—' : `${fmt.format(cell.summary.total)}${cell.summary.groups.length === 2 ? `<small>${cell.summary.groups.map(g => fmt.format(g.size)).join(' + ')}</small>` : ''}`}</td><td>${cell.error ? '—' : measureText(table, cell.summary.criterion.achieved)}</td></tr>`).join('')}</tbody>`;
    return `${scenarioPlot(table)}
      <div class="j-table-wrap" tabindex="0" role="region" aria-label="${escape(caption)}"><table class="j-table j-vary-table${b ? ' j-grid' : ''}"><caption>${escape(caption)}${b ? `<br>Columns: ${escape(b.label)}` : ''}</caption>${grid}</table></div>
      ${scenarioProblems(table).map(([message, where]) => `<p class="j-small">— ${escape(where.join('; '))}: ${escape(message)}</p>`).join('')}
      <button class="j-button" type="button" data-copy="csv" ${stale ? 'disabled' : ''}>COPY AS CSV</button>`;
  }
  // Lines over the first input, one per value of the second. The second input is ordered, so its
  // lines run from pale to deep in one hue; the legend and the labels at the line ends name them.
  const ramp = ['#cce3fd', '#84b9f3', '#519ced', '#2370cd', '#1757ac'];
  // The axis covers the values that have an answer.
  const plotValues = table => table.axes[0].values.filter((_, i) => (table.axes[1]?.values ?? [null]).some((_, j) => !table.at(i, j).error));
  function scenarioPlot(table) {
    const [a, b] = table.axes, xs = plotValues(table), names = b?.values ?? [null];
    const lines = names.map((name, j) => ({ name, color: b ? ramp[names.length < 4 ? j * 2 : j] : 'var(--accent)', points: a.values.map((x, i) => [x, answerOf(table, table.at(i, j)), table.at(i, j)]).filter(pt => pt[1] !== undefined) }));
    const all = lines.flatMap(line => line.points);
    if (xs.length < 2 || all.length < 2) return '';
    const size = table.solvesFor === 'size', W = 320, H = 180, L = 46, R = b ? 42 : 14, T = 12, B = 30;
    // The scale starts at zero: a size twice as large looks twice as large.
    const most = Math.max(...all.map(pt => pt[1])), unit = 10 ** Math.floor(Math.log10(most)), top = size ? [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(k => k * unit).find(k => k >= most - 1e-9) : 1;
    const X = x => L + (x - xs[0]) / (xs.at(-1) - xs[0]) * (W - L - R), Y = y => T + (1 - y / top) * (H - T - B);
    const tick = y => size ? (y >= 1e6 ? `${valueText(y / 1e6)}M` : y >= 1e4 ? `${valueText(y / 1e3)}k` : fmt.format(y)) : `${Math.round(100 * y)}%`;
    // A value that has no answer interrupts its line.
    const path = points => points.map((pt, i) => `${i && a.values.indexOf(pt[0]) === a.values.indexOf(points[i - 1][0]) + 1 ? 'L' : 'M'}${X(pt[0]).toFixed(1)} ${Y(pt[1]).toFixed(1)}`).join(' ');
    // Labels at the line ends, pushed apart where lines end close together.
    const ends = b ? lines.filter(line => line.points.length).map(line => ({ text: valueText(line.name), y: Y(line.points.at(-1)[1]) + 3 })).sort((p, q) => p.y - q.y) : [];
    ends.forEach((end, i) => { if (i) end.y = Math.max(end.y, ends[i - 1].y + 10); });
    const over = ends.length ? Math.max(0, ends.at(-1).y - (H - B + 4)) : 0;
    const ticks = xs.filter((x, i) => i === 0 || i === xs.length - 1 || (xs.length < 6 && X(x) - X(xs[i - 1]) > 44 && X(xs.at(-1)) - X(x) > 44));
    const summary = `${answerName(table)} by ${a.label}${b ? `, one line per ${b.label}` : ''}. ${lines.filter(line => line.points.length).map(line => `${b ? `${b.label} ${valueText(line.name)}: ` : ''}from ${answerText(table, line.points[0][2])} at ${valueText(line.points[0][0])} to ${answerText(table, line.points.at(-1)[2])} at ${valueText(line.points.at(-1)[0])}`).join('; ')}. The table below has every value.`;
    return `${b ? `<ul class="j-legend" aria-label="${escape(b.label)}"><li>${escape(b.label)}</li>${lines.map(line => `<li><i style="background:${line.color}" aria-hidden="true"></i>${valueText(line.name)}</li>`).join('')}</ul>` : ''}
      <svg class="j-curve j-vary-plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escape(summary)}">
      ${[0, .5, 1].map(k => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(k * top)}" y2="${Y(k * top)}"/><text x="${L - 5}" y="${Y(k * top) + 3}" text-anchor="end">${tick(k * top)}</text>`).join('')}
      ${lines.map(line => `<path class="series" style="stroke:${line.color}" d="${path(line.points)}"/>${line.points.map(pt => `<rect class="dot" style="fill:${pt[2].current ? 'var(--j-gold)' : line.color}" x="${(X(pt[0]) - 4).toFixed(1)}" y="${(Y(pt[1]) - 4).toFixed(1)}" width="8" height="8"/>`).join('')}`).join('')}
      ${ends.map(end => `<text x="${W - R + 9}" y="${(end.y - over).toFixed(1)}">${end.text}</text>`).join('')}
      ${ticks.map(x => `<text x="${X(x)}" y="${H - 14}" text-anchor="${x === xs[0] ? 'start' : x === xs.at(-1) ? 'end' : 'middle'}">${valueText(x)}</text>`).join('')}
      <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/></svg>
      <p class="j-small j-vary-readout" data-idle="${escape(a.label)} runs along the bottom. The gold mark is your current result.">${escape(a.label)} runs along the bottom. The gold mark is your current result.</p>`;
  }
  // Pointing at the plot reads off every line at the nearest value. The table holds the same numbers.
  function readPlot(event) {
    const svg = event.target.closest?.('.j-vary-plot') ?? null, table = scenarioState.get(kit.activeId)?.table, plot = kit.root.querySelector('.j-vary-plot');
    if (!plot || !table) return;
    const out = kit.root.querySelector('.j-vary-readout'), cross = plot.querySelector('.cross');
    if (!svg) { if (cross.getAttribute('visibility') !== 'hidden') { cross.setAttribute('visibility', 'hidden'); out.textContent = out.dataset.idle; } return; }
    const [a, b] = table.axes, xs = plotValues(table), box = plot.getBoundingClientRect(), L = 46, right = 320 - (b ? 42 : 14), x = (event.clientX - box.left) / box.width * 320;
    const at = v => L + (v - xs[0]) / (xs.at(-1) - xs[0]) * (right - L);
    const i = a.values.indexOf(xs.reduce((best, v) => Math.abs(at(v) - x) < Math.abs(at(best) - x) ? v : best));
    for (const end of ['x1', 'x2']) cross.setAttribute(end, at(a.values[i]));
    cross.setAttribute('visibility', 'visible');
    out.textContent = `${a.label} ${valueText(a.values[i])}: ${b ? b.values.map((y, j) => `${answerText(table, table.at(i, j))} (${b.label} ${valueText(y)})`).join(' · ') : answerText(table, table.at(i))}`;
  }
  function runScenarios() {
    const set = scenarioSettings(session.report()), error = kit.root.querySelector('#j-vary-error'), out = kit.root.querySelector('#j-vary-out'), button = kit.root.querySelector('[data-vary-run]');
    for (const which of ['first', 'second']) {
      set[which] = { id: kit.root.querySelector(`#j-vary-${which}`).value, text: kit.root.querySelector(`#j-vary-${which}-values`).value };
      kit.root.querySelector(`#j-vary-${which}-values`).removeAttribute('aria-invalid');
    }
    set.table = null; error.hidden = true; out.innerHTML = '';
    const answer = session.vary(set.first, set.second);
    if (!answer.ok) {
      const input = kit.root.querySelector(`#j-vary-${answer.error.field}-values`);
      error.textContent = answer.error.message; error.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus();
      return;
    }
    const { table } = answer, run = ++scenarioRun;
    set.table = table; button.disabled = true;
    // In short bursts, so a slow method leaves the page responsive. A new run, a changed input or
    // another screen ends this one.
    (function burst() {
      if (run !== scenarioRun || !out.isConnected) return;
      const until = performance.now() + 30;
      let more = true;
      while (more && performance.now() < until) more = table.step();
      if (more) { out.innerHTML = `<p class="j-small" role="status">${table.cells.filter(c => c.done).length} of ${table.cells.length} calculated…</p>`; setTimeout(burst); return; }
      button.disabled = false; out.innerHTML = scenarioHtml(table, false);
    })();
  }

  function refreshResult() {
    finishFight?.(false);
    kit.root.querySelector('#j-result').innerHTML = headline();
    kit.root.querySelector('#j-after').innerHTML = afterResult();
    kit.root.querySelector('.j-fight').innerHTML = `${kit.state.outcome ? 'REMATCH / RECALCULATE' : 'FIGHT! / CALCULATE'} <span aria-hidden="true">▶</span>`;
    bars(); refreshCorner();
    if (kit.state.outcome) setTimeout(drawCurve, 30);
  }

  // ---- Fight sequence: ROUND 1 … FIGHT! … special move … K.O. and the score counts up. ----
  function fight(done) {
    const ring = kit.root.querySelector('.j-ring'), ko = ring.querySelector('.j-ko'), r = kit.state.outcome.result;
    const you = ring.querySelector('#j-you-bar'), cpu = ring.querySelector('#j-null-bar');
    const life = power => { if (you) { you.style.width = `${power * 100}%`; cpu.style.width = `${(1 - power) * 100}%`; } };
    let raf = 0;
    const show = (text, cls) => { ko.className = `j-ko ${cls}`; ko.innerHTML = text; };
    const finish = (complete = true) => {
      fightTimers.forEach(clearTimeout); fightTimers = []; cancelAnimationFrame(raf);
      document.removeEventListener('keydown', skip, true); document.removeEventListener('pointerdown', skip, true);
      ring.classList.remove('fighting'); ko.className = 'j-ko'; ko.innerHTML = ''; finishFight = null; bars();
      if (complete) done();
    };
    const skip = event => { if (event.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(event.key)) return; finish(); };
    finishFight = finish;
    document.addEventListener('keydown', skip, true); document.addEventListener('pointerdown', skip, true);
    ring.classList.add('fighting'); life(0);
    const at = (ms, fn) => fightTimers.push(setTimeout(fn, ms));
    // Group sequential designs fight one round per look, each with its boundary; the bars close in
    // on the final values look by look. Everything else: ROUND 1, FIGHT!, the special move.
    const rounds = kit.method.rounds?.(r);
    let koAt = 1150;
    if (rounds) {
      const step = 360;
      rounds.forEach((label, k) => at(k * step, () => {
        show(label, k === rounds.length - 1 ? 'move' : 'round');
        life(r.power * (k + 1) / rounds.length);
      }));
      koAt = rounds.length * step + 120;
    } else {
      show('ROUND 1', 'round');
      at(380, () => show('FIGHT!', 'go'));
      at(720, () => { show(escape(kit.fighter.move.toUpperCase()), 'move'); life(r.power); });
    }
    at(koAt, () => {
      show(`${won() ? 'K.O.' : 'TIME UP'}<b>0</b>`, 'ko');
      const count = ko.querySelector('b'), start = performance.now();
      const tick = now => { const t = Math.min(1, (now - start) / 450); count.textContent = asksPower() ? `${Math.round(100 * r.power * t)}%` : fmt.format(Math.round(r.total * t)); if (t < 1) raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick);
    });
    at(koAt + 650, () => finish());
  }

  // ---- Copying ----
  async function copy(kind) {
    if (!session.current()) return;
    const report = session.report();
    const text = kind === 'csv' ? scenarioState.get(kit.activeId).table.csv() : kind === 'link' ? location.href.split('#')[0] + session.link() : kind === 'protocol' ? report.protocol().value : kind === 'r-verify' ? report.rcode().verify : kind === 'r-analysis' ? report.rcode().analysis : report.text();
    const status = kit.root.querySelector('#j-copy-status');
    try { await navigator.clipboard.writeText(text); status.textContent = `${{ csv: 'Table', link: 'Link', protocol: 'Protocol text', 'r-verify': 'R code', 'r-analysis': 'R code' }[kind] ?? 'Result'} copied.`; }
    catch { const area = kit.root.querySelector('#j-manual-copy'); area.hidden = false; area.value = text; area.focus(); area.select(); status.textContent = 'Select and copy the text below.'; }
  }

  // ---- Screen ----
  kit.screens.arena = {
    label: 'Arena',
    title: () => `${kit.fighter.name} / Arena`,
    render() {
      const f = kit.fighter, m = kit.method, s = kit.state, power = aboutPower(), active = m.activeInputs(s.draft, s.objective);
      const life = side => power ? `<span class="j-life-bar"><i id="j-${side}-bar"></i></span><small id="j-${side}-label"></small>` : '';
      arenaError = '';
      const b = bubbleText();
      return kit.cabinet(`<section class="j-ring${f.artPending ? ' no-art' : ''}" style="${kit.stageStyle(f)}" role="group" aria-labelledby="main-heading">
          <div class="j-fightbar" aria-hidden="true">
            <div class="j-life you"><span class="j-life-name">${escape(f.name.toUpperCase())}</span>${life('you')}</div>
            <div class="j-clock"${'alpha' in active ? ` id="j-clock"><small>α</small><b>${escape(s.draft.alpha)}</b>` : '><b>VS</b>'}</div>
            <div class="j-life cpu"><span class="j-life-name">THE NULL</span>${life('null')}</div>
          </div>
          <div class="j-ring-floor">
            <div class="j-corner you"><div class="j-bubble j-ring-bubble" id="j-bubble" data-tone="${b.tone}" aria-hidden="true">${escape(b.text)}</div>${kit.portrait(f, 'j-ring-portrait', { alt: `${f.name}, ready to fight.` })}</div>
            <div class="j-ko" aria-hidden="true"></div>
            <div class="j-corner cpu"><div class="j-bubble j-ring-bubble cpu" id="j-null-bubble" aria-hidden="true" hidden></div>${kit.nullFigure('j-ring-null')}</div>
          </div>
          <div class="j-ring-caption">
            <div><p class="j-kicker">${escape(f.stage.toUpperCase())} / ${asksPower() ? 'POWER CHECK' : m.missionLabel ?? 'SAMPLE SIZE MISSION'}</p><h1 id="main-heading" tabindex="-1">${escape(f.name)}’s arena</h1><p>${escape(m.textsFor(s.objective).name)}</p></div>
            <nav aria-label="Arena navigation"><a href="${kit.path('profile')}" class="j-text-link">← Challenge card</a><a href="#select" class="j-text-link">Switch fighter</a><a href="#convert" class="j-text-link">Training Room</a></nav>
          </div>
        </section>
        <div class="j-arena-layout">
          <section class="j-console frame" aria-labelledby="j-movelist">
            <form id="j-arena-form" novalidate>
              <div class="j-console-heading"><h2 id="j-movelist">MOVE LIST / SET YOUR MOVE</h2>${kit.helpButton('assumptions', 'Study assumptions')}</div>
              ${m.textsFor(s.objective).notice ? `<p class="j-method-notice">${escape(m.textsFor(s.objective).notice)}</p>` : ''}
              ${Object.keys(m.objectives).length > 1 ? `<fieldset class="j-mode j-question"><legend>What do you want to find?</legend><div>${Object.keys(m.objectives).map(id => `<label><input type="radio" name="objective" value="${id}" ${s.objective === id ? 'checked' : ''}><span>${questions[id]}</span></label>`).join('')}</div></fieldset>` : ''}
              ${m.designFields.length ? `<div class="j-fields j-design-fields">${designFields()}</div>` : ''}
              <fieldset class="j-mode"><legend>${power ? 'Enter your effect' : 'Enter your assumptions'}</legend><div>${m.modesFor(s.objective).map(mode => `<label><input type="radio" name="mode" value="${mode.id}" ${s.draft.mode === mode.id ? 'checked' : ''}><span>${mode.label}</span></label>`).join('')}</div></fieldset>
              <div id="j-effect-fields">${effectFields()}</div>
              <p id="j-derived" class="j-derived"></p>
              ${m.signed && 'alternative' in active ? `<fieldset class="j-alternative"><legend>Alternative hypothesis ${kit.helpButton('alternative', 'Help with alternative hypothesis')}</legend><div>${[['two-sided', '≠ TWO-SIDED'], ['greater', '> GREATER'], ['less', '< LESS']].map(([value, label]) => `<label><input type="radio" name="alternative" value="${value}" ${s.draft.alternative === value ? 'checked' : ''}><span>${escape(label)}</span></label>`).join('')}</div></fieldset>` : ''}
              <h2 class="j-subhead">${asksPower() ? 'SET YOUR SIZE' : power ? 'TUNE YOUR POWER' : 'SET YOUR TARGET'}</h2>
              <div class="j-fields j-tuning-fields">${tuningFields()}</div>
              <aside class="j-advice" id="j-advice" hidden><h3>CORNER ADVICE <span>· ${escape(f.name.toUpperCase())}</span></h3><ul></ul><p class="j-small">Advice only. It never blocks a calculation.</p></aside>
              <details><summary>Study assumptions & limits</summary><p>${m.textsFor(s.objective).assumptions ?? ''} This plans sample size, not a p-value. Search limit: one million total units.</p></details>
              <p id="j-error" class="j-error" role="alert" ${kit.routeError ? '' : 'hidden'}>${escape(kit.routeError)}</p>
              <button class="j-button hot j-fight" type="submit">${s.outcome ? 'REMATCH / RECALCULATE' : 'FIGHT! / CALCULATE'} <span aria-hidden="true">▶</span></button>
              <p class="j-small">${escape(f.name)}’s draft is kept separately on this device when storage is available.</p>
            </form>
          </section>
          <section class="j-scoreboard frame" aria-label="Calculation result">
            <div class="j-console-heading"><h2>${f.scoreTitle}</h2>${kit.helpButton('verification', 'How the calculation engine is verified')}</div>
            <div id="j-result" aria-live="polite">${headline()}</div>
            <div id="j-after">${afterResult()}</div>
          </section>
        </div>`, 'NO GUTS. JUST GOOD ASSUMPTIONS.');
    },
    afterRender() {
      bars(); refreshCorner(); derived();
      if (kit.state.outcome) setTimeout(drawCurve, 30);
    },
    leave() { finishFight?.(false); },
    click(event) {
      if (event.target.closest('[data-edit-inputs]')) {
        kit.root.querySelector('#j-arena-form').scrollIntoView({ block: 'start' });
        kit.root.querySelector('#j-arena-form input[type=number], #j-arena-form select').focus({ preventScroll: true });
        return true;
      }
      if (event.target.closest('[data-vary-run]')) { runScenarios(); return true; }
      const copyButton = event.target.closest('[data-copy]');
      if (copyButton) { copy(copyButton.dataset.copy); return true; }
      return false;
    },
    wire() { wireForm(); },
  };

  function derived() { const target = kit.root.querySelector('#j-derived'); if (target) target.textContent = session.derived(); }
  // The form's values into the session, and the address bar along with them.
  function syncDraft(form, changedId) { session.edit(Object.fromEntries(new FormData(form)), changedId); kit.replaceUrl(session.link()); }
  function updateExtra(input) {
    session.setExtra(input.dataset.extra, input.value);
    kit.replaceUrl(session.link());
    const report = session.report(), fill = (id, text) => { const el = kit.root.querySelector(id); if (el) el.textContent = text; };
    if (!report) return;
    const out = kit.root.querySelector('#j-extras-out');
    if (out) out.innerHTML = extrasOut(report);
    if (report.offers.protocol) fill('#j-protocol-text', report.protocol().value);
    if (report.offers.rcode) { const code = report.rcode(); fill('#j-r-verify', code.verify); fill('#j-r-analysis', code.analysis); }
  }

  function wireForm() {
    const form = kit.root.querySelector('#j-arena-form'), m = () => kit.method;
    kit.root.onpointermove = kit.root.onpointerdown = readPlot;
    kit.root.oninput = event => {
      if (event.target.dataset.varyValues) return;
      if (event.target.dataset.extra) { updateExtra(event.target); return; }
      if (!form.contains(event.target) || ['mode', 'objective'].includes(event.target.name)) return;
      const wasFresh = kit.state.outcome && !kit.state.stale;
      syncDraft(form); derived(); arenaError = '';
      for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
      kit.root.querySelector('#j-error').hidden = true;
      if (wasFresh) refreshResult(); else { bars(); refreshCorner(); }
    };
    form.onchange = event => {
      if (event.target.name === 'objective') {
        const id = event.target.value; session.ask(id); kit.replaceUrl(session.link()); kit.routeError = '';
        kit.rerender();
        kit.root.querySelector(`input[name="objective"][value="${id}"]`)?.focus();
      } else if (event.target.name === 'mode') {
        const mode = event.target.value; syncDraft(form);
        kit.rerender();
        kit.root.querySelector(`input[name="mode"][value="${mode}"]`)?.focus();
      } else if ((m().objectives[kit.state.objective].refreshOn ?? m().refreshOn)?.includes(event.target.name)) {
        // A choice that shows, hides or relabels other design fields (Bell and Towel's ρ / γ).
        const name = event.target.name; syncDraft(form, name);
        for (const [box, build] of [['.j-design-fields', designFields], ['.j-tuning-fields', tuningFields]]) { const el = kit.root.querySelector(box); if (el) el.innerHTML = build(); }
        derived();
        kit.root.querySelector(`#j-${name}`)?.focus();
      } else {
        const repeat = m().modesFor(kit.state.objective).find(mode => mode.id === kit.state.draft.mode)?.repeat;
        if (repeat?.count === event.target.name) { syncDraft(form); kit.root.querySelector('#j-effect-fields').innerHTML = effectFields(); derived(); }
      }
    };
    // ▼ ▲ buttons (also the extras, outside the form) and the arrow keys on a number field.
    // The screen root outlives the arena, so these listeners are added once and act only on .j-num.
    if (!stepWired) {
      stepWired = true;
      // Several values: choosing an input offers values for it; Enter compares.
      kit.root.addEventListener('change', event => {
        const which = event.target.dataset?.vary; if (!which) return;
        const values = kit.root.querySelector(`#j-vary-${which}-values`), id = event.target.value;
        values.hidden = !id; values.value = id ? session.suggest(id) : '';
      });
      kit.root.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.matches?.('[data-vary-values]')) { event.preventDefault(); runScenarios(); } });
      kit.root.addEventListener('click', event => {
        const button = event.target.closest('.j-num [data-step]');
        if (button) stepInput(button.parentElement.querySelector('input'), Number(button.dataset.step));
      });
      kit.root.addEventListener('keydown', event => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key) || !event.target.matches?.('.j-num input')) return;
        event.preventDefault(); stepInput(event.target, event.key === 'ArrowUp' ? 1 : -1);
      });
    }
    form.onsubmit = event => {
      event.preventDefault(); syncDraft(form); kit.emit('calculationStarted');
      const errorBox = kit.root.querySelector('#j-error'); errorBox.hidden = true; arenaError = '';
      for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
      const s = kit.state, answer = session.calculate();
      if (!answer.ok) {
        const { error } = answer;
        errorBox.textContent = error.message; errorBox.hidden = false; arenaError = error.message;
        const input = form.querySelector(error.field === 'alternative' ? 'input[name="alternative"]:checked' : `#j-${error.field}`);
        if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
        if (s.outcome) refreshResult(); else refreshCorner();
        kit.emit('validationFailed');
        return;
      }
      const { result, summary } = answer.record;
      kit.routeError = ''; kit.reseed();
      kit.replaceUrl(session.link());
      kit.recordScore({ id: kit.activeId, name: kit.fighter.name, total: summary.total, unit: summary.unit, ...(summary.criterion.measure === 'power' ? { power: result.power } : {}), ...(asksPower() ? { given: true } : {}), at: new Date().toISOString().slice(0, 10), link: session.link() });
      refreshResult(); kit.refreshHud(); kit.emit('calculationSucceeded');
      // At any width: show the ring for the fight if it is off screen, then bring the result
      // into view. In one column the result sits below the form, so it always scrolls there.
      const phone = window.matchMedia('(max-width: 760px)').matches;
      const offScreen = el => { const box = el.getBoundingClientRect(); return box.top < 0 || box.top > window.innerHeight * .6; };
      const reveal = el => { if (phone || offScreen(el)) el.scrollIntoView({ block: 'start' }); };
      const toScore = () => reveal(kit.root.querySelector('.j-scoreboard'));
      if (kit.motion()) {
        const ring = kit.root.querySelector('.j-ring'), box = ring.getBoundingClientRect();
        if (box.top < 0 || box.bottom > window.innerHeight) ring.scrollIntoView({ block: 'start' });
        fight(toScore);
      } else toScore();
    };
  }

  // Presets for extra fields (dropout) live outside the form; the router dispatches an input event.
  kit.arena = { field, refreshResult };
}
