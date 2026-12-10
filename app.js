/* Stop · Keep · Test — evidence-based channel budgeting
 * Topic 10 Hackathon, challenge M3 "Where should the money go?"
 *
 * Course theory built into the app:
 *  - Decision criteria with weights, chosen before the options are compared
 *  - A pass mark set in advance: scores stay hidden until the rules are locked,
 *    and changing the rules after seeing results is written into the decision record
 *  - Decisions under risk (measured channels → scored) vs uncertainty (no data → small capped test)
 *  - Sunk cost and escalation of commitment: overruling a STOP needs a reason, and biased reasons are named
 *  - Max retests: a channel can't be "given one more chance" forever
 */
(() => {
  'use strict';

  const STORE_KEY = 'stop-keep-test.v1';

  const CRITERIA = [
    { key: 'roas', name: 'Return on ad spend', desc: 'Revenue per €1 vs the target ROAS' },
    { key: 'cpa', name: 'Cost per new customer', desc: 'Actual cost vs the target' },
    { key: 'trend', name: 'Trend', desc: 'New customers vs previous period' },
    { key: 'fit', name: 'Strategic fit', desc: 'Reaches our segment, fits the brand (1–5)' },
  ];

  const EVIDENCE = {
    measured: 'Measured (tracked)',
    estimated: 'Estimated',
    none: 'None (new / untracked)',
  };

  const DEFAULT_RULES = {
    budget: 60000, targetRoas: 3, targetCpa: 30, margin: 45,
    weights: { roas: 35, cpa: 25, trend: 20, fit: 20 },
    passMark: 60, stopLine: 40, maxRetests: 1, testPerChannel: 5, testTotal: 15,
  };

  const OVERRIDE_REASONS = [
    {
      key: 'sunk', label: 'We have already invested too much in it to stop now',
      kind: 'keep', bias: 'Sunk cost fallacy',
      feedback: 'The money already spent is gone whether you keep the channel or stop it, so it can\'t justify the next euro. Ask only: "Would we start paying for this channel today, knowing what we know?"',
    },
    {
      key: 'habit', label: 'It is what we did last year, and it used to work',
      kind: 'keep', bias: 'Last year\'s habit (status quo)',
      feedback: 'This period\'s evidence is exactly what the pass mark tested, and the channel failed it. "It used to work" is the habit this tool exists to break.',
    },
    {
      key: 'face', label: 'Stopping it would admit our earlier decision was wrong',
      kind: 'keep', bias: 'Escalation of commitment',
      feedback: 'Throwing more money at a choice to justify the first decision is escalation of commitment. Stopping on evidence is good management, not a failure.',
    },
    {
      key: 'contract', label: 'We are locked into a contract for next period',
      kind: 'contract', bias: null,
      feedback: 'Not a bias, if the money truly can\'t be recovered. The channel keeps only the amount already committed, and no new money. Plan the exit for when the contract ends.',
    },
    {
      key: 'evidence', label: 'There is NEW evidence that it will improve',
      kind: 'test', bias: null,
      feedback: 'A legitimate reason, but evidence needs testing. The channel becomes a capped TEST (its last chance) and is judged against the same pass mark next period.',
    },
  ];

  // ------------------------------------------------------------------ helpers
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const nowIso = () => new Date().toISOString();
  const eur = (v) => (v === null || v === undefined || !isFinite(v)) ? '—'
    : (v < 0 ? '−€' : '€') + Math.round(Math.abs(v)).toLocaleString('en-US');
  const fmt = (v, d = 1) => (v === null || !isFinite(v)) ? '—' : v.toFixed(d);
  const pct = (v) => (v === null || !isFinite(v)) ? '—' : (v > 0 ? '+' : '') + Math.round(v * 100) + '%';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const timeStr = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function demoState() {
    const ch = (name, spend, revenue, customers, prev, fit, evidence, below = 0) =>
      ({ id: uid(), name, spend, revenue, customers, prev, fit, evidence, below, override: null });
    return {
      company: 'Kava & Co (demo coffee roaster)',
      period: 'Q1 2027',
      step: 1,
      rules: structuredClone(DEFAULT_RULES),
      locked: null,
      lastLockedRules: null,
      resultsSeen: false,
      channels: [
        ch('Google Search ads', 15000, 63000, 700, 640, 4, 'measured'),
        ch('Instagram influencers', 12000, 30000, 300, 280, 5, 'estimated'),
        ch('Facebook ads', 10000, 22000, 260, 330, 3, 'measured', 0),
        ch('Print magazine', 8000, 6400, 40, 55, 2, 'estimated', 2),
        ch('Email newsletter', 3000, 21000, 380, 300, 4, 'measured'),
        ch('Trade fair stand', 9000, 22500, 200, 230, 3, 'estimated', 1),
        ch('Local radio', 3000, 3600, 30, 35, 2, 'estimated'),
        ch('TikTok creator videos (new)', 0, 0, 0, 0, 4, 'none'),
      ],
      log: [{ t: nowIso(), kind: 'info', text: 'Demo data loaded.' }],
    };
  }

  function emptyState() {
    return {
      company: '', period: '', step: 1,
      rules: { ...structuredClone(DEFAULT_RULES), budget: 0 },
      locked: null, lastLockedRules: null, resultsSeen: false,
      channels: [{ id: uid(), name: '', spend: 0, revenue: 0, customers: 0, prev: 0, fit: 3, evidence: 'measured', below: 0, override: null }],
      log: [{ t: nowIso(), kind: 'info', text: 'Started a new, empty decision.' }],
    };
  }

  let state;
  try { state = JSON.parse(localStorage.getItem(STORE_KEY)) || demoState(); } catch { state = demoState(); }
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* private mode */ } };
  const addLog = (kind, text) => { state.log.push({ t: nowIso(), kind, text }); };

  // ------------------------------------------------------------------ model
  function metrics(c, r) {
    const roas = c.spend > 0 ? c.revenue / c.spend : null;
    const cpa = c.customers > 0 ? c.spend / c.customers : null;
    const profit = c.revenue * (r.margin / 100) - c.spend;
    const trend = c.prev > 0 ? (c.customers - c.prev) / c.prev : null;
    return { roas, cpa, profit, trend };
  }

  function scoreChannel(c, r) {
    const m = metrics(c, r);
    const parts = {
      roas: m.roas === null ? null : clamp(80 * m.roas / r.targetRoas),
      cpa: c.customers > 0 ? clamp(80 * r.targetCpa / m.cpa) : (c.spend > 0 ? 0 : null),
      trend: m.trend === null ? null : clamp(50 + 50 * m.trend),
      fit: clamp((c.fit - 1) * 25),
    };
    let sum = 0, wsum = 0;
    for (const k of Object.keys(parts)) {
      const w = Number(r.weights[k]) || 0;
      if (parts[k] === null || w <= 0) continue;
      sum += parts[k] * w; wsum += w;
    }
    return { m, parts, score: wsum ? sum / wsum : null };
  }

  function decide() {
    const r = state.rules;
    const rows = state.channels.map((c) => {
      const { m, parts, score } = scoreChannel(c, r);
      const mode = c.evidence === 'none' ? 'uncertainty' : c.evidence === 'estimated' ? 'estimate' : 'risk';
      let auto, why, cause = '';
      if (c.evidence === 'none' || score === null) {
        auto = 'TEST'; cause = 'uncertainty';
        why = 'No reliable outcome data, so this is a decision under <b>uncertainty</b>. Scoring it would be guessing. Run a small, capped test and judge it against the same pass mark next period.';
      } else if (score >= r.passMark) {
        auto = 'KEEP';
        why = `Scores <b>${Math.round(score)}</b>, above the pass mark of ${r.passMark}. ROAS ${fmt(m.roas)}× vs target ${r.targetRoas}×; cost per customer ${eur(m.cpa)} vs ${eur(r.targetCpa)}.`;
      } else if (score < r.stopLine) {
        auto = 'STOP'; cause = 'score';
        why = `Scores <b>${Math.round(score)}</b>, below the stop line of ${r.stopLine}. ROAS ${fmt(m.roas)}× vs target ${r.targetRoas}×; profit after ads ${eur(m.profit)}.`;
      } else if (c.below >= r.maxRetests) {
        auto = 'STOP'; cause = 'retests';
        why = `Scores <b>${Math.round(score)}</b>, below the pass mark of ${r.passMark}, after already missing it <b>${c.below}</b> period${c.below === 1 ? '' : 's'} in a row. The rule allows ${r.maxRetests} retest${r.maxRetests === 1 ? '' : 's'}. Another "one more chance" would be escalation of commitment.`;
      } else {
        auto = 'TEST'; cause = 'borderline';
        why = `Scores <b>${Math.round(score)}</b>: between the stop line (${r.stopLine}) and the pass mark (${r.passMark}). It gets a retest with a capped budget and must pass next period.`;
      }

      let verdict = auto;
      const ov = auto === 'STOP' ? c.override : null;
      if (ov) verdict = ov.kind === 'test' ? 'TEST' : 'KEEP';
      const notes = [];
      if (verdict === 'KEEP' && mode === 'estimate' && !ov) notes.push('Kept on estimated numbers. Track this channel properly next period.');
      return { c, m, parts, score, mode, auto, verdict, why, cause, ov, notes, newBudget: 0 };
    });

    // ---- budget allocation (same total budget)
    const B = Math.max(0, Number(r.budget) || 0);
    const capEach = B * r.testPerChannel / 100;
    const capAll = B * r.testTotal / 100;
    const tests = rows.filter((x) => x.verdict === 'TEST');
    for (const x of tests) x.newBudget = x.c.spend > 0 ? Math.min(x.c.spend, capEach) : capEach;
    const testSum = tests.reduce((s, x) => s + x.newBudget, 0);
    if (testSum > capAll && testSum > 0) for (const x of tests) x.newBudget *= capAll / testSum;

    const contracts = rows.filter((x) => x.ov && x.ov.kind === 'contract');
    for (const x of contracts) x.newBudget = Math.min(Number(x.ov.committed) || 0, B);

    const used = rows.reduce((s, x) => s + x.newBudget, 0);
    const remainder = Math.max(0, B - used);
    const keeps = rows.filter((x) => x.verdict === 'KEEP' && !(x.ov && x.ov.kind === 'contract'));
    const weightOf = (x) => Math.max(x.c.spend, 1) * ((x.score ?? r.passMark) / r.passMark);
    const wsum = keeps.reduce((s, x) => s + weightOf(x), 0);
    for (const x of keeps) x.newBudget = wsum ? remainder * weightOf(x) / wsum : 0;
    for (const x of rows) x.newBudget = Math.round(x.newBudget / 10) * 10;
    const allocated = rows.reduce((s, x) => s + x.newBudget, 0);
    return { rows, B, reserve: B - allocated };
  }

  function biasFlags() {
    const fromOverrides = decide().rows.filter((x) => x.ov && x.ov.bias).length;
    const fromLog = state.log.filter((l) => l.kind === 'flag').length;
    return fromOverrides + fromLog;
  }

  // ------------------------------------------------------------------ header & stepper
  function renderHeader() {
    $('#company').value = state.company;
    $('#period').value = state.period;
    const pill = $('#qualityPill');
    if (!state.locked) { pill.className = 'pill neutral'; pill.textContent = '🔓 Rules not locked'; return; }
    const n = biasFlags();
    pill.className = 'pill ' + (n ? 'warn' : 'good');
    pill.textContent = n ? `⚠ ${n} bias flag${n === 1 ? '' : 's'}` : '✓ Rules locked · no bias flags';
  }

  function goto(step) {
    state.step = step;
    save();
    renderStepper();
    $$('.panel').forEach((p) => { p.hidden = Number(p.dataset.panel) !== step; });
    if (step === 2) renderChannels();
    if (step === 3) renderDecide();
    if (step === 4) renderRecord();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderStepper() {
    $$('.step').forEach((b) => {
      const s = Number(b.dataset.step);
      b.classList.toggle('active', s === state.step);
      b.classList.toggle('done', s !== state.step && ((s === 1 && !!state.locked) || (s === 2 && state.channels.some((c) => c.name)) || (s === 3 && state.resultsSeen)));
    });
  }

  // ------------------------------------------------------------------ step 1: rules
  function renderRules() {
    const r = state.rules;
    const locked = !!state.locked;
    $$('.rule').forEach((inp) => { inp.value = r[inp.dataset.rule]; inp.disabled = locked; });
    $('#budgetFromSpend').disabled = locked;

    const box = $('#weights');
    box.innerHTML = CRITERIA.map((c) => `
      <div class="weight-row">
        <div class="wname"><b>${c.name}</b><small>${c.desc}</small></div>
        <input type="range" min="0" max="60" step="5" data-weight="${c.key}" value="${r.weights[c.key]}" ${locked ? 'disabled' : ''} aria-label="${c.name} weight">
        <div class="wval" id="wv-${c.key}">${r.weights[c.key]}</div>
      </div>`).join('');
    renderWeightTotal();
    renderThresholds();
    renderLockBox();
  }

  function renderWeightTotal() {
    const w = state.rules.weights;
    const total = Object.values(w).reduce((a, b) => a + Number(b), 0);
    $('#weightTotal').textContent = total;
    for (const c of CRITERIA) {
      const el = $(`#wv-${c.key}`);
      if (el) el.textContent = total ? Math.round(w[c.key] / total * 100) + '%' : '0%';
    }
  }

  function renderThresholds() {
    const r = state.rules;
    const sl = clamp(Number(r.stopLine)), pm = clamp(Number(r.passMark));
    const v = $('#thresholdViz');
    if (sl > pm) { v.innerHTML = '<div class="tz-stop" style="width:100%">The stop line must be lower than the pass mark</div>'; return; }
    v.innerHTML = `
      <div class="tz-stop" style="width:${sl}%">${sl >= 12 ? 'STOP &lt; ' + sl : ''}</div>
      <div class="tz-test" style="width:${pm - sl}%">${pm - sl >= 10 ? 'TEST' : ''}</div>
      <div class="tz-keep" style="width:${100 - pm}%">${100 - pm >= 12 ? 'KEEP ≥ ' + pm : ''}</div>`;
  }

  function rulesProblems() {
    const r = state.rules;
    const p = [];
    if (!(r.budget > 0)) p.push('Set a budget above €0.');
    if (!(r.targetRoas > 0) || !(r.targetCpa > 0)) p.push('Set the target ROAS and the target cost per customer.');
    if (!Object.values(r.weights).some((w) => w > 0)) p.push('Give at least one criterion a weight.');
    if (Number(r.stopLine) >= Number(r.passMark)) p.push('The stop line must be lower than the pass mark.');
    return p;
  }

  function renderLockBox() {
    const box = $('#lockBox');
    if (state.locked) {
      box.className = 'lock-box locked';
      box.innerHTML = `<div><h3>🔒 Rules locked ${timeStr(state.locked.at)}</h3><p>The pass mark was set before the results were shown. Step 3 now shows the verdicts.</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost small" id="unlockBtn">Unlock rules…</button><button class="btn" data-goto="2">Next: evidence →</button></div>`;
      return;
    }
    const problems = rulesProblems();
    box.className = 'lock-box open';
    box.innerHTML = `<div><h3>Lock the rules before you see any results</h3><p>${problems.length ? '⚠ ' + problems.join(' ') : 'After locking, the targets, weights and pass mark can\'t be changed silently.'}</p></div>
      <button class="btn big" id="lockBtn" ${problems.length ? 'disabled' : ''}>🔒 Lock rules</button>`;
  }

  function diffRules(a, b) {
    if (!a) return [];
    const out = [];
    const names = { budget: 'budget', targetRoas: 'target ROAS', targetCpa: 'target cost per customer', margin: 'margin', passMark: 'pass mark', stopLine: 'stop line', maxRetests: 'max retests', testPerChannel: 'test budget per channel', testTotal: 'total test budget' };
    for (const k of Object.keys(names)) if (Number(a[k]) !== Number(b[k])) out.push(`${names[k]} ${a[k]} → ${b[k]}`);
    for (const c of CRITERIA) if (Number(a.weights[c.key]) !== Number(b.weights[c.key])) out.push(`weight of ${c.name.toLowerCase()} ${a.weights[c.key]} → ${b.weights[c.key]}`);
    return out;
  }

  function lockRules() {
    if (rulesProblems().length) return;
    const changes = diffRules(state.lastLockedRules, state.rules);
    if (changes.length && state.resultsSeen) {
      addLog('flag', `Rules changed AFTER results were visible: ${changes.join('; ')}. Moving the pass mark after seeing results defeats the point of setting it in advance.`);
      toast('Rules locked. The change after seeing results is flagged in the record.');
    } else {
      addLog('lock', `Rules locked: pass mark ${state.rules.passMark}, stop line ${state.rules.stopLine}, max retests ${state.rules.maxRetests}.`);
      toast('Rules locked. Results are now visible in step 3.');
    }
    state.locked = { at: nowIso() };
    state.lastLockedRules = structuredClone(state.rules);
    save();
    renderAll();
  }

  async function unlockRules() {
    const ok = await confirmBox('Unlock the rules?',
      state.resultsSeen
        ? 'You have already seen the results. If you now change the pass mark, criteria or targets, the decision record will show exactly what you changed, flagged as "rules moved after results".'
        : 'You can change the rules, then lock them again.');
    if (!ok) return;
    state.locked = null;
    addLog('info', 'Rules unlocked.');
    save();
    renderAll();
  }

  // ------------------------------------------------------------------ step 2: channels
  function renderChannels() {
    const tb = $('#channelRows');
    tb.innerHTML = state.channels.map((c) => `
      <tr data-id="${c.id}">
        <td class="c-name"><input type="text" data-f="name" value="${esc(c.name)}" placeholder="e.g. Google Search ads"></td>
        <td class="c-num"><input type="number" min="0" step="100" data-f="spend" value="${c.spend}"></td>
        <td class="c-num"><input type="number" min="0" step="100" data-f="revenue" value="${c.revenue}"></td>
        <td class="c-small"><input type="number" min="0" step="1" data-f="customers" value="${c.customers}"></td>
        <td class="c-small"><input type="number" min="0" step="1" data-f="prev" value="${c.prev}"></td>
        <td class="c-small"><select data-f="fit">${[1, 2, 3, 4, 5].map((v) => `<option value="${v}" ${c.fit == v ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td class="c-sel"><select data-f="evidence">${Object.entries(EVIDENCE).map(([k, l]) => `<option value="${k}" ${c.evidence === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td class="c-small"><input type="number" min="0" max="12" step="1" data-f="below" value="${c.below}"></td>
        <td class="num calc" data-calc="roas"></td>
        <td class="num calc" data-calc="cpa"></td>
        <td class="num calc" data-calc="profit"></td>
        <td><button class="del" data-del="${c.id}" title="Remove channel" aria-label="Remove channel">×</button></td>
      </tr>`).join('');
    updateCalcs();
  }

  function updateCalcs() {
    const r = state.rules;
    let s = 0, rev = 0, cus = 0;
    for (const c of state.channels) {
      const tr = $(`tr[data-id="${c.id}"]`);
      const m = metrics(c, r);
      s += c.spend; rev += c.revenue; cus += c.customers;
      if (!tr) continue;
      $('[data-calc=roas]', tr).textContent = m.roas === null ? '—' : fmt(m.roas) + '×';
      $('[data-calc=cpa]', tr).textContent = eur(m.cpa);
      const p = $('[data-calc=profit]', tr);
      p.textContent = c.spend || c.revenue ? eur(m.profit) : '—';
      p.classList.toggle('neg', m.profit < 0);
    }
    $('#totSpend').textContent = eur(s);
    $('#totRevenue').textContent = eur(rev);
    $('#totCustomers').textContent = cus.toLocaleString('en-US');
    $('#totRoas').textContent = s ? fmt(rev / s) + '×' : '—';
    $('#totCpa').textContent = cus ? eur(s / cus) : '—';
    const tp = rev * r.margin / 100 - s;
    $('#totProfit').textContent = eur(tp);
    $('#totProfit').classList.toggle('neg', tp < 0);
  }

  // ------------------------------------------------------------------ step 3: decide
  function renderDecide() {
    const locked = !!state.locked;
    $('#decideLocked').hidden = locked;
    $('#decideContent').hidden = !locked;
    if (!locked) return;
    if (!state.resultsSeen) { state.resultsSeen = true; save(); renderStepper(); }
    const r = state.rules;
    const { rows, B, reserve } = decide();
    $('#pmLabel').textContent = r.passMark;
    $('#slLabel').textContent = r.stopLine;

    const group = (v) => rows.filter((x) => x.verdict === v);
    const sumNew = (xs) => xs.reduce((s, x) => s + x.newBudget, 0);
    const stopped = group('STOP');
    const moved = rows.reduce((s, x) => s + Math.max(0, x.c.spend - x.newBudget), 0);
    $('#summary').innerHTML = `
      <div class="sum-card keep"><div class="label">Keep</div><div class="big">${group('KEEP').length}</div><div class="sub">channels · ${eur(sumNew(group('KEEP')))} next period</div></div>
      <div class="sum-card test"><div class="label">Test</div><div class="big">${group('TEST').length}</div><div class="sub">channels · ${eur(sumNew(group('TEST')))} capped</div></div>
      <div class="sum-card stop"><div class="label">Stop</div><div class="big">${stopped.length}</div><div class="sub">channels · frees ${eur(stopped.reduce((s, x) => s + x.c.spend, 0))}</div></div>
      <div class="sum-card freed"><div class="label">Money moved</div><div class="big">${eur(moved)}</div><div class="sub">of ${eur(B)} · same total budget${reserve > 0 ? ` · ${eur(reserve)} unallocated` : ''}</div></div>`;

    $('#verdicts').innerHTML = rows.map((x) => {
      const c = x.c;
      const modeLabel = { risk: 'Risk · measured', estimate: 'Risk · estimated', uncertainty: 'Uncertainty' }[x.mode];
      const color = { KEEP: 'var(--keep-bar)', TEST: 'var(--test-bar)', STOP: 'var(--stop-bar)' }[x.auto];
      const scoreHtml = x.score === null || x.mode === 'uncertainty'
        ? '<div class="muted small-text">No score: there is no data to score</div>'
        : `<div class="scorebar"><div class="fill" style="width:${x.score}%;background:${color}"></div>
             <div class="mark stopline" style="left:${r.stopLine}%" title="Stop line ${r.stopLine}"></div>
             <div class="mark" style="left:${r.passMark}%" title="Pass mark ${r.passMark}"></div></div>
           <div class="scoreval"><span>Score <b>${Math.round(x.score)}</b>/100</span>
             <details><summary>breakdown</summary><ul class="breakdown">${CRITERIA.map((k) => `<li>${k.name}: ${x.parts[k.key] === null ? 'n/a' : Math.round(x.parts[k.key])}</li>`).join('')}</ul></details></div>`;
      let flags = '';
      if (x.ov) {
        flags += x.ov.bias
          ? `<span class="flag">⚠ Overruled the STOP: “${esc(x.ov.label)}”. <b>${x.ov.bias}</b>.</span>`
          : `<span class="flag info">Overruled the STOP: “${esc(x.ov.label)}”${x.ov.evidence ? `. Evidence: ${esc(x.ov.evidence)}` : ''}${x.ov.kind === 'contract' ? `. Committed: ${eur(x.ov.committed)}. Plan the exit.` : ''}</span>`;
      }
      for (const n of x.notes) flags += `<span class="note">ℹ ${n}</span>`;
      const delta = x.newBudget - c.spend;
      const action = x.ov
        ? `<button class="btn ghost small" data-undo-override="${c.id}">Undo override</button>`
        : x.auto === 'STOP' ? `<button class="btn ghost small" data-override="${c.id}">Keep anyway…</button>` : '';
      return `
        <div class="vrow">
          <div class="vname"><b>${esc(c.name) || '<span class="muted">Unnamed channel</span>'}</b><span class="mode ${x.mode}">${modeLabel}</span></div>
          <div>${scoreHtml}</div>
          <div><span class="chip ${x.verdict}${x.ov ? ' over' : ''}">${x.verdict}</span></div>
          <div class="why">${x.why}${flags}</div>
          <div class="vbudget"><div class="from">${eur(c.spend)} →</div><div class="to">${eur(x.newBudget)}</div>
            <div class="delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${delta === 0 ? 'no change' : (delta > 0 ? '+' : '−') + eur(Math.abs(delta)).replace('€', '€')}</div>${action}</div>
        </div>`;
    }).join('');

    const max = Math.max(1, ...rows.map((x) => Math.max(x.c.spend, x.newBudget)));
    const barColor = { KEEP: 'var(--keep-bar)', TEST: 'var(--test-bar)', STOP: 'var(--stop-bar)' };
    $('#realloc').innerHTML = `
      <div class="realloc-legend"><span><i style="background:#cfd4dc"></i>Last period</span><span><i style="background:var(--keep-bar)"></i>Next period (colour = verdict)</span></div>
      ${rows.map((x) => `
        <div class="realloc-row">
          <div class="small-text"><b>${esc(x.c.name) || 'Unnamed'}</b></div>
          <div class="realloc-bars">
            <div class="rbar old" style="width:${x.c.spend / max * 100}%"></div>
            <div class="rbar" style="width:${x.newBudget / max * 100}%;background:${barColor[x.verdict]}"></div>
          </div>
          <div class="realloc-num">${eur(x.c.spend)} → <b>${eur(x.newBudget)}</b></div>
        </div>`).join('')}
      <div class="realloc-total"><span>Total</span><span>${eur(rows.reduce((s, x) => s + x.c.spend, 0))} → ${eur(B - reserve)}${reserve > 0 ? ` (+ ${eur(reserve)} unallocated)` : ''}</span></div>`;
  }

  // ------------------------------------------------------------------ override dialog
  let ovChannel = null, ovReason = null;

  function openOverride(id) {
    const c = state.channels.find((x) => x.id === id);
    if (!c) return;
    ovChannel = c; ovReason = null;
    $('#ovTitle').textContent = `Keep “${c.name || 'this channel'}” anyway?`;
    $('#ovIntro').textContent = 'The pre-set rules say STOP. You can overrule them, but you must give the real reason. It goes into the decision record.';
    $('#ovReasons').innerHTML = OVERRIDE_REASONS.map((o) => `
      <label class="reason"><input type="radio" name="ovr" value="${o.key}"> <span>${o.label}</span></label>`).join('') +
      `<label class="reason" id="committedWrap" hidden style="display:none">How much is already committed for next period (€)?<input type="number" id="ovCommitted" min="0" step="100" value="${c.spend}"></label>`;
    $('#ovFeedback').hidden = true;
    $('#ovEvidenceWrap').hidden = true;
    $('#ovEvidence').value = '';
    $('#ovConfirm').disabled = true;
    $('#ovConfirm').textContent = 'Overrule';
    $('#overrideModal').hidden = false;
  }

  function onReasonPick(key) {
    ovReason = OVERRIDE_REASONS.find((o) => o.key === key);
    $$('.reason').forEach((l) => l.classList.toggle('sel', $('input', l)?.value === key));
    const fb = $('#ovFeedback');
    fb.hidden = false;
    fb.className = 'feedback ' + (ovReason.bias ? 'bias' : ovReason.kind === 'test' ? 'ok' : 'info');
    fb.innerHTML = `<b>${ovReason.bias ? '⚠ ' + ovReason.bias : '✓ Not a bias'}</b>${ovReason.feedback}`;
    $('#ovEvidenceWrap').hidden = ovReason.kind !== 'test';
    const cw = $('#committedWrap');
    cw.hidden = ovReason.kind !== 'contract';
    cw.style.display = ovReason.kind === 'contract' ? 'flex' : 'none';
    cw.style.flexDirection = 'column';
    const btn = $('#ovConfirm');
    btn.textContent = ovReason.bias ? 'Keep anyway, and record the bias' : ovReason.kind === 'test' ? 'Make it a last-chance TEST' : 'Keep only the committed amount';
    btn.className = 'btn ' + (ovReason.bias ? 'danger' : '');
    validateOverride();
  }

  function validateOverride() {
    const btn = $('#ovConfirm');
    if (!ovReason) { btn.disabled = true; return; }
    if (ovReason.kind === 'test') btn.disabled = $('#ovEvidence').value.trim().length < 10;
    else btn.disabled = false;
  }

  function confirmOverride() {
    if (!ovChannel || !ovReason) return;
    const ov = { key: ovReason.key, label: ovReason.label, kind: ovReason.kind, bias: ovReason.bias, at: nowIso() };
    if (ovReason.kind === 'test') ov.evidence = $('#ovEvidence').value.trim();
    if (ovReason.kind === 'contract') ov.committed = Math.max(0, Number($('#ovCommitted').value) || 0);
    ovChannel.override = ov;
    addLog(ov.bias ? 'override-bias' : 'override', `STOP overruled for “${ovChannel.name}”: ${ov.label}${ov.bias ? ` [${ov.bias}]` : ''}${ov.evidence ? ` (evidence: ${ov.evidence})` : ''}.`);
    closeOverride();
    save();
    renderAll();
  }

  function closeOverride() { $('#overrideModal').hidden = true; ovChannel = null; ovReason = null; }

  // ------------------------------------------------------------------ step 4: record
  function renderRecord() {
    const rec = $('#record');
    if (state.locked && !state.resultsSeen) { state.resultsSeen = true; save(); }
    const r = state.rules;
    const { rows, B, reserve } = decide();
    const wTotal = Object.values(r.weights).reduce((a, b) => a + Number(b), 0) || 1;
    const flags = biasFlags();
    const flaggedLog = state.log.filter((l) => l.kind === 'flag');
    const overrides = rows.filter((x) => x.ov);
    rec.innerHTML = `
      <h1>Channel budget decision: ${esc(state.company || 'Unnamed company')}</h1>
      <p class="sub">Period: <b>${esc(state.period || '—')}</b> · Prepared ${timeStr(nowIso())} · Total budget ${eur(B)} (not increased)</p>
      <p class="sub">${state.locked ? `Rules locked <b>${timeStr(state.locked.at)}</b>, before the results were shown.` : '<span class="flagged">Rules are NOT locked, so this is a draft and not a decision.</span>'}
        Decision quality: ${flags ? `<span class="flagged">${flags} bias flag${flags === 1 ? '' : 's'}</span>` : '<span class="ok">no bias flags</span>'}</p>

      <h2>1. Decision rules (set in advance)</h2>
      <table><tbody>
        <tr><th>Targets</th><td>ROAS ${r.targetRoas}× · cost per new customer ${eur(r.targetCpa)} · gross margin ${r.margin}%</td></tr>
        <tr><th>Criteria &amp; weights</th><td>${CRITERIA.map((c) => `${c.name} ${Math.round(r.weights[c.key] / wTotal * 100)}%`).join(' · ')}</td></tr>
        <tr><th>Pass mark</th><td>KEEP if score ≥ <b>${r.passMark}</b> · STOP if score &lt; <b>${r.stopLine}</b> · TEST in between</td></tr>
        <tr><th>Escalation rule</th><td>Max ${r.maxRetests} retest${r.maxRetests === 1 ? '' : 's'}, then STOP</td></tr>
        <tr><th>Test budgets</th><td>Max ${r.testPerChannel}% of budget per test (${eur(B * r.testPerChannel / 100)}), max ${r.testTotal}% for all tests (${eur(B * r.testTotal / 100)})</td></tr>
        <tr><th>Uncertainty rule</th><td>Channels with no reliable data are not scored. They get a small, capped TEST.</td></tr>
      </tbody></table>

      <h2>2. Decisions</h2>
      <table>
        <thead><tr><th>Channel</th><th>Evidence</th><th class="num">ROAS</th><th class="num">Score</th><th>Verdict</th><th class="num">Last period</th><th class="num">Next period</th></tr></thead>
        <tbody>${rows.map((x) => `<tr>
          <td>${esc(x.c.name)}</td>
          <td>${EVIDENCE[x.c.evidence]}${x.mode === 'uncertainty' ? ' → uncertainty' : ' → risk'}</td>
          <td class="num">${x.m.roas === null ? '—' : fmt(x.m.roas) + '×'}</td>
          <td class="num">${x.score === null || x.mode === 'uncertainty' ? '—' : Math.round(x.score)}</td>
          <td><b>${x.verdict}</b>${x.ov ? ' <span class="flagged">(overruled)</span>' : ''}</td>
          <td class="num">${eur(x.c.spend)}</td>
          <td class="num"><b>${eur(x.newBudget)}</b></td></tr>`).join('')}
          <tr><td colspan="5"><b>Total</b></td><td class="num"><b>${eur(rows.reduce((s, x) => s + x.c.spend, 0))}</b></td><td class="num"><b>${eur(B - reserve)}</b></td></tr>
        </tbody>
      </table>

      <h2>3. Why: one line per channel</h2>
      <ul>${rows.map((x) => `<li><b>${esc(x.c.name)}: ${x.verdict}.</b> ${x.why.replace(/<[^>]+>/g, '')}</li>`).join('')}</ul>

      <h2>4. Overrides &amp; bias check</h2>
      ${overrides.length || flaggedLog.length ? `<ul>
        ${overrides.map((x) => `<li class="${x.ov.bias ? 'flagged' : ''}">${esc(x.c.name)}: STOP overruled, “${esc(x.ov.label)}”${x.ov.bias ? ` → ${x.ov.bias}` : ' (no bias)'}${x.ov.evidence ? `. Evidence: ${esc(x.ov.evidence)}` : ''}</li>`).join('')}
        ${flaggedLog.map((l) => `<li class="flagged">${timeStr(l.t)}: ${esc(l.text)}</li>`).join('')}
      </ul>` : '<p class="ok">No STOP was overruled and the rules were not changed after the results were seen.</p>'}

      <h2>5. Test plan</h2>
      ${rows.filter((x) => x.verdict === 'TEST').length ? `<ul>${rows.filter((x) => x.verdict === 'TEST').map((x) => `<li><b>${esc(x.c.name)}</b>: ${eur(x.newBudget)}. Must reach score ≥ ${r.passMark} (ROAS ≥ ${fmt(r.targetRoas * r.passMark / 80)}× if judged on ROAS alone) by the end of ${esc(state.period || 'next period')}, or it is stopped. Track sales from this channel separately from day 1.</li>`).join('')}</ul>` : '<p>No channels are being tested.</p>'}

      <h2>6. Activity log</h2>
      <ul>${state.log.slice(-15).map((l) => `<li class="${l.kind === 'flag' || l.kind === 'override-bias' ? 'flagged' : ''}">${timeStr(l.t)}: ${esc(l.text)}</li>`).join('')}</ul>

      <div class="sign"><div>Marketing manager</div><div>Approved by</div></div>`;
  }

  function downloadCsv() {
    const { rows } = decide();
    const head = ['Channel', 'Evidence', 'Decision mode', 'Spend', 'Revenue', 'New customers', 'ROAS', 'Cost per customer', 'Score', 'Verdict', 'Overruled', 'Next period budget'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [head.map(q).join(',')].concat(rows.map((x) => [
      x.c.name, EVIDENCE[x.c.evidence], x.mode, x.c.spend, x.c.revenue, x.c.customers,
      x.m.roas === null ? '' : x.m.roas.toFixed(2), x.m.cpa === null ? '' : x.m.cpa.toFixed(2),
      x.score === null || x.mode === 'uncertainty' ? '' : Math.round(x.score), x.verdict,
      x.ov ? `${x.ov.label}${x.ov.bias ? ' [' + x.ov.bias + ']' : ''}` : '', x.newBudget,
    ].map(q).join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `stop-keep-test-${(state.company || 'decision').replace(/[^\w-]+/g, '-').toLowerCase()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ------------------------------------------------------------------ small UI helpers
  let toastTimer;
  function toast(text, actionLabel, action) {
    const t = $('#toast');
    t.innerHTML = esc(text);
    if (actionLabel) {
      const b = document.createElement('button');
      b.className = 'btn link'; b.style.color = '#9fc0ff'; b.style.marginLeft = '12px';
      b.textContent = actionLabel;
      b.onclick = () => { t.hidden = true; action(); };
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4500);
  }

  function confirmBox(title, text) {
    return new Promise((resolve) => {
      $('#cfTitle').textContent = title;
      $('#cfText').textContent = text;
      $('#confirmModal').hidden = false;
      const done = (v) => { $('#confirmModal').hidden = true; $('#cfOk').onclick = $('#cfCancel').onclick = null; resolve(v); };
      $('#cfOk').onclick = () => done(true);
      $('#cfCancel').onclick = () => done(false);
    });
  }

  function renderAll() {
    renderHeader();
    renderRules();
    goto(state.step || 1);
  }

  // ------------------------------------------------------------------ events
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (g) { goto(Number(g.dataset.goto)); return; }
    const s = e.target.closest('.step');
    if (s) { goto(Number(s.dataset.step)); return; }
    if (e.target.id === 'lockBtn') { lockRules(); return; }
    if (e.target.id === 'unlockBtn') { unlockRules(); return; }
    const ov = e.target.closest('[data-override]');
    if (ov) { openOverride(ov.dataset.override); return; }
    const uo = e.target.closest('[data-undo-override]');
    if (uo) {
      const c = state.channels.find((x) => x.id === uo.dataset.undoOverride);
      if (c) { addLog('info', `Override removed for “${c.name}”. The STOP stands.`); c.override = null; save(); renderAll(); }
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const i = state.channels.findIndex((x) => x.id === del.dataset.del);
      if (i < 0) return;
      const [removed] = state.channels.splice(i, 1);
      save(); renderChannels(); renderHeader();
      toast(`Removed “${removed.name || 'channel'}”`, 'Undo', () => { state.channels.splice(i, 0, removed); save(); renderChannels(); });
    }
  });

  $('#company').addEventListener('input', (e) => { state.company = e.target.value; save(); });
  $('#period').addEventListener('input', (e) => { state.period = e.target.value; save(); });

  $('main').addEventListener('input', (e) => {
    const t = e.target;
    if (t.classList.contains('rule')) {
      state.rules[t.dataset.rule] = Number(t.value);
      save(); renderThresholds(); renderLockBox(); updateCalcs();
      return;
    }
    if (t.dataset.weight) {
      state.rules.weights[t.dataset.weight] = Number(t.value);
      save(); renderWeightTotal(); renderLockBox();
      return;
    }
    const tr = t.closest('tr[data-id]');
    if (tr && t.dataset.f) {
      const c = state.channels.find((x) => x.id === tr.dataset.id);
      if (!c) return;
      const f = t.dataset.f;
      c[f] = (f === 'name' || f === 'evidence') ? t.value : Math.max(0, Number(t.value) || 0);
      save(); updateCalcs(); renderStepper();
    }
  });
  $('main').addEventListener('change', (e) => { if (e.target.closest('tr[data-id]')) updateCalcs(); });

  $('#addChannel').onclick = () => {
    state.channels.push({ id: uid(), name: '', spend: 0, revenue: 0, customers: 0, prev: 0, fit: 3, evidence: 'measured', below: 0, override: null });
    save(); renderChannels();
    const inputs = $$('#channelRows input[data-f=name]');
    inputs[inputs.length - 1]?.focus();
  };
  $('#budgetFromSpend').onclick = () => {
    state.rules.budget = state.channels.reduce((s, c) => s + c.spend, 0);
    save(); renderRules();
  };
  $('#demoBtn').onclick = async () => {
    if (await confirmBox('Load the demo company?', 'This replaces the current decision with the demo coffee roaster (8 channels, €60,000 budget).')) {
      state = demoState(); save(); renderAll(); toast('Demo loaded. Start at step 1: set the rules.');
    }
  };
  $('#resetBtn').onclick = async () => {
    if (await confirmBox('Start an empty decision?', 'This clears the current channels and rules.')) { state = emptyState(); save(); renderAll(); }
  };
  $('#printBtn').onclick = () => window.print();
  $('#csvBtn').onclick = downloadCsv;

  $('#ovReasons').addEventListener('change', (e) => { if (e.target.name === 'ovr') onReasonPick(e.target.value); });
  $('#ovEvidence').addEventListener('input', validateOverride);
  $('#ovCancel').onclick = closeOverride;
  $('#ovConfirm').onclick = confirmOverride;
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeOverride(); $('#confirmModal').hidden = true; } });

  // test hook
  window.__skt = { get state() { return state; }, decide };

  renderAll();
})();
