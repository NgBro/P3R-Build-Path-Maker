// Sanity checks for the fusion engine. Usage: node tools/test-engine.js
global.window = {};
require('../js/data.js');
const { createEngine } = require('../js/engine.js');
const data = window.P3R_DATA;
const eng = createEngine(data);

let failed = 0;
function check(label, cond, extra) {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${extra ? '  ' + extra : ''}`);
  if (!cond) failed++;
}
const P = data.personas;
const show = n => `${n} (${P[n].a} ${P[n].l})`;

// Special 2-persona recipes override the chart.
check('Rangda + Barong = Shiva', eng.fuse('Rangda', 'Barong') === 'Shiva');
check('Orpheus + Thanatos = Messiah', eng.fuse('Orpheus', 'Thanatos') === 'Messiah');

// Invariants over every pair.
let pairs = 0, bad = [];
const names = Object.keys(P).filter(n => !(P[n].u && P[n].u.dlc));
for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
  const a = names[i], b = names[j], r = eng.fuse(a, b);
  if (!r) continue;
  pairs++;
  if (r === a || r === b) bad.push(`${a}+${b}=${r} (ingredient)`);
  if (P[r].sp && !(P[r].sp.length === 2 && P[r].sp.includes(a) && P[r].sp.includes(b))) bad.push(`${a}+${b}=${r} (special)`);
  if (P[a].a === P[b].a && P[r].a !== P[a].a) bad.push(`${a}+${b}=${r} (same arcana)`);
  if (eng.fuse(b, a) !== r) bad.push(`${a}+${b} not symmetric`);
}
check(`fusion invariants over ${pairs} pairs`, bad.length === 0, bad.slice(0, 5).join('; '));

// Print a few results to eyeball against the in-game fusion screen.
for (const [a, b] of [['Orpheus', 'Pixie'], ['Pixie', 'Angel'], ['Jack Frost', 'Pyro Jack'], ['Slime', 'Legion'], ['Unicorn', 'Archangel']]) {
  if (P[a] && P[b]) console.log(`     ${show(a)} + ${show(b)} = ${eng.fuse(a, b) ? show(eng.fuse(a, b)) : '-'}`);
}

function run(target, skills, opts) {
  eng.configure(opts || {});
  const t0 = Date.now();
  const res = eng.plan(target, skills);
  const ms = Date.now() - t0;
  console.log(`\n== ${target}: ${skills.join(', ')}  [${ms} ms, depth ${eng.settings.depth}]`);
  for (const p of res.problems) console.log('   problem:', p.skill || '', p.reason);
  const best = res.plans[0];
  if (best) {
    for (const s of best.steps) {
      if (s.type === 'get') console.log(`   get ${s.persona}${s.levelTo > P[s.persona].l ? ' -> Lv ' + s.levelTo : ''} ${s.learns.map(x => x.skill).join(', ')}`);
      else console.log(`   fuse ${s.recipe.join(' + ')} = ${s.persona}  inherit [${s.inherit.map(x => x.skill + '<' + x.from).join(', ')}]`);
    }
    console.log('   cards:', best.cards.map(c => `${c.skill} (${c.source})`).join(', ') || 'none', ' | alt routes:', res.plans.length, ' | cost', best.cost.toFixed(2));
  }
  return { res, ms };
}

let r = run('Pixie', ['Dia', 'Zio', 'Agi']);
check('simple plan found', r.res.plans.length > 0);
r = run('Jack Frost', ['Agi']);
check('Jack Frost + Agi needs a card (incompatible)', r.res.plans[0] && r.res.plans[0].cards.some(c => c.skill === 'Agi'));
r = run('Alice', ['Die For Me!', 'Mudo Boost', 'Spell Master', 'Enduring Soul', 'Victory Cry', 'Megidolaon', 'Concentrate', 'Invigorate 3']);
check('Alice endgame build planned', r.res.plans.length > 0 || r.res.problems.length > 0);
check('Alice planning < 5s', r.ms < 5000, r.ms + 'ms');
r = run('Thor', ['Ziodyne', 'Elec Amp', 'God\'s Hand', 'Heat Riser', 'Charge', 'Spell Master', 'Victory Cry', 'Mediarahan'], { cardMode: 'avoid' });
check('Thor plan (avoid cards)', r.res.plans.length > 0 || r.res.problems.length > 0);
r = run('Thor', ['Ziodyne', 'Elec Amp', 'God\'s Hand', 'Heat Riser', 'Charge', 'Spell Master', 'Victory Cry', 'Mediarahan'], { cardMode: 'avoid', depth: 3 });
check('Thor depth 3 < 20s', r.ms < 20000, r.ms + 'ms');
r = run('Alice', ['Agi'], { playerLevel: 30 });
check('level cap blocks Alice', r.res.problems.length > 0, r.res.problems[0] && r.res.problems[0].reason);

// Mutation-only skills: listed, flagged as mutation, and never block the rest of the plan.
check('Almighty Amp and Magic Mastery are in the data', !!data.skills['Almighty Amp'] && !!data.skills['Magic Mastery']);
eng.configure({});
check('Almighty Amp on Thor is mutation-only', eng.skillStatus('Thor', 'Almighty Amp').kind === 'mutation');
check('Magic Mastery on Thor is mutation-only', eng.skillStatus('Thor', 'Magic Mastery').kind === 'mutation');
r = run('Thor', ['Ziodyne', 'Almighty Amp', 'Magic Mastery']);
const tb = r.res.plans[0];
check('mutation skills ride along as a mutation note', tb && tb.mutations.length === 2 && tb.source['Almighty Amp'].how === 'mutation' && !r.res.problems.length);

// An owned persona with Almighty Amp lets it pass down normally, used as-is (not re-fused).
const holder = 'Pixie';
r = run('Thor', ['Ziodyne', 'Almighty Amp'], { mutated: { 'Almighty Amp': holder } });
const ob = r.res.plans[0];
check('Almighty Amp inherited from your own persona', ob && ob.source['Almighty Amp'].how === 'inherit');
const viaHolder = ob && ob.steps.some(s => s.type === 'get' && s.owned && s.persona === holder);
const holderNeverFused = ob && !ob.steps.some(s => s.type === 'fuse' && s.persona === holder);
check('the owned persona is used as-is', viaHolder && holderNeverFused);
check('Almighty Amp shows as inheritable once you own it', eng.skillStatus('Thor', 'Almighty Amp').kind === 'inherit');

// The target itself holds the mutation: fusing a new one would lose it, so the rest needs cards.
r = run('Thor', ['Almighty Amp', 'Ziodyne'], { mutated: { 'Almighty Amp': 'Thor' } });
check('owned target keeps its mutation', r.res.plans[0] && r.res.plans[0].source['Almighty Amp'].how === 'owned' && r.res.plans[0].fusions === 0);

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
