// Checks the hard-event guide (js/events.js) on the real event data in data/events/.
// Run: node tests/events-check.mjs
import { readFile, readdir } from 'node:fs/promises';
import * as EV from '../js/events.js';

let fail = 0;
const check = (label, ok) => { console.log(ok ? '  ok  ' : '  FAIL', label); if (!ok) fail++; };

// A boss like Ultimate Red Zone: Cooler (2 forms, immune to everything, guaranteed hits, 70% damage reduction).
const cooler = { battles: [[
  { name: 'Cooler', type: 'Extreme STR', phase: 'Phase 1 of 2', hp: 350e6, atk: 4.8e6, def: 2e6, dr: 70, attacks: 'Up to 3',
    immune: ['ATK down', 'DEF down', 'Stun', 'Seal'], skills: ['Reduces damage received (Damage Reduction 70%)', 'Disables Evasion and attacks guaranteed to hit'],
    supers: [{ name: 'Destructive Ray', dmg: 12e6, pct: 250 }], normal: 4.8e6 },
  { name: 'Cooler (Final Form)', type: 'Extreme STR', phase: 'Phase 2 of 2', hp: 1.5e9, atk: 4.5e6, def: 2e6, dr: 70, attacks: 'Up to 8',
    immune: ['ATK down', 'DEF down', 'Stun', 'Seal'], skills: ['ATK +5% with each attack received (up to 150%)'],
    supers: [{ name: 'Death Drop', dmg: 11.25e6, pct: 250 }], normal: 4.5e6 },
]] };
const adv = EV.stageAdvice(cooler);
const said = (re) => adv.some((a) => re.test(a.text));
check('Cooler: AGL beats STR', said(/tipo <b>STR<\/b>.*<b>AGL<\/b>/));
check('Cooler: avoid PHY', said(/Evita las cartas <b>PHY<\/b>/));
check('Cooler: immune list', said(/inmune a bajar su ATK, bajar su DEF, aturdir y sellar/));
check('Cooler: no stun/seal advice (immune)', !said(/Se le puede <b>aturdir/) && !said(/sellar los súper/));
check('Cooler: evasion useless', said(/esquivar no sirve/));
check('Cooler: damage reduction', said(/70% menos de daño/));
check('Cooler: up to 8 attacks', said(/hasta 8 veces/));
check('Cooler: 2 forms', said(/2 formas/));
check('Cooler: stronger when hit', said(/más fuerte cada vez que le pegas/));
check('Cooler: summary', EV.stageSummary(cooler) === '2 formas · hasta 8 ataques · −70% daño');
check('Skill in Spanish', EV.skillEs('Reduces damage received (Damage Reduction 70%)') === 'Recibe un 70% menos de daño');
check('Behavior in Spanish', EV.behaviorEs('Up to 3 · 50% chance') === 'Hasta 3 · 50% de probabilidad');

// Only Super 2+ in the guide
check('Super 2 is hard', EV.isHard({ diff: 'Super 2' }) && EV.isHard({ diff: 'Super 3' }));
check('Super, Z-Hard and Hard are not', !EV.isHard({ diff: 'Super' }) && !EV.isHard({ diff: 'Z-Hard' }) && !EV.isHard({ diff: 'Hard' }));
const mixed = EV.hardStages({ stages: [{ stage: 'Stage 2', diffs: [{ diff: 'Z-Hard' }, { diff: 'Super 3' }] }, { stage: 'Stage 1', diffs: [{ diff: 'Super' }] }] });
check('hardStages keeps only Super 2+ stages and difficulties', mixed.length === 1 && mixed[0].diffs.length === 1 && mixed[0].diffs[0].diff === 'Super 3');

// Missions
const m = (desc) => EV.readMission({ desc });
check('Mission: category', m('Clear Stage 2 of the Challenge Event "X" once with 6 "Storied Figures" Category characters on your team!  * Friends do not count.').category === 'Storied Figures');
check('Mission: plain clear', m('Clear Stage 1 of the Challenge Event "X" once!').text === 'Supera la fase 1');
check('Mission: no items', /sin usar objetos/.test(m('Clear Stage 4 of the Challenge Event "X" once without using any Support Items!').text));
check("Mission: defeat count", /Derrota a 10 o más «Frieza Soldiers» en la fase 1 en un solo intento en Z-Hard/.test(m('Defeat 10 or more Frieza Soldiers in Stage 1 of the Challenge Event "F" in a single attempt on Z-HARD! * This mission can be completed even if you lose a battle.').text));
check("Mission: unknown kinds stay in English", m("Use 3 Hercule items").text === null);

// Every saved event: advice and summaries work for every stage that has data.
const dir = new URL('../data/events/', import.meta.url);
const files = (await readdir(dir).catch(() => [])).filter((f) => /^\d+\.json$/.test(f));
let stages = 0, withData = 0, errors = 0, unknown = new Map();
for (const f of files) {
  const ev = JSON.parse(await readFile(new URL(f, dir), 'utf8'));
  for (const s of ev.stages) for (const d of s.diffs) {
    stages++;
    if (!d.battles?.length) continue;
    withData++;
    try {
      if (!EV.stageAdvice(d).length) throw new Error('no advice');
      EV.stageSummary(d);
      for (const e of EV.enemiesOf(d)) for (const k of e.skills) if (!EV.skillEs(k)) unknown.set(k, (unknown.get(k) || 0) + 1);
    } catch (err) { errors++; console.log(`  ${ev.id}/${d.id}: ${err.message}`); }
  }
  for (const x of ev.missions) EV.readMission(x);
}
console.log(`Events: ${files.length}, stages ${withData}/${stages} with data, ${unknown.size} boss skill texts without a Spanish version`);
check('every stage with data gets advice', files.length === 0 || errors === 0);

if (process.argv.includes('--unknown')) for (const [k, n] of [...unknown].sort((a, b) => b[1] - a[1])) console.log(`${n}\t${k}`);
if (fail) { console.log(`\n${fail} check(s) failed`); process.exit(1); }
console.log('\nAll checks passed');
