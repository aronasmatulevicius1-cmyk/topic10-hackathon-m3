/* Market Wise: evidence-based channel budgeting
 * Topic 10 Hackathon, challenge M3 "Where should the money go?"
 *
 * Course model in the app:
 *  - Decision criteria with weights, chosen before the options are compared
 *  - A pass mark set in advance: scores stay hidden until the rules are locked,
 *    and changing the rules after seeing results is written into the record
 *  - Risk (measured channels are scored) vs uncertainty (no data: small capped test)
 *  - Sunk cost and escalation of commitment: overruling a stop needs a reason,
 *    biased reasons are named, and the retest limit ends "one more chance"
 */
(() => {
  'use strict';

  const STORE_KEY = 'stop-keep-test.v1';

  const CRITERIA = [
    { key: 'roas', name: 'Revenue per €1 (ROAS)' },
    { key: 'cpa', name: 'Cost per new customer' },
    { key: 'trend', name: 'Customer trend' },
    { key: 'fit', name: 'Strategic fit' },
  ];

  const EVIDENCE = { measured: 'Measured', estimated: 'Estimated', none: 'None' };
  const MODE = { risk: 'Measured', estimate: 'Estimated', uncertainty: 'No data' };

  const DEFAULT_RULES = {
    budget: 60000, targetRoas: 3, targetCpa: 30, margin: 45,
    weights: { roas: 35, cpa: 25, trend: 20, fit: 20 },
    passMark: 60, stopLine: 40, maxRetests: 1, testPerChannel: 5, testTotal: 15,
  };

  const REASONS = [
    {
      key: 'sunk', label: 'We have already invested too much to stop now.',
      kind: 'keep', bias: 'Sunk cost fallacy',
      text: 'Money already spent is gone whether you keep the channel or not. The only question is whether you would start paying for it today.',
    },
    {
      key: 'habit', label: 'We used it last year and it worked then.',
      kind: 'keep', bias: 'Status quo bias',
      text: 'This period\'s results are what the pass mark tested, and the channel failed it. Last year is not evidence for next year.',
    },
    {
      key: 'face', label: 'Stopping would admit our earlier decision was wrong.',
      kind: 'keep', bias: 'Escalation of commitment',
      text: 'Spending more to justify an earlier choice is escalation of commitment. Stopping on evidence is a sound decision.',
    },
    {
      key: 'contract', label: 'We are under contract for next period.',
      kind: 'contract', bias: null,
      text: 'Not a bias if the money cannot be recovered. The channel keeps only the committed amount and no new money. Plan the exit.',
    },
    {
      key: 'evidence', label: 'We have new evidence that it will improve.',
      kind: 'test', bias: null,
      text: 'A valid reason, but it still needs testing. The channel becomes a final test with a capped budget and the same pass mark.',
    },
  ];

  // ------------------------------------------------------------- helpers
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const nowIso = () => new Date().toISOString();
  const NA = 'n/a';
  const eur = (v) => (v === null || v === undefined || !isFinite(v)) ? NA
    : (v < 0 ? '-€' : '€') + Math.round(Math.abs(v)).toLocaleString('en-US');
  const fmt = (v, d = 1) => (v === null || !isFinite(v)) ? NA : v.toFixed(d);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const timeStr = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function demoState() {
    const ch = (name, spend, revenue, customers, prev, fit, evidence, below = 0) =>
      ({ id: uid(), name, spend, revenue, customers, prev, fit, evidence, below, override: null });
    return {
      company: 'Kava & Co (demo coffee roaster)',
      period: 'Q1 2027',
      step: 1,
      rules: structuredClone(DEFAULT_RULES),
      locked: null, lastLockedRules: null, resultsSeen: false,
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
      company: '', period: (() => { const n = nextQuarter(); return `${n.q} ${n.y}`; })(), step: 1,
      rules: { ...structuredClone(DEFAULT_RULES), budget: 0 },
      locked: null, lastLockedRules: null, resultsSeen: false,
      channels: [{ id: uid(), name: '', spend: 0, revenue: 0, customers: 0, prev: 0, fit: 3, evidence: 'measured', below: 0, override: null }],
      log: [{ t: nowIso(), kind: 'info', text: 'New decision started.' }],
    };
  }

  let state;
  try { state = JSON.parse(localStorage.getItem(STORE_KEY)) || demoState(); } catch { state = demoState(); }
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* storage blocked */ } };
  const addLog = (kind, text) => { state.log.push({ t: nowIso(), kind, text }); };

  // ------------------------------------------------------------- model
  function metrics(c, r) {
    return {
      roas: c.spend > 0 ? c.revenue / c.spend : null,
      cpa: c.customers > 0 ? c.spend / c.customers : null,
      profit: c.revenue * (r.margin / 100) - c.spend,
      trend: c.prev > 0 ? (c.customers - c.prev) / c.prev : null,
    };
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
      const noData = c.evidence === 'none' || (!c.spend && !c.revenue && !c.customers);
      const mode = noData ? 'uncertainty' : c.evidence === 'estimated' ? 'estimate' : 'risk';
      const s = score === null ? null : Math.round(score);
      let auto, why;
      if (noData || score === null) {
        auto = 'TEST';
        why = 'No data to score, so this is a decision under uncertainty. Small capped test.';
      } else if (score >= r.passMark) {
        auto = 'KEEP';
        why = `Passed. ROAS ${fmt(m.roas)}x against a target of ${r.targetRoas}x.`;
      } else if (score < r.stopLine) {
        auto = 'STOP';
        why = `Below the stop line. ROAS ${fmt(m.roas)}x, profit after spend ${eur(m.profit)}.`;
      } else if (c.below >= r.maxRetests) {
        auto = 'STOP';
        why = `Missed the pass mark again after ${plural(c.below, 'period')}. No retests left. Another chance would be escalation of commitment.`;
      } else {
        auto = 'TEST';
        why = `Between the stop line and the pass mark. One retest with a capped budget.`;
      }
      const ov = auto === 'STOP' ? c.override : null;
      const verdict = ov ? (ov.kind === 'test' ? 'TEST' : 'KEEP') : auto;
      const note = verdict === 'KEEP' && mode === 'estimate' && !ov ? 'Based on estimates. Track it properly next period.' : '';
      return { c, m, parts, score, s, mode, auto, verdict, why, ov, note, newBudget: 0 };
    });

    // Budget allocation: the total stays the same.
    const B = Math.max(0, Number(r.budget) || 0);
    const capEach = B * r.testPerChannel / 100;
    const capAll = B * r.testTotal / 100;
    const tests = rows.filter((x) => x.verdict === 'TEST');
    for (const x of tests) x.newBudget = x.c.spend > 0 ? Math.min(x.c.spend, capEach) : capEach;
    const testSum = tests.reduce((s, x) => s + x.newBudget, 0);
    if (testSum > capAll && testSum > 0) for (const x of tests) x.newBudget *= capAll / testSum;
    for (const x of rows) if (x.ov && x.ov.kind === 'contract') x.newBudget = Math.min(Number(x.ov.committed) || 0, B);
    const remainder = Math.max(0, B - rows.reduce((s, x) => s + x.newBudget, 0));
    const keeps = rows.filter((x) => x.verdict === 'KEEP' && !(x.ov && x.ov.kind === 'contract'));
    const weightOf = (x) => Math.max(x.c.spend, 1) * ((x.score ?? r.passMark) / r.passMark);
    const wsum = keeps.reduce((s, x) => s + weightOf(x), 0);
    for (const x of keeps) x.newBudget = wsum ? remainder * weightOf(x) / wsum : 0;
    for (const x of rows) x.newBudget = Math.round(x.newBudget / 10) * 10;
    const allocated = rows.reduce((s, x) => s + x.newBudget, 0);
    return { rows, B, reserve: B - allocated };
  }

  function biasCount() {
    return decide().rows.filter((x) => x.ov && x.ov.bias).length + state.log.filter((l) => l.kind === 'flag').length;
  }

  // ------------------------------------------------------------- header and tabs
  function renderHeader() {
    $$('.company-input').forEach((el) => { if (el !== document.activeElement) el.value = state.company; });
    const { q, y } = parsePeriod(state.period);
    $$('.period-q').forEach((el) => { el.value = q; });
    $$('.period-y').forEach((el) => { el.value = String(y); });
    const st = $('#status');
    const phone = window.matchMedia('(max-width: 700px)').matches;
    if (!state.locked) { st.className = 'status'; st.textContent = phone ? 'Not locked' : 'Rules not locked'; return; }
    const n = biasCount();
    st.className = 'status ' + (n ? 'bad' : 'ok');
    st.textContent = n ? plural(n, 'bias flag') : (phone ? 'Locked' : 'Rules locked, no bias flags');
  }

  function goto(step) {
    state.step = step;
    save();
    $$('.tab').forEach((b) => {
      const s = Number(b.dataset.step);
      b.classList.toggle('active', s === step);
      b.classList.toggle('done', s !== step && ((s === 1 && !!state.locked) || (s === 3 && state.resultsSeen)));
    });
    $$('.panel').forEach((p) => { p.hidden = Number(p.dataset.panel) !== step; });
    if (step === 2) renderChannels();
    if (step === 3) renderDecision();
    if (step === 4) renderRecord();
    if (step === 5) renderAdvice();
    window.scrollTo({ top: 0 });
  }

  // ------------------------------------------------------------- 1 rules
  function renderRules() {
    const r = state.rules;
    const locked = !!state.locked;
    $$('.rule').forEach((inp) => { inp.value = r[inp.dataset.rule]; inp.disabled = locked; });
    $('#budgetFromSpend').disabled = locked;
    $('#weights').innerHTML = CRITERIA.map((c) => `
      <div class="row">
        <label for="w-${c.key}"><span data-info="w-${c.key}">${c.name}</span></label>
        <div class="ctrl"><input id="w-${c.key}" type="number" min="0" max="100" step="5" data-weight="${c.key}" value="${r.weights[c.key]}" ${locked ? 'disabled' : ''}><span class="pct" id="wp-${c.key}"></span></div>
      </div>`).join('');
    renderWeightPct();
    renderScale();
    renderLockBar();
    decorateInfo($('#weights'));
  }

  function renderWeightPct() {
    const w = state.rules.weights;
    const total = Object.values(w).reduce((a, b) => a + (Number(b) || 0), 0);
    for (const c of CRITERIA) {
      const el = $(`#wp-${c.key}`);
      if (el) el.textContent = total ? Math.round((Number(w[c.key]) || 0) / total * 100) + '%' : '0%';
    }
  }

  function renderScale() {
    const sl = clamp(Number(state.rules.stopLine)), pm = clamp(Number(state.rules.passMark));
    const el = $('#scale');
    if (sl >= pm) { el.innerHTML = '<div class="err">The stop line must be below the pass mark.</div>'; return; }
    el.innerHTML = `<div class="z-stop" style="width:${sl}%">${sl >= 14 ? 'Stop' : ''}</div><div class="z-test" style="width:${pm - sl}%">${pm - sl >= 12 ? 'Test' : ''}</div><div class="z-keep" style="width:${100 - pm}%">${100 - pm >= 12 ? 'Keep' : ''}</div>`;
  }

  function problems() {
    const r = state.rules, p = [];
    if (!(r.budget > 0)) p.push('Enter a budget.');
    if (!(r.targetRoas > 0) || !(r.targetCpa > 0)) p.push('Enter both targets.');
    if (!Object.values(r.weights).some((w) => Number(w) > 0)) p.push('Give at least one criterion a weight.');
    if (Number(r.stopLine) >= Number(r.passMark)) p.push('Set the stop line below the pass mark.');
    return p;
  }

  function renderLockBar() {
    const bar = $('#lockBar');
    if (state.locked) {
      bar.innerHTML = `<div><strong>Rules locked at ${timeStr(state.locked.at)}</strong><p>The decision is ready.</p></div>
        <div class="actions"><button class="txt" id="unlockBtn">Unlock rules</button><button class="btn" data-goto="2">Next: evidence</button></div>`;
      return;
    }
    const p = problems();
    bar.innerHTML = `<div><strong>Lock the rules</strong><p>${p.length ? p.join(' ') : 'Once locked, changes are recorded.'}</p></div>
      <div class="actions"><button class="btn" id="lockBtn" ${p.length ? 'disabled' : ''}>Lock rules</button></div>`;
  }

  function diffRules(a, b) {
    if (!a) return [];
    const names = { budget: 'budget', targetRoas: 'ROAS target', targetCpa: 'cost per customer target', margin: 'margin', passMark: 'pass mark', stopLine: 'stop line', maxRetests: 'retests allowed', testPerChannel: 'budget per test', testTotal: 'budget for all tests' };
    const out = [];
    for (const k of Object.keys(names)) if (Number(a[k]) !== Number(b[k])) out.push(`${names[k]} ${a[k]} to ${b[k]}`);
    for (const c of CRITERIA) if (Number(a.weights[c.key]) !== Number(b.weights[c.key])) out.push(`weight of ${c.name} ${a.weights[c.key]} to ${b.weights[c.key]}`);
    return out;
  }

  function lockRules() {
    if (problems().length) return;
    const changes = diffRules(state.lastLockedRules, state.rules);
    if (changes.length && state.resultsSeen) {
      addLog('flag', `Rules changed after the results were seen: ${changes.join(', ')}.`);
      toast('Rules locked. The change is flagged in the record.');
    } else {
      addLog('lock', `Rules locked. Pass mark ${state.rules.passMark}, stop line ${state.rules.stopLine}.`);
      toast('Rules locked.');
    }
    state.locked = { at: nowIso() };
    state.lastLockedRules = structuredClone(state.rules);
    save();
    renderAll();
  }

  async function unlockRules() {
    const ok = await confirmBox('Unlock the rules?', state.resultsSeen
      ? 'You have seen the results. Any change you make now will be flagged in the record.'
      : 'You can edit the rules and lock them again.');
    if (!ok) return;
    state.locked = null;
    addLog('info', 'Rules unlocked.');
    save();
    renderAll();
  }

  // ------------------------------------------------------------- 2 evidence
  function renderChannels() {
    $('#channelRows').innerHTML = state.channels.map((c) => `
      <tr data-id="${c.id}">
        <td class="c-name" data-label="Channel"><span class="cell-label"><span data-info="channel">Channel</span></span><input type="text" data-f="name" value="${esc(c.name)}" placeholder="Channel name" aria-label="Channel name"></td>
        <td class="c-num" data-label="Spend €"><span class="cell-label"><span data-info="spend">Spend €</span></span><input type="number" inputmode="decimal" min="0" step="100" data-f="spend" value="${c.spend}" aria-label="Spend"></td>
        <td class="c-num" data-label="Revenue €"><span class="cell-label"><span data-info="revenue">Revenue €</span></span><input type="number" inputmode="decimal" min="0" step="100" data-f="revenue" value="${c.revenue}" aria-label="Revenue"></td>
        <td class="c-small" data-label="New customers"><span class="cell-label"><span data-info="customers">New customers</span></span><input type="number" inputmode="numeric" min="0" step="1" data-f="customers" value="${c.customers}" aria-label="New customers"></td>
        <td class="c-small" data-label="Customers, period before"><span class="cell-label"><span data-info="prev">Customers, period before</span></span><input type="number" inputmode="numeric" min="0" step="1" data-f="prev" value="${c.prev}" aria-label="Customers in the period before"></td>
        <td class="c-small" data-label="Strategic fit (1-5)"><span class="cell-label"><span data-info="fit">Strategic fit (1-5)</span></span><select data-f="fit" aria-label="Strategic fit">${[1, 2, 3, 4, 5].map((v) => `<option ${c.fit == v ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td class="c-sel" data-label="Evidence"><span class="cell-label"><span data-info="evidence">Evidence</span></span><select data-f="evidence" aria-label="Evidence">${Object.entries(EVIDENCE).map(([k, l]) => `<option value="${k}" ${c.evidence === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td class="c-small c-below" data-label="Missed pass mark (periods)"><span class="cell-label"><span data-info="below">Missed pass mark (periods)</span></span><input type="number" inputmode="numeric" min="0" max="12" step="1" data-f="below" value="${c.below}" aria-label="Periods that missed the pass mark"></td>
        <td class="r out" data-label="ROAS" data-calc="roas"><span class="cell-label"><span data-info="roas">ROAS</span></span><span class="cell-val"></span></td>
        <td class="r out" data-label="Cost per customer" data-calc="cpa"><span class="cell-label"><span data-info="cpa">Cost per customer</span></span><span class="cell-val"></span></td>
        <td class="r out" data-label="Profit after spend" data-calc="profit"><span class="cell-label"><span data-info="profit">Profit after spend</span></span><span class="cell-val"></span></td>
        <td class="c-del"><button class="remove" data-del="${c.id}">Remove</button></td>
      </tr>`).join('');
    updateCalcs();
    decorateInfo($('#channelRows'));
  }

  function updateCalcs() {
    const r = state.rules;
    let s = 0, rev = 0, cus = 0;
    for (const c of state.channels) {
      s += c.spend; rev += c.revenue; cus += c.customers;
      const tr = $(`tr[data-id="${c.id}"]`);
      if (!tr) continue;
      const m = metrics(c, r);
      $('[data-calc=roas] .cell-val', tr).textContent = m.roas === null ? NA : fmt(m.roas) + 'x';
      $('[data-calc=cpa] .cell-val', tr).textContent = eur(m.cpa);
      const p = $('[data-calc=profit] .cell-val', tr);
      p.textContent = c.spend || c.revenue ? eur(m.profit) : NA;
      p.classList.toggle('neg', m.profit < 0);
    }
    $('#totSpend').textContent = eur(s);
    $('#totRevenue').textContent = eur(rev);
    $('#totCustomers').textContent = cus.toLocaleString('en-US');
    $('#totRoas').textContent = s ? fmt(rev / s) + 'x' : NA;
    $('#totCpa').textContent = cus ? eur(s / cus) : NA;
    const tp = rev * r.margin / 100 - s;
    $('#totProfit').textContent = eur(tp);
    $('#totProfit').classList.toggle('neg', tp < 0);
  }

  // ------------------------------------------------------------- 3 decision
  function renderDecision() {
    const locked = !!state.locked;
    $('#decideLocked').hidden = locked;
    $('#decideContent').hidden = !locked;
    if (!locked) return;
    if (!state.resultsSeen) { state.resultsSeen = true; save(); }
    const r = state.rules;
    const { rows, B, reserve } = decide();
    const by = (v) => rows.filter((x) => x.verdict === v);
    const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
    const moved = sum(rows, (x) => Math.max(0, x.c.spend - x.newBudget));
    const keepB = sum(by('KEEP'), (x) => x.newBudget), testB = sum(by('TEST'), (x) => x.newBudget);

    $('#decideSummary').textContent = `Keep ${by('KEEP').length}, test ${by('TEST').length}, stop ${by('STOP').length}. ${eur(moved)} of the ${eur(B)} budget moves to a different channel.`;
    $('#split').innerHTML = B ? `<div class="s-keep" style="width:${keepB / B * 100}%"></div><div class="s-test" style="width:${testB / B * 100}%"></div>${reserve > 0 ? `<div class="s-free" style="width:${reserve / B * 100}%"></div>` : ''}` : '';
    $('#split').insertAdjacentHTML('afterend', '');
    let labels = $('#splitLabels');
    if (!labels) { $('#split').insertAdjacentHTML('afterend', '<div class="split-labels" id="splitLabels"></div>'); labels = $('#splitLabels'); }
    labels.innerHTML = `<span><i style="background:var(--keep)"></i>Keep ${eur(keepB)}</span><span><i style="background:var(--test)"></i>Test ${eur(testB)}</span>${reserve > 0 ? `<span><i style="background:var(--rule)"></i>Unallocated ${eur(reserve)}</span>` : ''}`;

    const color = { KEEP: 'var(--keep)', TEST: 'var(--test)', STOP: 'var(--stop)' };
    $('#verdicts').innerHTML = rows.map((x) => {
      const c = x.c;
      const score = x.mode === 'uncertainty' || x.s === null
        ? '<span class="noscore">Not scored</span>'
        : `<div class="scoreline"><b>${x.s}</b><details><summary>Breakdown</summary><ul>${CRITERIA.map((k) => `<li>${k.name}: ${x.parts[k.key] === null ? NA : Math.round(x.parts[k.key])}</li>`).join('')}</ul></details></div>
           <div class="bar"><div class="fill" style="width:${x.score}%;background:${color[x.auto]}"></div><div class="tick stop" style="left:${r.stopLine}%"></div><div class="tick" style="left:${r.passMark}%"></div></div>`;
      let extra = '';
      if (x.ov) {
        extra = x.ov.bias
          ? `<span class="flag">Stop overruled: "${esc(x.ov.label)}" ${x.ov.bias}.</span>`
          : `<span class="info">Stop overruled: "${esc(x.ov.label)}"${x.ov.evidence ? ` Evidence: ${esc(x.ov.evidence)}` : ''}${x.ov.kind === 'contract' ? ` Committed ${eur(x.ov.committed)}.` : ''}</span>`;
      } else if (x.note) extra = `<span class="info">${x.note}</span>`;
      const d = x.newBudget - c.spend;
      const action = x.ov ? `<button class="txt" data-undo="${c.id}">Undo</button>`
        : x.auto === 'STOP' ? `<button class="txt" data-override="${c.id}">Overrule</button>` : '';
      return `<tr>
        <td class="ch"><b>${esc(c.name) || 'Unnamed channel'}</b><small>${MODE[x.mode]}</small></td>
        <td class="sc">${score}</td>
        <td class="vd"><span class="verdict ${x.verdict}">${x.verdict}${x.ov ? '<span class="over">overruled</span>' : ''}</span></td>
        <td class="reason">${x.why}${extra}</td>
        <td class="r lp" data-label="Last period"><span class="cell-label"><span data-info="last">Last period</span></span>${eur(c.spend)}</td>
        <td class="r next nx" data-label="Next period"><span class="cell-label"><span data-info="next">Next period</span></span><b>${eur(x.newBudget)}</b><span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d === 0 ? 'no change' : (d > 0 ? '+' : '-') + eur(Math.abs(d))}</span></td>
        <td class="act">${action}</td>
      </tr>`;
    }).join('');
    decorateInfo($('#verdicts'));
    $('#vtLast').textContent = eur(sum(rows, (x) => x.c.spend));
    $('#vtNext').textContent = eur(B - reserve);
  }

  // ------------------------------------------------------------- overrule dialog
  let ovChannel = null, ovReason = null;

  function openOverride(id) {
    const c = state.channels.find((x) => x.id === id);
    if (!c) return;
    ovChannel = c; ovReason = null;
    $('#ovTitle').textContent = `Keep ${c.name || 'this channel'} anyway?`;
    $('#ovReasons').innerHTML = REASONS.map((o) => `<label class="reason-opt"><input type="radio" name="ovr" value="${o.key}"><span>${o.label}</span></label>`).join('');
    $('#ovFeedback').hidden = true;
    $('#ovEvidenceWrap').hidden = true;
    $('#ovCommittedWrap').hidden = true;
    $('#ovCommitted').value = c.spend;
    $('#ovEvidence').value = '';
    const btn = $('#ovConfirm');
    btn.disabled = true; btn.textContent = 'Overrule'; btn.className = 'btn';
    $('#overrideModal').hidden = false;
  }

  function pickReason(key) {
    ovReason = REASONS.find((o) => o.key === key);
    const fb = $('#ovFeedback');
    fb.hidden = false;
    fb.className = 'feedback' + (ovReason.bias ? ' bias' : '');
    fb.innerHTML = `<strong>${ovReason.bias || 'Not a bias'}</strong>${ovReason.text}`;
    $('#ovEvidenceWrap').hidden = ovReason.kind !== 'test';
    $('#ovCommittedWrap').hidden = ovReason.kind !== 'contract';
    const btn = $('#ovConfirm');
    btn.textContent = ovReason.bias ? 'Keep it and record the bias' : ovReason.kind === 'test' ? 'Make it a final test' : 'Keep the committed amount';
    btn.className = 'btn' + (ovReason.bias ? ' danger' : '');
    validateOverride();
  }

  function validateOverride() {
    $('#ovConfirm').disabled = !ovReason || (ovReason.kind === 'test' && $('#ovEvidence').value.trim().length < 10);
  }

  function confirmOverride() {
    if (!ovChannel || !ovReason) return;
    const ov = { key: ovReason.key, label: ovReason.label, kind: ovReason.kind, bias: ovReason.bias, at: nowIso() };
    if (ov.kind === 'test') ov.evidence = $('#ovEvidence').value.trim();
    if (ov.kind === 'contract') ov.committed = Math.max(0, Number($('#ovCommitted').value) || 0);
    ovChannel.override = ov;
    addLog(ov.bias ? 'override-bias' : 'override', `Stop overruled for ${ovChannel.name}: "${ov.label}"${ov.bias ? ` (${ov.bias})` : ''}`);
    closeOverride();
    save();
    renderAll();
  }

  function closeOverride() { $('#overrideModal').hidden = true; ovChannel = null; ovReason = null; }

  // ------------------------------------------------------------- 4 record
  function renderRecord() {
    if (state.locked && !state.resultsSeen) { state.resultsSeen = true; save(); }
    const r = state.rules;
    const { rows, B, reserve } = decide();
    const wt = Object.values(r.weights).reduce((a, b) => a + Number(b), 0) || 1;
    const n = biasCount();
    const flagged = state.log.filter((l) => l.kind === 'flag');
    const overrides = rows.filter((x) => x.ov);
    const tests = rows.filter((x) => x.verdict === 'TEST');
    $('#record').innerHTML = `
      <h1>Channel budget decision: ${esc(state.company || 'Unnamed company')}</h1>
      <p class="lede">${esc(state.period || 'Period not set')}. Budget ${eur(B)}, unchanged. ${state.locked ? `Rules locked at ${timeStr(state.locked.at)}, before the results were shown.` : '<span class="flagged">Draft: the rules are not locked.</span>'} ${n ? `<span class="flagged">${plural(n, 'bias flag')}.</span>` : 'No bias flags.'}</p>

      <h2>Rules</h2>
      <table><tbody>
        <tr><th>Targets</th><td>ROAS ${r.targetRoas}x, cost per new customer ${eur(r.targetCpa)}, gross margin ${r.margin}%</td></tr>
        <tr><th>Criteria</th><td>${CRITERIA.map((c) => `${c.name} ${Math.round(r.weights[c.key] / wt * 100)}%`).join(', ')}</td></tr>
        <tr><th>Pass mark</th><td>Keep at ${r.passMark} or above, stop below ${r.stopLine}, test in between</td></tr>
        <tr><th>Retests</th><td>${r.maxRetests} allowed, then stop</td></tr>
        <tr><th>Tests</th><td>Up to ${r.testPerChannel}% of the budget each, ${r.testTotal}% in total. Channels without data are tested, not scored.</td></tr>
      </tbody></table>

      <h2>Decisions</h2>
      <table>
        <thead><tr><th>Channel</th><th>Evidence</th><th class="r">ROAS</th><th class="r">Score</th><th>Verdict</th><th class="r">Last period</th><th class="r">Next period</th></tr></thead>
        <tbody>${rows.map((x) => `<tr>
          <td>${esc(x.c.name)}</td><td>${MODE[x.mode]}</td>
          <td class="r">${x.m.roas === null ? NA : fmt(x.m.roas) + 'x'}</td>
          <td class="r">${x.mode === 'uncertainty' || x.s === null ? NA : x.s}</td>
          <td>${x.verdict}${x.ov ? ' <span class="flagged">(overruled)</span>' : ''}</td>
          <td class="r">${eur(x.c.spend)}</td><td class="r">${eur(x.newBudget)}</td></tr>`).join('')}
          <tr><th>Total</th><td></td><td></td><td></td><td></td><td class="r"><b>${eur(rows.reduce((s, x) => s + x.c.spend, 0))}</b></td><td class="r"><b>${eur(B - reserve)}</b></td></tr>
        </tbody>
      </table>

      <h2>Reasons</h2>
      <ul>${rows.map((x) => `<li><b>${esc(x.c.name) || 'Unnamed channel'}, ${x.verdict.toLowerCase()}.</b> ${x.why}</li>`).join('')}</ul>

      <h2>Overrides and bias check</h2>
      ${overrides.length || flagged.length ? `<ul>
        ${overrides.map((x) => `<li class="${x.ov.bias ? 'flagged' : ''}">${esc(x.c.name)}: stop overruled. Reason: "${esc(x.ov.label)}" ${x.ov.bias ? x.ov.bias + '.' : 'Not a bias.'}${x.ov.evidence ? ` Evidence: ${esc(x.ov.evidence)}` : ''}</li>`).join('')}
        ${flagged.map((l) => `<li class="flagged">${timeStr(l.t)}: ${esc(l.text)}</li>`).join('')}
      </ul>` : '<p class="muted">No stop was overruled, and the rules were not changed after the results were seen.</p>'}

      <h2>Test plan</h2>
      ${tests.length ? `<ul>${tests.map((x) => `<li><b>${esc(x.c.name)}</b>, ${eur(x.newBudget)}. Must score ${r.passMark} or more by the end of ${esc(state.period || 'next period')}, or it stops. Track its sales separately from day one.</li>`).join('')}</ul>` : '<p class="muted">No channels are being tested.</p>'}

      <h2>Log</h2>
      <ul>${state.log.slice(-12).map((l) => `<li class="${l.kind === 'flag' || l.kind === 'override-bias' ? 'flagged' : ''}">${timeStr(l.t)}. ${esc(l.text)}</li>`).join('')}</ul>

      <div class="sign"><div>Marketing manager</div><div>Approved by</div></div>`;
  }

  function downloadCsv() {
    const { rows } = decide();
    const head = ['Channel', 'Evidence', 'Spend', 'Revenue', 'New customers', 'ROAS', 'Cost per customer', 'Score', 'Verdict', 'Overruled', 'Next period'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [head.map(q).join(',')].concat(rows.map((x) => [
      x.c.name, MODE[x.mode], x.c.spend, x.c.revenue, x.c.customers,
      x.m.roas === null ? '' : x.m.roas.toFixed(2), x.m.cpa === null ? '' : x.m.cpa.toFixed(2),
      x.mode === 'uncertainty' || x.s === null ? '' : x.s, x.verdict,
      x.ov ? `${x.ov.label}${x.ov.bias ? ' (' + x.ov.bias + ')' : ''}` : '', x.newBudget,
    ].map(q).join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    a.download = `channel-decision-${(state.company || 'export').replace(/[^\w-]+/g, '-').toLowerCase()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ------------------------------------------------------------- 5 advice
  // Every item is built from this decision's own numbers. Nothing generic: if a
  // situation does not apply, no advice is shown for it.
  function renderAdvice() {
    const locked = !!state.locked;
    $('#adviceLocked').hidden = locked;
    $('#adviceContent').hidden = !locked;
    if (!locked) return;
    if (!state.resultsSeen) { state.resultsSeen = true; save(); }

    const r = state.rules;
    const { rows, B } = decide();
    const nm = (x) => esc(x.c.name) || 'Unnamed channel';
    const join = (xs) => xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
    const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
    const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
    const period = esc(state.period) || 'the next period';
    const item = (tag, cls, title, why) => `<li>${tag ? `<span class="tag ${cls}">${tag}</span>` : ''}<b>${title}</b>${why ? `<span class="why">${why}</span>` : ''}</li>`;

    // ---- figures
    const kept = rows.filter((x) => x.verdict === 'KEEP' && x.m.roas !== null && x.mode !== 'uncertainty');
    const expRev = sum(kept, (x) => x.newBudget * x.m.roas);
    const lastRev = sum(rows, (x) => x.c.revenue);
    const tests = rows.filter((x) => x.verdict === 'TEST');
    const atRisk = sum(tests, (x) => x.newBudget);
    const active = rows.filter((x) => x.verdict !== 'STOP');
    const unmeasured = active.filter((x) => x.mode !== 'risk');
    $('#adviceFigures').innerHTML = `
      <div class="figure"><div class="v">${eur(expRev)}</div><div class="l"><span data-info="expRev">Expected revenue from kept channels</span></div><div class="s">If last period's ROAS holds, which is optimistic for channels that get much more money. Last period, all channels: ${eur(lastRev)}.</div></div>
      <div class="figure"><div class="v">${eur(atRisk)}</div><div class="l"><span data-info="atRisk">At risk in tests</span></div><div class="s">The most the tests can lose. The upside is unknown.</div></div>
      <div class="figure"><div class="v">${unmeasured.length} of ${active.length}</div><div class="l"><span data-info="unmeasured">Funded channels without measured data</span></div><div class="s">These decisions rest on estimates or on nothing.</div></div>`;

    // ---- do now, in order of importance
    const now = [];
    for (const x of rows.filter((y) => y.ov && y.ov.bias)) {
      now.push(item('Bias', 'bias', `Reconsider keeping ${nm(x)}.`,
        `It was kept because "${esc(x.ov.label)}" That is ${x.ov.bias.toLowerCase()}. It scored ${x.s} against a pass mark of ${r.passMark}. Stopping it frees ${eur(x.newBudget)}.`));
    }
    for (const l of state.log.filter((y) => y.kind === 'flag')) {
      now.push(item('Bias', 'bias', 'Restore the original rules, or write down why they changed.', esc(l.text)));
    }
    const stops = rows.filter((x) => x.verdict === 'STOP');
    if (stops.length) {
      const outOfRetests = stops.filter((x) => x.s !== null && x.s >= r.stopLine);
      now.push(item('Stop', 'stop', `Stop ${join(stops.map(nm))} before ${period} starts.`,
        `Cancel bookings and tell the partners now. This frees ${eur(sum(stops, (x) => x.c.spend))}.${outOfRetests.length ? ` ${join(outOfRetests.map(nm))} used up ${outOfRetests.length === 1 ? 'its' : 'their'} retests, so do not offer another trial.` : ''}`));
    }
    for (const x of rows.filter((y) => y.ov && y.ov.kind === 'contract')) {
      now.push(item('Stop', 'stop', `Give notice on ${nm(x)}.`,
        `Only ${eur(x.ov.committed)} is committed. Make sure the contract does not renew automatically.`));
    }
    for (const x of tests) {
      if (x.ov && x.ov.kind === 'test') {
        now.push(item('Test', 'test', `Prove the new evidence for ${nm(x)}.`,
          `It gets ${eur(x.newBudget)} as a final test. The evidence given: "${esc(x.ov.evidence)}" If it scores below ${r.passMark}, it stops.`));
      } else if (x.mode === 'uncertainty') {
        now.push(item('Test', 'test', `Set up tracking for ${nm(x)} before spending anything.`,
          `Give it its own discount code or tagged links so every sale is counted. Its budget is ${eur(x.newBudget)}. If all of it is lost, the plan still works.`));
      } else {
        const last = x.c.below + 1 >= r.maxRetests;
        now.push(item('Test', 'test', `Change one thing in ${nm(x)} for the retest.`,
          `It scored ${x.s}, between ${r.stopLine} and ${r.passMark}. Change only the audience, the offer or the creative, so you know what made the difference. Budget ${eur(x.newBudget)}.${last ? ' This is its last retest.' : ''}`));
      }
    }
    const raised = rows.filter((y) => y.verdict === 'KEEP' && !y.ov && y.c.spend > 0 && pct(y.newBudget - y.c.spend, y.c.spend) >= 30);
    if (raised.length) {
      now.push(item('Keep', 'keep', `Raise ${join(raised.map((x) => `${nm(x)} (+${pct(x.newBudget - x.c.spend, x.c.spend)}%)`))} in steps.`,
        `Returns usually fall as spend grows. Add the money month by month, and stop adding to a channel once a new customer costs more than ${eur(r.targetCpa)}.`));
    }

    // ---- watch during the period
    const watch = [];
    const top = [...rows].sort((a, b) => b.newBudget - a.newBudget)[0];
    if (top && B && top.newBudget / B >= 0.4) {
      watch.push(item('', '', `${nm(top)} now takes ${pct(top.newBudget, B)}% of the budget.`,
        'If it slows down, most of the plan slows with it. Check its cost per customer every month.'));
    }
    if (tests.length) {
      const best = kept.sort((a, b) => b.s - a.s)[0];
      watch.push(item('', '', `Check the ${tests.length === 1 ? 'test' : 'tests'} halfway through ${period}.`,
        `A test that has used half its budget without new customers can stop early${best ? `, and the rest goes to ${nm(best)}` : ''}.`));
    }
    const estKeeps = rows.filter((x) => x.verdict === 'KEEP' && x.mode === 'estimate');
    if (estKeeps.length) {
      watch.push(item('', '', `Measure ${join(estKeeps.map(nm))} properly.`,
        'They are funded on estimated figures. Give each one its own code or ask new customers where they heard of you.'));
    }
    if (expRev && lastRev && expRev < lastRev * 0.9) {
      watch.push(item('', '', 'Expected revenue is lower than last period.',
        `Kept channels are expected to bring ${eur(expRev)}, against ${eur(lastRev)} last period. The difference has to come from the tests, or the budget should be reviewed.`));
    }

    // ---- before the next review
    const next = [];
    next.push(item('', '', `Update "missed pass mark" for every channel that ends below ${r.passMark}.`,
      'That counter is what stops a weak channel from getting one more chance every period.'));
    const noData = rows.filter((x) => x.mode === 'uncertainty' && x.verdict === 'TEST');
    if (noData.length) {
      next.push(item('', '', `Switch ${join(noData.map(nm))} from no data to measured.`,
        'After the test there are real numbers, so next time it gets a proper score.'));
    }
    next.push(item('', '', 'Lock the rules for the next period before looking at its results.',
      state.log.some((l) => l.kind === 'flag')
        ? 'This time the rules were changed after the results were seen. Next time, agree on them first.'
        : 'Reuse these rules unless the strategy has changed.'));
    next.push(item('', '', 'Keep the printed record with the budget.',
      'At the next review, compare what happened with what this decision expected.'));

    const fill = (id, list) => { $(id).innerHTML = list.length ? list.join('') : '<li class="advice-empty">Nothing to do here.</li>'; };
    decorateInfo($('#adviceFigures'));
    fill('#adviceNow', now);
    fill('#adviceWatch', watch);
    fill('#adviceNext', next);

    const biasN = rows.filter((x) => x.ov && x.ov.bias).length + state.log.filter((l) => l.kind === 'flag').length;
    $('#adviceLede').textContent = `${plural(now.length, 'action')} before ${state.period || 'the next period'} starts${biasN ? `, starting with ${plural(biasN, 'decision')} that may be biased` : ''}.`;
  }

  // ------------------------------------------------------------- PDF export of the current page
  const PAGE_NAMES = { 0: 'Overview', 1: 'Rules', 2: 'Evidence', 3: 'Decision', 4: 'Record', 5: 'Advice' };
  const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let pdfLib = null;

  function loadPdfLib() {
    if (window.html2pdf) return Promise.resolve();
    if (!pdfLib) {
      pdfLib = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'vendor/html2pdf.bundle.min.js';
        s.onload = resolve;
        s.onerror = () => { pdfLib = null; reject(new Error('PDF library did not load')); };
        document.head.appendChild(s);
      });
    }
    return pdfLib;
  }

  async function downloadPdf() {
    const step = state.step ?? 1;
    const name = PAGE_NAMES[step];
    const btns = [$('#pdfBtn'), $('#pdfBtnPhone')];
    const labels = btns.map((b) => b.textContent);
    btns.forEach((b) => { b.disabled = true; b.textContent = 'Preparing'; });
    try {
      await loadPdfLib();
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const panel = $(`.panel[data-panel="${step}"]`);
      const clone = panel.cloneNode(true);
      clone.removeAttribute('hidden');

      // Form fields become plain text, so the PDF shows values and not input boxes.
      const orig = $$('input, select, textarea', panel);
      $$('input, select, textarea', clone).forEach((el, i) => {
        const o = orig[i];
        const span = document.createElement('span');
        span.className = 'pdf-val';
        span.textContent = o.tagName === 'SELECT' ? (o.options[o.selectedIndex]?.text ?? '') : o.value;
        el.replaceWith(span);
      });
      clone.querySelectorAll('button, .record-bar, .lock-bar .actions, .scoreline details').forEach((el) => el.remove());
      clone.querySelectorAll('details').forEach((d) => { d.open = true; });
      clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      // The PDF renderer cannot draw the inline SVG logo, so use the PNG copy.
      clone.querySelectorAll('svg.title-logo').forEach((s) => { const img = document.createElement('img'); img.src = 'logo.png'; img.className = 'title-logo'; img.alt = ''; s.replaceWith(img); });

      const landscape = step === 2 || step === 3;
      const doc = document.createElement('div');
      doc.className = 'pdf-doc';
      // Usable A4 width at 96 dpi after 12 mm side margins: 273 mm landscape, 186 mm portrait.
      doc.style.width = landscape ? '1030px' : '700px';
      doc.innerHTML = `<div class="pdf-head"><div class="t"><img class="logo" src="logo.png" alt="">Market Wise: ${name}</div>
        <div class="m">${esc(state.company || 'Unnamed company')}${state.period ? ', ' + esc(state.period) : ''}<br>Exported ${timeStr(nowIso())}</div></div>`;
      doc.appendChild(clone);

      const file = `${slug(state.company || 'decision')}-${slug(name)}${state.period ? '-' + slug(state.period) : ''}.pdf`;
      await window.html2pdf().set({
        margin: [12, 12, 14, 12],
        filename: file,
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: { scale: 2, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: landscape ? 'landscape' : 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', 'li', '.row', '.figure', '.lock-bar', '.theory dl', '.pdf-head'] },
      }).from(doc).toPdf().get('pdf').then((pdf) => {
        const n = pdf.internal.getNumberOfPages();
        const w = pdf.internal.pageSize.getWidth(), h = pdf.internal.pageSize.getHeight();
        for (let i = 1; i <= n; i++) {
          pdf.setPage(i);
          pdf.setFontSize(8);
          pdf.setTextColor(138, 146, 155);
          pdf.text(`${name}, page ${i} of ${n}`, w - 12, h - 7, { align: 'right' });
        }
      }).save();
      toast(`Downloaded ${file}`);
    } catch (err) {
      console.error(err);
      toast('Could not create the PDF. Use your browser\'s Print instead.');
    } finally {
      btns.forEach((b, i) => { b.disabled = false; b.textContent = labels[i]; });
    }
  }

  // ------------------------------------------------------------- info buttons
  const INFO = {
    company: ['Company', 'The business this decision is for. It appears on the record and in the PDF file names.'],
    period: ['Period', 'The budget period you are deciding for. Pick the quarter and the year.'],
    status: ['Status', 'Shows whether the rules are locked, and how many decisions were flagged as possibly biased.'],
    budget: ['Total budget', 'All the marketing money for next period. It does not grow, so new tests are paid for by stopping weak channels.'],
    targetRoas: ['ROAS target', 'ROAS is revenue divided by spend. A target of 3 means every €1 spent should bring €3 of revenue.'],
    targetCpa: ['Cost per new customer', 'The most you are willing to pay to win one new customer: spend divided by new customers.'],
    margin: ['Gross margin', 'The share of revenue left after the cost of the goods sold. It turns revenue into profit after marketing spend.'],
    'w-roas': ['Revenue per €1 (ROAS)', 'Scores how much revenue each euro brings, compared with your target. Meeting the target exactly gives 80.'],
    'w-cpa': ['Cost per new customer', 'Scores how cheaply the channel wins new customers, compared with your target. Meeting the target exactly gives 80.'],
    'w-trend': ['Customer trend', 'Scores whether the channel brought more or fewer new customers than the period before. No change gives 50.'],
    'w-fit': ['Strategic fit', 'Your own judgement from 1 to 5: does the channel reach the right customers and suit the brand?'],
    passMark: ['Pass mark', 'A channel that scores at least this is kept. It is set before anyone sees the results, so it cannot be moved to suit a favourite.'],
    stopLine: ['Stop line', 'A channel that scores below this is stopped. Between the stop line and the pass mark it is tested again.'],
    maxRetests: ['Retests allowed', 'How many times a weak channel may be tested again. After that it is stopped, which prevents escalation of commitment.'],
    testPerChannel: ['Budget per test', 'The most one test may cost, as a share of the total budget. This is the loss you can afford if the test fails.'],
    testTotal: ['Budget for all tests', 'The most all tests together may cost, as a share of the total budget.'],
    channel: ['Channel', 'A place where you spend marketing money, such as Google ads, influencers or a trade fair.'],
    spend: ['Spend', 'What you paid for this channel last period.'],
    revenue: ['Revenue', 'Sales last period that you can trace back to this channel.'],
    customers: ['New customers', 'New customers this channel brought in last period.'],
    prev: ['Customers, period before', 'New customers from this channel in the period before last. Used to see whether the channel is growing or shrinking.'],
    fit: ['Strategic fit', 'Your judgement from 1 to 5: does the channel reach the right customers and suit the brand?'],
    evidence: ['Evidence', 'Measured: tracked sales, a decision under risk. Estimated: surveys or attribution models. None: no data, so the channel is tested instead of scored, a decision under uncertainty.'],
    below: ['Missed pass mark', 'How many periods in a row this channel has already scored below the pass mark. It drives the retest limit.'],
    roas: ['ROAS', 'Revenue divided by spend. Worked out for you.'],
    cpa: ['Cost per customer', 'Spend divided by new customers. Worked out for you.'],
    profit: ['Profit after spend', 'Revenue times gross margin, minus spend. Red means the channel lost money.'],
    vchannel: ['Channel', 'The channel, and how good its data is: measured, estimated or no data.'],
    score: ['Score', 'A score from 0 to 100 from the weighted criteria. On the bar, the dark tick is the pass mark and the light tick is the stop line.'],
    verdict: ['Verdict', 'Keep, Test or Stop, decided by the locked rules. A stop can be overruled, but the reason is recorded.'],
    reason: ['Reason', 'Why the rules gave this verdict, in one line.'],
    last: ['Last period', 'What the channel was given last period.'],
    next: ['Next period', 'What the channel gets next period. All channels together always add up to the same total budget.'],
    expRev: ['Expected revenue', 'Next period\'s budget for kept channels times their ROAS last period. Optimistic, because returns usually fall as spend grows.'],
    atRisk: ['At risk in tests', 'The total test budget. If every test fails, this is the most you lose.'],
    unmeasured: ['Without measured data', 'Funded channels whose numbers are estimates or missing. These decisions are the least certain.'],
  };

  function decorateInfo(root = document) {
    root.querySelectorAll('[data-info]:not([data-info-done])').forEach((el) => {
      const key = el.dataset.info;
      if (!INFO[key]) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'info';
      b.dataset.infoKey = key;
      b.setAttribute('aria-label', `What is ${INFO[key][0]}?`);
      b.setAttribute('aria-expanded', 'false');
      b.textContent = 'i';
      el.appendChild(b);
      el.dataset.infoDone = '1';
    });
  }

  let infoOpenFor = null;
  function openInfo(btn) {
    const pop = $('#infoPop');
    if (infoOpenFor === btn) return closeInfo();
    closeInfo();
    const [title, text] = INFO[btn.dataset.infoKey];
    $('#infoTitle').textContent = title;
    $('#infoText').textContent = text;
    pop.hidden = false;
    infoOpenFor = btn;
    btn.setAttribute('aria-expanded', 'true');
    // Show the bar above the item; only drop below it when there is no room above.
    const phone = window.matchMedia('(max-width: 700px)').matches;
    const r = btn.getBoundingClientRect();
    const w = phone ? innerWidth - 24 : pop.offsetWidth;
    pop.style.width = phone ? w + 'px' : '';
    const h = pop.offsetHeight;
    const left = phone ? 12 : Math.max(12, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12));
    const topBar = document.querySelector('.top');
    const minTop = (topBar && getComputedStyle(topBar).position === 'sticky' ? topBar.getBoundingClientRect().bottom : 0) + 8;
    let top = r.top - h - 10;
    const below = top < minTop;
    if (below) top = r.bottom + 10;
    pop.classList.toggle('below', below);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    pop.style.setProperty('--ax', Math.max(14, Math.min(r.left + r.width / 2 - left, w - 14)) + 'px');
  }
  function closeInfo() {
    $('#infoPop').hidden = true;
    if (infoOpenFor) infoOpenFor.setAttribute('aria-expanded', 'false');
    infoOpenFor = null;
  }
  function setupInfo() {
    decorateInfo(document);
    document.addEventListener('click', (e) => {
      const b = e.target.closest('.info');
      if (b) { e.preventDefault(); e.stopPropagation(); openInfo(b); return; }
      if (!e.target.closest('#infoPop')) closeInfo();
    }, true);
    $('#infoClose').onclick = closeInfo;
    addEventListener('keydown', (e) => { if (e.key === 'Escape') closeInfo(); });
    addEventListener('scroll', closeInfo, { passive: true });
    addEventListener('resize', closeInfo);
  }

  // ------------------------------------------------------------- period: quarter and year
  function nextQuarter() {
    const d = new Date();
    let q = Math.floor(d.getMonth() / 3) + 2, y = d.getFullYear();
    if (q > 4) { q = 1; y += 1; }
    return { q: 'Q' + q, y };
  }
  function parsePeriod(p) {
    const m = /(Q[1-4])\s*(\d{4})/.exec(p || '');
    return m ? { q: m[1], y: Number(m[2]) } : nextQuarter();
  }
  function fillPeriodOptions() {
    const now = new Date().getFullYear();
    const { y } = parsePeriod(state.period);
    const years = [];
    for (let i = Math.min(now - 1, y); i <= Math.max(now + 3, y); i++) years.push(i);
    $$('.period-q').forEach((el) => { el.innerHTML = ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => `<option>${q}</option>`).join(''); });
    $$('.period-y').forEach((el) => { el.innerHTML = years.map((v) => `<option>${v}</option>`).join(''); });
    if (!/(Q[1-4])\s*(\d{4})/.test(state.period || '')) { const n = nextQuarter(); state.period = `${n.q} ${n.y}`; save(); }
    renderHeader();
  }

  // ------------------------------------------------------------- toast and confirm
  let toastTimer;
  function toast(text, actionLabel, action) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(text)}</span>`;
    if (actionLabel) {
      const b = document.createElement('button');
      b.textContent = actionLabel;
      b.onclick = () => { t.hidden = true; action(); };
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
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

  function renderAll(step) {
    renderHeader();
    renderRules();
    goto(step ?? (state.step || 1));
  }

  // ------------------------------------------------------------- events
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (g) return goto(Number(g.dataset.goto));
    const tab = e.target.closest('.tab');
    if (tab) return goto(Number(tab.dataset.step));
    if (e.target.id === 'lockBtn') return lockRules();
    if (e.target.id === 'unlockBtn') return unlockRules();
    const ov = e.target.closest('[data-override]');
    if (ov) return openOverride(ov.dataset.override);
    const undo = e.target.closest('[data-undo]');
    if (undo) {
      const c = state.channels.find((x) => x.id === undo.dataset.undo);
      if (c) { addLog('info', `Override removed for ${c.name}. The stop stands.`); c.override = null; save(); renderAll(); }
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const i = state.channels.findIndex((x) => x.id === del.dataset.del);
      if (i < 0) return;
      const [removed] = state.channels.splice(i, 1);
      save(); renderChannels(); renderHeader();
      toast(`Removed ${removed.name || 'channel'}.`, 'Undo', () => { state.channels.splice(i, 0, removed); save(); renderChannels(); });
    }
  });

  $$('.company-input').forEach((el) => el.addEventListener('input', (e) => {
    state.company = e.target.value;
    $$('.company-input').forEach((x) => { if (x !== e.target) x.value = state.company; });
    save();
  }));
  $$('.period-q, .period-y').forEach((el) => el.addEventListener('change', (e) => {
    const box = e.target.parentElement;
    state.period = `${$('.period-q', box).value} ${$('.period-y', box).value}`;
    save(); renderHeader();
  }));
  fillPeriodOptions();
  setupInfo();

  $('main').addEventListener('input', (e) => {
    const t = e.target;
    if (t.classList.contains('rule')) {
      state.rules[t.dataset.rule] = Number(t.value);
      save(); renderScale(); renderLockBar(); updateCalcs();
      return;
    }
    if (t.dataset.weight) {
      state.rules.weights[t.dataset.weight] = Math.max(0, Number(t.value) || 0);
      save(); renderWeightPct(); renderLockBar();
      return;
    }
    const tr = t.closest('tr[data-id]');
    if (tr && t.dataset.f) {
      const c = state.channels.find((x) => x.id === tr.dataset.id);
      if (!c) return;
      const f = t.dataset.f;
      c[f] = (f === 'name' || f === 'evidence') ? t.value : Math.max(0, Number(t.value) || 0);
      save(); updateCalcs();
    }
  });
  $('main').addEventListener('change', (e) => { if (e.target.closest('tr[data-id]')) updateCalcs(); });

  $('#addChannel').onclick = () => {
    state.channels.push({ id: uid(), name: '', spend: 0, revenue: 0, customers: 0, prev: 0, fit: 3, evidence: 'measured', below: 0, override: null });
    save(); renderChannels();
    const inputs = $$('#channelRows input[data-f=name]');
    inputs[inputs.length - 1]?.focus();
  };
  $('#budgetFromSpend').onclick = () => { state.rules.budget = state.channels.reduce((s, c) => s + c.spend, 0); save(); renderRules(); };
  $('#demoBtn').onclick = async () => {
    if (await confirmBox('Load the demo?', 'This replaces the current decision with a demo coffee roaster: 8 channels, €60,000 budget.')) {
      state = demoState(); save(); renderAll(); toast('Demo loaded.');
    }
  };
  $('#resetBtn').onclick = async () => {
    if (await confirmBox('Start empty?', 'This clears the current channels and rules.')) { state = emptyState(); save(); renderAll(); }
  };
  $('#printBtn').onclick = () => window.print();
  $('#pdfBtn').onclick = downloadPdf;
  $('#pdfBtnPhone').onclick = downloadPdf;
  $('#titleDemo').onclick = () => $('#demoBtn').click();
  $('#demoBtnPhone').onclick = () => $('#demoBtn').click();
  $('#resetBtnPhone').onclick = () => $('#resetBtn').click();
  $('#csvBtn').onclick = downloadCsv;

  $('#ovReasons').addEventListener('change', (e) => { if (e.target.name === 'ovr') pickReason(e.target.value); });
  $('#ovEvidence').addEventListener('input', validateOverride);
  $('#ovCancel').onclick = closeOverride;
  $('#ovConfirm').onclick = confirmOverride;
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeOverride(); $('#confirmModal').hidden = true; } });

  // GitHub Pages lets browsers keep an old copy of the page for up to 10 minutes.
  // Ask the server which version is current and reload once if this copy is older.
  fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
    .then((r) => r.json())
    .then(({ v }) => {
      const key = 'mw-reloaded-for-' + v;
      if (v && window.MW_VERSION && v !== window.MW_VERSION && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        location.reload();
      }
    })
    .catch(() => { /* offline: keep the copy we have */ });

  window.matchMedia('(max-width: 700px)').addEventListener('change', renderHeader);
  window.__skt = { get state() { return state; }, decide };
  renderAll(0); // every visit opens on the title page
})();
