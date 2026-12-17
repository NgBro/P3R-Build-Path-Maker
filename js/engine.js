/* P3R fusion engine: fusion rules, recipe index, and the skill-build planner.
 * Works in the browser (window.P3REngine) and in Node (module.exports) for tests. */
(function (root) {
  'use strict';

  // Planner cost weights. A fusion costs 1; everything else is relative to that.
  const COST = {
    fusion: 1,
    perLevel: 0.04,        // grinding 25 levels ~ one extra fusion
    leaf: 0.2,             // registering / fusing a plain ingredient
    specialLeaf: 1,        // a special-fusion persona used as an ingredient
    levelTie: 0.002,       // prefer lower-level personas on ties
    ownedCard: 0.05,
    card: { avoid: 8, balanced: 2.5, prefer: 0.3 }
  };

  const DEFAULTS = {
    playerLevel: 99,
    dlc: [],               // DLC personas the player owns
    locked: [],            // personas not yet unlocked (social links, requests, ...)
    normalSlots: 4,        // max inherited skills, 2-persona fusion
    specialSlots: 5,       // max inherited skills, special fusion with 3+ ingredients
    telosSlots: 8,         // Orpheus Telos
    cardMode: 'balanced',
    ownedCards: [],
    mutated: {},           // skill -> persona the player already owns with that mutated skill
    depth: 2               // fusion tree depth below the target
  };

  const MUTATION = 'Skill Mutation';

  function createEngine(data) {
    const P = data.personas;
    const S = data.skills;
    const names = Object.keys(P);
    const elemIdx = {};
    data.inheritElems.forEach((e, i) => { elemIdx[e] = i; });

    const specialPair = {};
    for (const n of names) {
      const sp = P[n].sp;
      if (sp && sp.length === 2) specialPair[pairKey(sp[0], sp[1])] = n;
    }

    let settings, pool, resultsByArcana, recipes, memo, owned, reachMemo;

    function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

    function configure(opts) {
      settings = Object.assign({}, DEFAULTS, opts || {});
      settings.mutated = Object.assign({}, settings.mutated);
      reachMemo = {};
      const locked = new Set(settings.locked);
      const dlc = new Set(settings.dlc);
      owned = new Set(settings.ownedCards);
      pool = new Set(names.filter(n => {
        const u = P[n].u;
        if (u && u.dlc && !dlc.has(n)) return false;
        return !locked.has(n);
      }));

      resultsByArcana = {};
      for (const a of data.arcana) resultsByArcana[a] = [];
      for (const n of pool) if (!P[n].sp) resultsByArcana[P[n].a].push(n);
      for (const a of data.arcana) resultsByArcana[a].sort((x, y) => P[x].l - P[y].l);

      recipes = {};
      for (const n of names) recipes[n] = [];
      const list = [...pool].filter(usable);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          if (specialPair[pairKey(a, b)]) continue; // added below with the special recipes
          const r = fuse(a, b);
          if (r && usable(r)) recipes[r].push([a, b]);
        }
      }
      for (const n of pool) {
        const sp = P[n].sp;
        if (sp && usable(n) && sp.every(usable)) recipes[n].push(sp.slice());
      }
      for (const n of names) {
        recipes[n].sort((x, y) => sumLvl(x) - sumLvl(y));
      }
      memo = new Map();
      return settings;
    }

    function sumLvl(r) { return r.reduce((t, n) => t + P[n].l, 0); }
    function usable(n) { return pool.has(n) && P[n].l <= settings.playerLevel; }

    /** Result of a normal two-persona fusion, or null. Base levels only. */
    function fuse(a, b) {
      if (a === b) return null;
      const sp = specialPair[pairKey(a, b)];
      if (sp) return pool.has(sp) ? sp : null;
      const A = P[a], B = P[b];

      if (A.a === B.a) {
        // Same arcana: highest persona at or below the calculated level, never an ingredient.
        const list = resultsByArcana[A.a].filter(n => n !== a);
        const calc = Math.floor((A.l + B.l) / 2) + 1;
        let idx = -1;
        for (let i = 0; i < list.length; i++) if (P[list[i]].l <= calc) idx = i;
        if (idx >= 0 && list[idx] === b) idx--;
        return idx >= 0 ? list[idx] : null;
      }

      const R = data.chart[A.a + '|' + B.a];
      if (!R) return null;
      const list = resultsByArcana[R];
      if (!list.length) return null;
      // Different arcana: lowest persona at or above floor(avg)+1 (highest if none is).
      const calc = (A.l + B.l + 1) / 2;
      let idx = list.findIndex(n => P[n].l >= calc);
      if (idx < 0) idx = list.length - 1;
      while (idx < list.length && (list[idx] === a || list[idx] === b)) idx++;
      return idx < list.length ? list[idx] : null;
    }

    /** Level at which persona p has skill s naturally (null if never / above player level). */
    function natLevel(p, s) {
      const v = P[p].s[s];
      if (v === undefined) return null;
      const lvl = Math.max(v, P[p].l);
      return lvl <= settings.playerLevel ? lvl : null;
    }

    /** The player's own persona p already carries mutated skill s (only usable as-is, never re-fused). */
    function owns(p, s) { return settings.mutated[s] === p && pool.has(p); }

    /** Level at which p holds s: natural learning, or the player's mutated copy. */
    function haveLevel(p, s) {
      const l = natLevel(p, s);
      return l !== null ? l : owns(p, s) ? P[p].l : null;
    }

    function affinity(p, s) {
      const i = elemIdx[S[s].e];
      return i === undefined || P[p].i[i] === '1';
    }

    function canInherit(p, s) {
      const sk = S[s];
      return !!sk && sk.r !== 0 && affinity(p, s);
    }

    function hasCard(s) { const k = S[s] && S[s].k; return !!k && k !== MUTATION; }
    function isMutation(s) { return !!S[s] && S[s].k === MUTATION; }

    /** Some persona the player can use holds s, so it can be passed down. */
    function reachable(s) {
      if (!(s in reachMemo)) reachMemo[s] = [...pool].some(n => usable(n) && haveLevel(n, s) !== null);
      return reachMemo[s];
    }

    function slotsFor(result, recipe) {
      if (recipe.length === 2) return settings.normalSlots;
      return result === 'Orpheus Telos' ? settings.telosSlots : settings.specialSlots;
    }

    function leafBase(p) {
      return (P[p].sp ? COST.specialLeaf + 0.4 * P[p].sp.length : COST.leaf) + P[p].l * COST.levelTie;
    }

    /** Persona p obtained directly, holding `want` through natural learning (or the player's mutated copy). */
    function leaf(p, want) {
      let levelTo = P[p].l;
      let mine = false;
      const learns = [];
      for (const s of want) {
        const nat = natLevel(p, s);
        if (nat === null && !owns(p, s)) return null;
        const l = nat !== null ? nat : P[p].l;
        levelTo = Math.max(levelTo, l);
        learns.push(nat !== null ? { skill: s, level: l } : { skill: s, level: l, owned: true });
        if (nat === null) mine = true;
      }
      return {
        kind: 'leaf', persona: p, learns, levelTo, owned: mine,
        cost: (mine ? COST.leaf : leafBase(p)) + (levelTo - P[p].l) * COST.perLevel
      };
    }

    function subsets(arr) {
      const out = [];
      for (let m = 0; m < (1 << arr.length); m++) out.push(arr.filter((_, i) => m & (1 << i)));
      return out;
    }

    /** Best way to own persona p carrying every skill in `want`, with at most `depth` fusion levels. */
    function node(p, want, depth) {
      const key = p + '#' + depth + '#' + want.slice().sort().join(',');
      if (memo.has(key)) return memo.get(key);
      let best = null;

      // A freshly fused p wouldn't have the mutation, so the player's own copy is used as-is.
      if (want.some(s => owns(p, s))) {
        best = leaf(p, want);
        memo.set(key, best);
        return best;
      }

      const mustInherit = want.filter(s => natLevel(p, s) === null);
      if (mustInherit.every(s => canInherit(p, s))) {
        if (!mustInherit.length) best = leaf(p, want);
        if (depth > 0 && usable(p)) {
          // Skills p would only learn after grinding may be cheaper to inherit instead.
          const grind = want.filter(s => natLevel(p, s) !== null && natLevel(p, s) > P[p].l && canInherit(p, s));
          for (const extra of subsets(grind)) {
            const inherit = mustInherit.concat(extra);
            if (!inherit.length) continue;
            const natural = want.filter(s => !inherit.includes(s));
            const opt = bestFusion(p, inherit, natural, depth);
            if (opt && (!best || opt.cost < best.cost)) best = opt;
          }
        }
      }
      memo.set(key, best);
      return best;
    }

    /** All viable fusions that create p inheriting `inherit`, best first (or just the best one). */
    function fusionOptions(p, inherit, natural, depth, keepAll) {
      const opts = [];
      let levelTo = P[p].l;
      const learns = [];
      for (const s of natural) {
        const l = natLevel(p, s);
        levelTo = Math.max(levelTo, l);
        learns.push({ skill: s, level: l });
      }
      const ownCost = COST.fusion + (levelTo - P[p].l) * COST.perLevel + P[p].l * COST.levelTie;
      let bestCost = Infinity;

      for (const recipe of recipes[p]) {
        if (inherit.length > slotsFor(p, recipe)) continue;
        const k = recipe.length;
        let best = null;

        if (depth === 1) {
          // Children must be plain ingredients: give each skill to the cheapest natural learner.
          const wants = recipe.map(() => []);
          let ok = true;
          for (const s of inherit) {
            let bi = -1, bl = Infinity;
            recipe.forEach((q, i) => { const l = haveLevel(q, s); if (l !== null && l < bl) { bl = l; bi = i; } });
            if (bi < 0) { ok = false; break; }
            wants[bi].push(s);
          }
          if (ok) {
            const kids = recipe.map((q, i) => leaf(q, wants[i]));
            if (kids.every(Boolean)) best = { kids, cost: kids.reduce((t, c) => t + c.cost, 0) };
          }
        } else {
          // Try every split of the inherited skills across the ingredients.
          const total = Math.pow(k, inherit.length);
          for (let m = 0; m < total; m++) {
            const wants = recipe.map(() => []);
            let x = m;
            for (const s of inherit) { wants[x % k].push(s); x = Math.floor(x / k); }
            let cost = 0;
            const kids = [];
            for (let i = 0; i < k; i++) {
              const c = wants[i].length ? node(recipe[i], wants[i], depth - 1) : leaf(recipe[i], []);
              if (!c) { cost = Infinity; break; }
              kids.push(c);
              cost += c.cost;
            }
            if (cost < Infinity && (!best || cost < best.cost)) best = { kids, cost };
          }
        }

        if (!best) continue;
        const total = ownCost + best.cost;
        if (!keepAll && total >= bestCost) continue;
        bestCost = Math.min(bestCost, total);
        const opt = {
          kind: 'fusion', persona: p, recipe, kids: best.kids,
          inherit: inherit.map(s => ({ skill: s, from: best.kids.find(c => holds(c, s)).persona })),
          learns, levelTo, cost: total
        };
        if (keepAll) opts.push(opt); else opts[0] = opt;
      }
      opts.sort((a, b) => a.cost - b.cost);
      return keepAll ? opts : (opts[0] || null);
    }

    function bestFusion(p, inherit, natural, depth) { return fusionOptions(p, inherit, natural, depth, false); }

    function holds(n, s) {
      return n.learns.some(x => x.skill === s) || (n.inherit || []).some(x => x.skill === s);
    }

    /**
     * How target t can get skill s: natural | owned (the player's t already has it) | inherit |
     * card | mutation (random, can't be planned) | blocked (with a reason).
     */
    function classify(t, s) {
      const sk = S[s];
      const nl = natLevel(t, s);
      if (nl !== null) return { kind: 'natural', level: nl };
      if (owns(t, s)) return { kind: 'owned' };
      if (canInherit(t, s) && reachable(s)) return { kind: 'inherit', card: hasCard(s) };
      if (hasCard(s)) return { kind: 'card' };
      if (isMutation(s) && affinity(t, s)) return { kind: 'mutation', inheritable: sk.r !== 0 };
      let reason;
      if (P[t].s[s] !== undefined) reason = `${t} learns it at Lv ${P[t].s[s]}, above your level cap`;
      else if (isMutation(s)) reason = 'Only obtainable via skill mutation, and incompatible with ' + t;
      else if (sk.r === 0) {
        const owners = names.filter(n => P[n].s[s] !== undefined);
        reason = owners.length ? `Unique to ${owners.join(', ')}` : 'Cannot be inherited';
      } else if (canInherit(t, s)) reason = 'No persona you can use learns it, and no skill card exists. Check your level and unlocked personas.';
      else reason = `${t} can't inherit ${ELEM_NAMES[sk.e] || sk.e} skills and no skill card exists`;
      return { kind: 'blocked', reason };
    }

    /**
     * Plan a build: target persona t with the desired skills (up to 8).
     * Returns { problems, plans } where plans are alternative routes, cheapest first.
     */
    function plan(t, desired) {
      const problems = [];
      const natural = [], flexible = [], cardOnly = [], mutations = [], mine = [];
      for (const s of desired) {
        if (!S[s]) { problems.push({ skill: s, reason: 'Unknown skill' }); continue; }
        const st = classify(t, s);
        if (st.kind === 'blocked') problems.push({ skill: s, reason: st.reason });
        else if (st.kind === 'natural') natural.push(s);
        else if (st.kind === 'owned') mine.push(s);
        else if (st.kind === 'inherit') flexible.push(s);
        else if (st.kind === 'card') cardOnly.push(s);
        else mutations.push(s);
      }
      if (!pool.has(t)) problems.push({ skill: null, reason: `${t} is locked by your current settings` });
      else if (P[t].l > settings.playerLevel) problems.push({ skill: null, reason: `${t} is Lv ${P[t].l}, above your level (${settings.playerLevel})` });
      // A persona-level problem stops everything; a bad skill only drops that skill from the plan.
      if (problems.some(p => !p.skill)) return { problems, plans: [] };
      desired = desired.filter(s => !problems.some(p => p.skill === s));

      const cardCost = s => owned.has(s) ? COST.ownedCard : COST.card[settings.cardMode];
      const maxSlots = Math.max(0, ...recipes[t].map(r => slotsFor(t, r)));
      const candidates = [];

      for (const viaCard of subsets(flexible.filter(hasCard))) {
        const inherit = flexible.filter(s => !viaCard.includes(s));
        if (inherit.length > maxSlots) continue;
        const cards = cardOnly.concat(viaCard);
        const cCost = cards.reduce((x, s) => x + cardCost(s), 0);
        if (!inherit.length) {
          const base = leaf(t, natural.concat(mine));
          candidates.push({ cost: base.cost + cCost, tree: base, cards, mutations });
          continue;
        }
        // Fusing a new t would lose the mutation the player's own t carries.
        if (mine.length) continue;
        for (const opt of fusionOptions(t, inherit, natural, settings.depth, true)) {
          candidates.push({ cost: opt.cost + cCost, tree: opt, cards, mutations });
        }
      }

      // Keep the cheapest plan per final recipe so alternatives are genuinely different.
      candidates.sort((a, b) => a.cost - b.cost);
      const seen = new Set();
      const plans = [];
      for (const c of candidates) {
        const k = c.tree.kind === 'leaf' ? 'leaf' : c.tree.recipe.join('+');
        if (seen.has(k)) continue;
        seen.add(k);
        plans.push(finalize(t, desired, c));
        if (plans.length >= 12) break;
      }
      // Routes that need a duplicate persona sink below clean ones.
      plans.sort((a, b) => (a.warnings.length > 0) - (b.warnings.length > 0) || a.cost - b.cost);
      plans.length = Math.min(plans.length, 6);
      if (!plans.length && mine.length) {
        problems.push({
          skill: null,
          reason: `Your ${t} already has ${mine.join(', ')}, and fusing a new ${t} would lose it. ` +
            `Teach ${flexible.join(', ')} with skill cards instead, or drop ${mine.length > 1 ? 'those skills' : 'that skill'}.`
        });
      } else if (!plans.length) {
        problems.push({
          skill: null,
          reason: `No fusion route found for ${flexible.join(', ')} within ${settings.depth} fusion levels. ` +
            'Try "Thorough" search depth, allow skill cards, or swap a skill.'
        });
      }
      return { problems, plans };
    }

    function finalize(t, desired, c) {
      const steps = [];
      let fusions = 0;
      (function walk(n) {
        if (n.kind === 'leaf') {
          steps.push({ type: 'get', persona: n.persona, levelTo: n.levelTo, learns: n.learns, special: P[n.persona].sp, owned: n.owned });
          return;
        }
        n.kids.forEach(walk);
        fusions++;
        steps.push({
          type: 'fuse', persona: n.persona, recipe: n.recipe, inherit: n.inherit,
          levelTo: n.levelTo, learns: n.learns, special: !!P[n.persona].sp, final: n.persona === t && n === c.tree
        });
      })(c.tree);

      const cards = c.cards.map(s => ({ skill: s, source: S[s].k, owned: owned.has(s), incompatible: !canInherit(t, s) }));
      const top = c.tree;
      const source = {};
      for (const x of top.learns) {
        source[x.skill] = x.owned ? { how: 'owned' } : x.level === P[t].l ? { how: 'innate' } : { how: 'level', level: x.level };
      }
      for (const x of (top.inherit || [])) source[x.skill] = { how: 'inherit', from: x.from, owned: owns(x.from, x.skill) };
      for (const x of cards) source[x.skill] = { how: 'card', source: x.source };
      const mutations = c.mutations || [];
      for (const s of mutations) source[s] = { how: 'mutation' };

      // P3R stock holds one copy of each persona: flag steps that need a duplicate at the same time.
      const warnings = [];
      const stock = new Set();
      for (const s of steps) {
        if (s.type === 'fuse') s.recipe.forEach(n => stock.delete(n));
        if (stock.has(s.persona)) {
          s.duplicate = true;
          warnings.push(`You already hold ${s.persona} when this step needs another one. ` +
            `Register the first ${s.persona} in the compendium, or reorder so it's consumed first.`);
        }
        stock.add(s.persona);
      }

      const innate = Object.keys(P[t].s).filter(s => P[t].s[s] === 0 || P[t].s[s] <= P[t].l);
      const levelSkills = Object.keys(P[t].s).filter(s => P[t].s[s] > P[t].l && P[t].s[s] <= top.levelTo);
      const extras = innate.concat(levelSkills).filter(s => !desired.includes(s));

      return { cost: c.cost, steps, cards, mutations, fusions, source, levelTo: top.levelTo, forget: extras, warnings };
    }

    /** Cheapest pair recipes for p (for "how do I get this ingredient" hints). */
    function recipesFor(p, limit) { return recipes[p].slice(0, limit || recipes[p].length); }

    function skillStatus(t, s) { return classify(t, s); }

    configure({});
    return {
      data, configure, fuse, plan, recipesFor, natLevel, canInherit, hasCard, isMutation, skillStatus,
      isAvailable: n => pool.has(n), usable, get settings() { return settings; }
    };
  }

  const ELEM_NAMES = {
    sla: 'Slash', str: 'Strike', pie: 'Pierce', fir: 'Fire', ice: 'Ice', ele: 'Elec', win: 'Wind',
    lig: 'Light', dar: 'Dark', alm: 'Almighty', ail: 'Ailment', rec: 'Healing', sup: 'Support',
    spe: 'Special', pas: 'Passive'
  };

  const api = { createEngine, DEFAULTS, COST, ELEM_NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.P3REngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
