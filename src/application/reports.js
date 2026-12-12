'use strict';
// Everything that can be said about one result, as data and plain text: tables, enrolment line,
// power curve, what-if sizes, protocol text, R code and the text for copying. No page, no markup and
// no arcade wording, so every interface reports the same numbers in the same words.
{
  const fmt = new Intl.NumberFormat('en-US');

  // subject: { method, record, draft }. The draft only supplies the planning extras, which may change
  //   without a new calculation; everything else comes from the checked record.
  // env: { stats, calculate, protocol, rcode, version, disclaimer, warn }
  function reports({ method: m, record, draft }, env) {
    const { inputs, parameters: p, result: r, objective } = record;
    const raw = { ...inputs, ...Object.fromEntries(m.extraKeys.map(id => [id, draft[id]])) };
    // Extras follow the mode of the result (Bell and Towel: dropout for participants, enrolment for events).
    const extras = m.shownExtras(inputs), showsDropout = extras.includes('dropout');
    const { measure, relation, target, achieved } = record.summary.criterion, { label, format, share, noun } = env.calculate.measures[measure];
    // What the result was judged on, ready to show: { measure, label, value, text, share, target, targetText }.
    const criterion = {
      measure, label: m.objectives[objective].criterionLabel?.(p) ?? ((measure === 'power' && m.powerLabel) || label), value: achieved, text: format(achieved), share,
      target, targetText: relation === undefined ? '' : relation === 'at-most' ? `at most ${format(target)}` : format(target),
    };
    const { solvesFor } = env.calculate.objectives[objective];
    // Which reports this result has. An interface shows these and nothing else.
    const isPower = measure === 'power', offers = {
      planning: extras.length > 0 || Boolean(m.resultTables ?? m.objectives[objective].tables), curve: isPower && typeof m.powerAt === 'function', whatIf: objective === 'size-for-power',
      protocol: env.protocol.supports(m, objective), rcode: env.rcode.supports(m, objective),
    };

    // A report that cannot be built says so and leaves the result and the other reports alone.
    function attempt(name, build) {
      try { return { ok: true, value: build() }; }
      catch (error) { env.warn?.(`${name} failed.`, error); return { ok: false, value: `${name} is not available for this result.` }; }
    }

    // Dropout allowance: a separate line, so the verified number is never altered.
    function enrolLine() {
      if (!showsDropout) return '';
      const entry = draft.dropout, d = Number(entry);
      if (entry === undefined || !String(entry).trim() || d === 0) return 'No dropout allowance. Enter a proportion to see how many to enrol.';
      if (!Number.isFinite(d) || d < 0 || d >= .9) return 'Dropout allowance must be a proportion from 0 to below 0.9.';
      const e = env.protocol.enrolment(m, p, r, d);
      return `ENROL ${fmt.format(e.total)}${e.detail ? ` (${e.detail})` : ''} so that about ${fmt.format(r.total)} remain after ${(d * 100).toFixed(1).replace(/\.0$/, '')}% dropout.`;
    }
    const own = m.objectives[objective], texts = m.textsFor(objective);
    const tables = () => (own.tables ? own.tables(raw, p, r) : m.resultTables?.(raw, p, r)) ?? [];
    const planning = () => attempt('This planning step', () => ({ enrolLine: enrolLine(), tables: tables() }));

    // R code: verify the result with an independent package, and analyse the data.
    let code;
    function rcode() {
      code ??= attempt('R code', () => env.rcode.snippets(m, raw, p, r, { objective, disclaimer: env.disclaimer }));
      return code.ok ? { ...code.value, ok: true } : { ok: false, status: code.value, verify: code.value, analysis: code.value };
    }
    // Protocol-ready paragraph: the same numbers as the receipt, the tables and the enrol line.
    const protocol = () => attempt('Protocol text', () => {
      const s = rcode();
      return env.protocol.text(m, raw, p, r, { objective, dropout: showsDropout ? draft.dropout : 0, version: env.version, engine: record.engine, disclaimer: env.disclaimer, reproducible: s.ok && ['exact', 'close'].includes(s.check) });
    });

    // Power around the planned size, from the method's own fixed-size evaluator: [total, power] by size.
    function curve() {
      const points = [], lo = Math.max(1, Math.floor(r.n / 4)), hi = Math.max(r.n * 2, r.n + 8), step = Math.max(1, Math.ceil((hi - lo) / 28));
      for (let n = lo; n <= hi; n += step) { try { const q = m.powerAt(env.stats, p, n); points.push([q.total, q.power]); } catch { /* below the method's minimum */ } }
      points.push([r.total, r.power]);
      points.sort((a, b) => a[0] - b[0]);
      return points.filter((pt, i) => i === 0 || pt[0] !== points[i - 1][0]);
    }
    // The size for other targets: { target, current, total, power } or { target, error }.
    const whatIf = (targets = [.8, .9, .95]) => targets.map(target => {
      try { const x = env.calculate.solve(m, objective, { ...p, power: target }, env.stats).result; return { target, current: Math.abs(target - p.power) < 1e-12, total: x.total, power: x.power }; }
      catch (error) { return { target, error: error.message }; }
    });

    // How the size was found; nothing to say when it was given.
    const findsSize = solvesFor === 'size', rule = findsSize ? texts.allocationRule ?? '' : '';
    const receipt = () => m.receipt(inputs, p, r, objective);

    // The whole result as plain text.
    function text() {
      return [
        `STAT FIGHTER ’89 — ${texts.name}`, `${findsSize ? 'Required' : 'Size'}: ${r.total} ${m.labelsFor(inputs).unit}`,
        ...m.allocations(r, p).map(([label, value]) => `${label}: ${value}`), `Achieved ${isPower ? noun : label.toLowerCase()}: ${criterion.text}${relation ? `; target: ${criterion.targetText}` : ''}`,
        ...(!showsDropout || !Number(draft.dropout) ? [] : [enrolLine()]),
        ...receipt().map(([label, value]) => `${label}: ${value}`),
        ...tables().flatMap(t => [t.title, ...(t.columns ? [t.columns.join(' | ')] : []), ...t.rows.map(row => row.join(t.columns ? ' | ' : ': ')), ...(t.note ? [t.note] : [])]),
        ...[texts.assumptions, rule].filter(Boolean), `Engine ${record.engine} / method ${record.methodVersion}; objective: ${env.calculate.objectives[objective].label}.`, env.disclaimer,
      ].join('\n');
    }

    return { record, raw, extras, solvesFor, criterion, offers, texts, rule, receipt, planning, protocol, rcode, curve, whatIf, text };
  }

  if (typeof module !== 'undefined') module.exports = reports;
  else globalThis.StatFighter.reports = reports;
}
