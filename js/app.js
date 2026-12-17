(function () {
  'use strict';

  const DATA = window.P3R_DATA;
  const { createEngine, ELEM_NAMES } = window.P3REngine;
  const engine = createEngine(DATA);
  const P = DATA.personas;
  const S = DATA.skills;
  const STORE = 'p3r-fusion-planner-v1';

  const RESIST_ELEMS = ['sla', 'str', 'pie', 'fir', 'ice', 'ele', 'win', 'lig', 'dar', 'alm'];
  const SHORT = { sla: 'Sla', str: 'Str', pie: 'Pie', fir: 'Fir', ice: 'Ice', ele: 'Elc', win: 'Wnd', lig: 'Lgt', dar: 'Drk', alm: 'Alm', ail: 'Ail', rec: 'Hea', sup: 'Sup', spe: 'Spe', pas: 'Pas' };
  const RESIST = { w: 'wk', z: 'wk', s: 'rs', t: 'rs', S: 'rs', T: 'rs', n: 'nu', r: 'rp', d: 'dr' };
  const RESIST_LABEL = { wk: 'Wk', rs: 'Rs', nu: 'Nu', rp: 'Rp', dr: 'Dr' };
  const INHERIT_LABEL = {
    none: 'nothing', almighty: 'every element', ailment: 'ailment-focused', recovery: 'healing-focused',
    lidarkA: 'no physical', lidarkB: 'no light/dark'
  };

  // ---------- state ----------
  const state = load() || {};
  state.target = state.target && P[state.target] ? state.target : '';
  state.skills = Array.isArray(state.skills) ? state.skills.filter(s => S[s]).slice(0, 8) : [];
  state.settings = Object.assign({}, window.P3REngine.DEFAULTS, state.settings || {});
  // Own copy (DEFAULTS.mutated is shared), keeping only known skill/persona pairs.
  state.settings.mutated = Object.fromEntries(Object.entries(state.settings.mutated || {}).filter(([s, n]) => S[s] && P[n]));
  let lastResult = null;
  let routeIdx = 0;

  // A build in the URL hash (#Thor/Ziodyne,Elec Amp) wins over the saved one, so links are shareable.
  (function readHash() {
    const raw = decodeURIComponent(location.hash.slice(1));
    if (!raw) return;
    const [t, list] = raw.split('/');
    if (P[t]) { state.target = t; state.skills = (list || '').split(',').filter(s => S[s]).slice(0, 8); }
  })();

  function load() { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private mode */ }
    const h = state.target ? '#' + encodeURIComponent(state.target + '/' + state.skills.join(',')).replace(/%2F/g, '/').replace(/%2C/g, ',') : '';
    try { history.replaceState(null, '', h || location.pathname); } catch (e) { /* file:// in some browsers */ }
  }

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = e => `<span class="el el-${e}" title="${esc(ELEM_NAMES[e] || e)}">${SHORT[e] || e}</span>`;
  const pname = (n, cls) => `<span class="p${cls ? ' ' + cls : ''}">${esc(n)}</span><span class="lv">Lv ${P[n].l}</span>`;

  // ---------- persona picker ----------
  function fillPersonaList() {
    const list = Object.keys(P).sort((a, b) => P[a].a.localeCompare(P[b].a) || P[a].l - P[b].l);
    $('personaList').innerHTML = list.map(n => `<option value="${esc(n)}">${esc(P[n].a)} · Lv ${P[n].l}</option>`).join('');
  }

  function setTarget(name) {
    if (!P[name] || name === state.target) return;
    state.target = name;
    save();
    renderTarget(true);
    renderSlots();
    renderSkillList();
    schedulePlan();
  }

  function renderTarget(animate) {
    const t = state.target;
    $('targetCard').hidden = !t;
    $('naturalWrap').hidden = !t;
    if (!t) return;
    const p = P[t];
    $('personaInput').value = t;
    const nameEl = $('targetName');
    nameEl.textContent = t;
    if (animate) { nameEl.classList.remove('enter'); void nameEl.offsetWidth; nameEl.classList.add('enter'); }

    const inh = INHERIT_LABEL[p.it] || describeInherit(p.i);
    const how = p.sp ? `Special fusion of ${p.sp.join(', ')}` : 'Normal fusion';
    const lock = p.u ? ` · Needs ${esc(p.u.cond)}` : '';
    $('targetMeta').innerHTML = `<strong>${esc(p.a)}</strong> · Lv ${p.l} · ${esc(how)}${lock}<br>Can inherit ${esc(inh)} skills`;

    $('targetResists').innerHTML = RESIST_ELEMS.map((e, i) => {
      const r = RESIST[p.rs[i]];
      return `<div class="res ${r || ''}"><b>${SHORT[e]}</b><span>${r ? RESIST_LABEL[r] : '–'}</span></div>`;
    }).join('');

    $('naturalChips').innerHTML = Object.entries(p.s)
      .sort((a, b) => a[1] - b[1])
      .map(([s, l]) => `<button type="button" class="chip" data-add="${esc(s)}" ${state.skills.includes(s) ? 'disabled' : ''}>${esc(s)}<small>${l ? 'Lv ' + l : 'innate'}</small></button>`)
      .join('');
  }

  function describeInherit(code) {
    const blocked = DATA.inheritElems.filter((e, i) => code[i] === '0').map(e => ELEM_NAMES[e]);
    return blocked.length ? `all but ${blocked.join(', ')}` : 'all';
  }

  // ---------- slots ----------
  function addSkill(s) {
    if (!S[s] || state.skills.includes(s) || state.skills.length >= 8) return;
    state.skills.push(s);
    save();
    renderSlots(); renderTarget(false); renderSkillList(); schedulePlan();
  }
  function removeSkill(s) {
    state.skills = state.skills.filter(x => x !== s);
    save();
    renderSlots(); renderTarget(false); renderSkillList(); schedulePlan();
  }

  function slotSource(s) {
    const plan = lastResult && lastResult.plans[routeIdx];
    const prob = lastResult && lastResult.problems.find(p => p.skill === s);
    if (prob) return { cls: 'problem', text: 'Not possible' };
    if (!plan) return null;
    const src = plan.source[s];
    if (!src) return null;
    if (src.how === 'innate') return { cls: '', text: 'Innate' };
    if (src.how === 'level') return { cls: '', text: 'Lv ' + src.level };
    if (src.how === 'inherit') return { cls: 'inherit', text: 'Inherit' };
    if (src.how === 'owned') return { cls: '', text: 'Yours' };
    if (src.how === 'mutation') return { cls: 'mutation', text: 'Mutation' };
    return { cls: 'card', text: 'Card' };
  }

  function renderSlots() {
    const rows = [];
    for (let i = 0; i < 8; i++) {
      const s = state.skills[i];
      if (!s) { rows.push(`<li class="slot empty"><span class="slot-name">Empty</span></li>`); continue; }
      const src = slotSource(s);
      rows.push(`<li class="slot ${src ? src.cls : ''}">
        <span class="slot-name">${esc(s)}</span>
        ${src ? `<span class="slot-src ${src.cls}">${esc(src.text)}</span>` : ''}
        <button type="button" class="slot-x" data-remove="${esc(s)}" aria-label="Remove ${esc(s)}">×</button>
      </li>`);
    }
    $('slots').innerHTML = rows.join('');
    $('slotCount').textContent = `${state.skills.length} / 8`;
  }

  // ---------- skill browser ----------
  const ELEM_ORDER = ['sla', 'str', 'pie', 'fir', 'ice', 'ele', 'win', 'lig', 'dar', 'alm', 'ail', 'rec', 'sup', 'pas', 'spe'];
  const sortedSkills = Object.keys(S).sort((a, b) =>
    ELEM_ORDER.indexOf(S[a].e) - ELEM_ORDER.indexOf(S[b].e) || S[a].r - S[b].r || a.localeCompare(b));

  function fillElemFilter() {
    $('elemFilter').innerHTML = `<option value="">All types</option>` +
      ELEM_ORDER.filter(e => sortedSkills.some(s => S[s].e === e)).map(e => `<option value="${e}">${ELEM_NAMES[e]}</option>`).join('');
  }

  function statusTag(s) {
    if (state.skills.includes(s)) return `<span class="tag added">Added</span>`;
    if (!state.target) return '';
    const st = engine.skillStatus(state.target, s);
    if (st.kind === 'natural') return `<span class="tag natural">Learns Lv ${st.level}</span>`;
    if (st.kind === 'owned') return `<span class="tag natural">Yours has it</span>`;
    if (st.kind === 'inherit') return `<span class="tag">Inheritable</span>`;
    if (st.kind === 'card') return `<span class="tag card">Card only</span>`;
    if (st.kind === 'mutation') return `<span class="tag mutation" title="Only appears through a random skill mutation when fusing">Mutation only</span>`;
    return `<span class="tag blocked" title="${esc(st.reason)}">Not possible</span>`;
  }

  function renderSkillList() {
    const q = $('skillSearch').value.trim().toLowerCase();
    const f = $('elemFilter').value;
    const rows = [];
    for (const s of sortedSkills) {
      const sk = S[s];
      if (f && sk.e !== f) continue;
      if (q && !s.toLowerCase().includes(q) && !sk.d.toLowerCase().includes(q)) continue;
      const blocked = state.target && engine.skillStatus(state.target, s).kind === 'blocked';
      const disabled = blocked || state.skills.includes(s) || state.skills.length >= 8;
      rows.push(`<li class="skill-row" tabindex="0" role="button" data-add="${esc(s)}" aria-disabled="${disabled}">
        ${el(sk.e)}
        <span class="nm">${esc(s)}${sk.c ? `<small>${esc(sk.c)}</small>` : ''}</span>
        ${statusTag(s)}
        <span class="fx">${esc(sk.d || sk.t)}${engine.hasCard(s) ? ` · Card: ${esc(sk.k)}` : engine.isMutation(s) ? ' · Skill mutation' : ''}</span>
      </li>`);
    }
    $('skillList').innerHTML = rows.join('') || `<li class="skill-row" aria-disabled="true"><span></span><span class="fx">No skills match "${esc(q)}".</span></li>`;
  }

  // ---------- planning ----------
  let planTimer = null;
  function schedulePlan() {
    clearTimeout(planTimer);
    if (!state.target || !state.skills.length) {
      lastResult = null;
      $('planEmpty').hidden = false;
      $('planBody').hidden = true;
      renderSlots();
      return;
    }
    $('planEmpty').hidden = true;
    $('planBody').hidden = false;
    $('planContent').innerHTML = `<p class="busy">Working out the fusions…</p>`;
    $('routes').innerHTML = '';
    planTimer = setTimeout(runPlan, 30);
  }

  function runPlan() {
    engine.configure(state.settings);
    lastResult = engine.plan(state.target, state.skills.slice());
    routeIdx = 0;
    renderPlan();
    renderSlots();
  }

  function renderPlan() {
    const res = lastResult;
    let html = '';
    if (res.problems.length) {
      const title = res.plans.length ? 'Left out of this plan' : "Can't build this yet";
      html += `<div class="problems"><h3>${title}</h3><ul>${res.problems.map(p =>
        `<li>${p.skill ? `<strong>${esc(p.skill)}</strong>: ` : ''}${esc(p.reason)}</li>`).join('')}</ul></div>`;
    }
    $('routes').innerHTML = res.plans.length > 1 ? res.plans.map((p, i) =>
      `<button type="button" class="route" data-route="${i}" aria-pressed="${i === routeIdx}">
        <b>Route ${i + 1}</b><small>${p.fusions} fusion${p.fusions === 1 ? '' : 's'} · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}</small>
      </button>`).join('') : '';

    html += renderOwnedMutations();
    const plan = res.plans[routeIdx];
    if (plan) html += renderRoute(plan);
    $('planContent').innerHTML = html;
  }

  // Inheritable mutation skills (Almighty Amp): once the player has one, it passes down normally.
  function renderOwnedMutations() {
    const list = state.skills.filter(s => engine.isMutation(s) && S[s].r !== 0);
    if (!list.length) return '';
    return `<div class="block owned-mut"><h3>Already have a persona with ${list.map(esc).join(' or ')}?</h3>
      <p>Once one of your personas has mutated it, it passes down like any other skill. Name that persona and the plan will fuse through it.</p>
      ${list.map(s => `<label class="own-row"><span class="nm">${esc(s)}</span>
        <input class="text-input" list="personaList" data-mutated="${esc(s)}" value="${esc(state.settings.mutated[s] || '')}" placeholder="Persona that has it" autocomplete="off" spellcheck="false"></label>`).join('')}
    </div>`;
  }

  function renderRoute(plan) {
    const t = state.target;
    let h = `<p class="summary">
      <span><strong>${plan.fusions}</strong>fusion${plan.fusions === 1 ? '' : 's'}</span>
      <span><strong>${plan.cards.length}</strong>skill card${plan.cards.length === 1 ? '' : 's'}</span>
      <span><strong>${plan.levelTo}</strong>final level</span>
    </p>`;

    for (const w of uniq(plan.warnings)) h += `<div class="warn">${esc(w)}</div>`;

    if (plan.cards.length) {
      h += `<div class="block"><h3>Skill cards you need</h3>
        <p>Teach these to ${esc(t)} after the last fusion. Cards ignore inheritance limits.</p>
        <ul class="cards">${plan.cards.map(c => `<li class="cardrow">
          ${el(S[c.skill].e)}
          <span><span class="nm">${esc(c.skill)}</span><br><span class="src">${esc(cardSource(c.source))}</span>${c.incompatible ? ` <small>· ${esc(t)} can't inherit it</small>` : ''}</span>
          <label><input type="checkbox" data-owned="${esc(c.skill)}" ${c.owned ? 'checked' : ''}> I have it</label>
        </li>`).join('')}</ul></div>`;
    }

    if (plan.mutations.length) {
      const names = plan.mutations.map(s => `<span class="sk">${esc(s)}</span>`).join(', ');
      h += `<div class="block mutation"><h3>Skill mutation</h3>
        <p>Only a skill mutation gives ${names}. It's a random chance when a fusion creates ${esc(t)}, so this plan can't guarantee it. Save before the final fusion so you can try again.</p></div>`;
    }

    h += `<div class="block"><h3>Fusion path</h3><ol class="steps">`;
    plan.steps.forEach((s, i) => { h += renderStep(s, i === plan.steps.length - 1 ? plan.mutations : []); });
    if (plan.cards.length) {
      h += `<li class="step"><p class="step-title">Use skill cards on ${pname(t, 'result')}</p>
        <p class="step-detail">${plan.cards.map(c => `<span class="sk">${esc(c.skill)}</span>`).join(', ')}</p></li>`;
    }
    h += `</ol></div>`;

    h += `<div class="block"><h3>Finished ${esc(t)}</h3><table class="final-table"><tbody>`;
    for (const s of state.skills) {
      const src = plan.source[s] || {};
      let how = '', cls = '';
      if (src.how === 'innate') how = 'Has it on creation';
      else if (src.how === 'level') how = `Learns at Lv ${src.level}`;
      else if (src.how === 'inherit') { how = `Inherited from ${src.owned ? 'your ' : ''}${src.from}`; cls = 'inherit'; }
      else if (src.how === 'card') { how = `Skill card · ${cardSource(src.source)}`; cls = 'card'; }
      else if (src.how === 'owned') how = 'Your persona already has it';
      else if (src.how === 'mutation') { how = 'Skill mutation (random)'; cls = 'mutation'; }
      h += `<tr><td>${el(S[s].e)}</td><td class="nm">${esc(s)}</td><td class="how ${cls}">${esc(how)}</td></tr>`;
    }
    h += `</tbody></table></div>`;

    const notes = [];
    if (plan.forget.length) {
      notes.push(`${esc(t)} will also pick up ${plan.forget.map(esc).join(', ')}. When its 8 slots are full, the game asks which skill to forget — drop these.`);
    }
    notes.push('On each fusion screen, choose the skills listed under "Pass down". If fewer slots are offered than this plan needs, level the ingredients first so they know more skills, or lower "Skills passed down" in Settings.');
    h += `<div class="block notes">${notes.map(n => `<p>${n}</p>`).join('')}</div>`;
    return h;
  }

  function renderStep(s, mutations) {
    const learns = s.learns.filter(x => x.level > P[s.persona].l);
    const lvl = learns.length
      ? `<p class="step-detail">Level to ${s.levelTo} so it learns ${learns.map(x => `<span class="sk">${esc(x.skill)}</span> (Lv ${x.level})`).join(', ')}</p>` : '';
    const dup = s.duplicate ? ' dup' : '';
    const skl = list => list.map(x => `<span class="sk">${esc(x.skill || x)}</span>`).join(', ');
    const mut = mutations.length ? `<p class="step-detail mutation">Chance of a skill mutation: ${skl(mutations)}</p>` : '';

    if (s.type === 'get') {
      const mine = s.learns.filter(x => x.owned);
      const innate = s.learns.filter(x => !x.owned && x.level <= P[s.persona].l);
      const carries = innate.length ? `<p class="step-detail">Already knows ${skl(innate)}</p>` : '';
      if (mine.length) {
        return `<li class="step${dup}">
          <p class="step-title">Use your ${pname(s.persona)}</p>
          <p class="step-detail">The one with ${skl(mine)}. Register it in the compendium first so you keep a copy.</p>${carries}${lvl}${mut}
        </li>`;
      }
      const how = s.special
        ? `Special fusion: ${s.special.map(esc).join(' + ')}`
        : mutations.length ? 'Fuse it (a summoned persona never mutates)' : 'Summon from the compendium or fuse it';
      return `<li class="step${dup}">
        <p class="step-title">Get ${pname(s.persona)}</p>
        <p class="step-detail">${how}</p>${carries}${lvl}${mut}${s.special ? '' : waysToFuse(s.persona)}
      </li>`;
    }
    const pass = s.inherit.length
      ? `<p class="step-detail inherit">Pass down ${s.inherit.map(x => `<span class="sk">${esc(x.skill)}</span> <small>from ${esc(x.from)}</small>`).join(', ')}</p>`
      : `<p class="step-detail">Pass down anything; no skills needed here</p>`;
    const kind = s.recipe.length > 2 || s.special ? 'Special fusion' : 'Fuse';
    return `<li class="step fuse${s.final ? ' final' : ''}${dup}">
      <p class="step-title">${kind} ${s.recipe.map(n => pname(n)).join('<span class="op">+</span>')}<span class="op">=</span>${pname(s.persona, 'result')}</p>
      ${pass}${lvl}${mut}
    </li>`;
  }

  function waysToFuse(n) {
    const r = engine.recipesFor(n, 4);
    if (!r.length) return '';
    return `<details class="ways"><summary>Ways to fuse ${esc(n)}</summary><ul>${r.map(x =>
      `<li>${x.map(m => `${esc(m)} (${P[m].l})`).join(' + ')}</li>`).join('')}</ul></details>`;
  }

  function cardSource(src) {
    if (/^Sword /.test(src)) return `${src} — Shuffle Time sword card`;
    return src;
  }
  function uniq(a) { return [...new Set(a)]; }

  // ---------- settings ----------
  function renderSettings() {
    const st = state.settings;
    $('setLevel').value = st.playerLevel;
    $('setNormal').value = st.normalSlots;
    $('setSpecial').value = st.specialSlots;
    document.querySelectorAll('input[name=cardMode]').forEach(r => { r.checked = r.value === st.cardMode; });
    document.querySelectorAll('input[name=depth]').forEach(r => { r.checked = Number(r.value) === st.depth; });

    const groups = {};
    for (const [n, p] of Object.entries(P)) {
      if (!p.u) continue;
      (groups[p.u.cat] = groups[p.u.cat] || []).push(n);
    }
    $('unlockList').innerHTML = Object.entries(groups).map(([cat, list]) =>
      `<h4>${esc(cat)}</h4>` + list.sort((a, b) => P[a].l - P[b].l).map(n => {
        const on = P[n].u.dlc ? st.dlc.includes(n) : !st.locked.includes(n);
        return `<label><input type="checkbox" data-unlock="${esc(n)}" ${on ? 'checked' : ''}> ${esc(n)} <small>· ${esc(P[n].u.cond)}</small></label>`;
      }).join('')).join('');
  }

  function readSettings() {
    const st = state.settings;
    const clamp = (v, lo, hi, d) => { v = parseInt(v, 10); return isNaN(v) ? d : Math.min(hi, Math.max(lo, v)); };
    st.playerLevel = clamp($('setLevel').value, 1, 99, 99);
    st.normalSlots = clamp($('setNormal').value, 1, 8, 4);
    st.specialSlots = clamp($('setSpecial').value, 1, 8, 5);
    const cm = document.querySelector('input[name=cardMode]:checked');
    if (cm) st.cardMode = cm.value;
    const dp = document.querySelector('input[name=depth]:checked');
    if (dp) st.depth = Number(dp.value);
    st.locked = []; st.dlc = [];
    document.querySelectorAll('[data-unlock]').forEach(cb => {
      const n = cb.dataset.unlock;
      if (P[n].u.dlc) { if (cb.checked) st.dlc.push(n); } else if (!cb.checked) st.locked.push(n);
    });
    engine.configure(st);
    save();
  }

  // ---------- events ----------
  function bind() {
    const pin = $('personaInput');
    pin.addEventListener('input', () => {
      const v = pin.value.trim();
      const hit = Object.keys(P).find(n => n.toLowerCase() === v.toLowerCase());
      if (hit) setTarget(hit);
    });
    pin.addEventListener('change', () => {
      const v = pin.value.trim().toLowerCase();
      const hit = Object.keys(P).find(n => n.toLowerCase() === v) || Object.keys(P).find(n => n.toLowerCase().startsWith(v));
      if (hit) setTarget(hit); else if (state.target) pin.value = state.target;
    });
    pin.addEventListener('focus', () => pin.select());

    document.addEventListener('click', e => {
      const add = e.target.closest('[data-add]');
      if (add && add.getAttribute('aria-disabled') !== 'true' && !add.disabled) { addSkill(add.dataset.add); return; }
      const rm = e.target.closest('[data-remove]');
      if (rm) { removeSkill(rm.dataset.remove); return; }
      const route = e.target.closest('[data-route]');
      if (route) { routeIdx = Number(route.dataset.route); renderPlan(); renderSlots(); }
    });
    $('skillList').addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.add) {
        e.preventDefault();
        if (e.target.getAttribute('aria-disabled') !== 'true') addSkill(e.target.dataset.add);
      }
    });
    document.addEventListener('change', e => {
      if (e.target.dataset.mutated) {
        const s = e.target.dataset.mutated;
        const v = e.target.value.trim().toLowerCase();
        const hit = v && (Object.keys(P).find(n => n.toLowerCase() === v) || Object.keys(P).find(n => n.toLowerCase().startsWith(v)));
        if (hit) state.settings.mutated[s] = hit; else delete state.settings.mutated[s];
        save();
        schedulePlan();
        return;
      }
      if (e.target.dataset.owned) {
        const s = e.target.dataset.owned;
        const set = new Set(state.settings.ownedCards);
        e.target.checked ? set.add(s) : set.delete(s);
        state.settings.ownedCards = [...set];
        save();
        schedulePlan();
      }
    });

    $('clearSkills').addEventListener('click', () => {
      state.skills = []; save(); renderSlots(); renderTarget(false); renderSkillList(); schedulePlan();
    });
    $('skillSearch').addEventListener('input', renderSkillList);
    $('elemFilter').addEventListener('change', renderSkillList);

    const dlg = $('settings');
    $('openSettings').addEventListener('click', () => { renderSettings(); dlg.showModal(); });
    dlg.addEventListener('close', () => { readSettings(); renderSkillList(); schedulePlan(); });
  }

  fillPersonaList();
  fillElemFilter();
  bind();
  engine.configure(state.settings);
  renderTarget(false);
  renderSlots();
  renderSkillList();
  schedulePlan();
})();
