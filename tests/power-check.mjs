// Checks js/power.js (how strong a card is) and teams.js teamForBoss on the real data.
// Run: node tests/power-check.mjs
import { readFile, readdir } from 'node:fs/promises';
import * as P from '../js/power.js';
import * as T from '../js/teams.js';
import * as EV from '../js/events.js';

let fail = 0;
const check = (label, ok) => { console.log(ok ? '  ok  ' : '  FAIL', label); if (!ok) fail++; };
const { cards, links: fxMap } = JSON.parse(await readFile(new URL('../data/cards.json', import.meta.url), 'utf8'));
const all = cards.filter(T.isFighter);
const fighters = all.filter((c) => c.rarity !== 'SSR');

// Passive reading on made-up cards
const card = (passive, extra = {}) => ({ name: 'X', rarity: 'LR', type: 'AGL', cls: 'Super', stats: { hp: [0, 15000], atk: [0, 15000], def: [0, 8000] },
  passive: { base: passive }, superAttack: { base: 'Causes immense damage to enemy' }, ultraSuperAttack: null, forms: [], ...extra });
const basic = P.profile(card('<b>Basic effect(s)</b><br>- Ki +3 and ATK &amp; DEF 200%<span class="ic up">▲</span>'));
check('basic ATK & DEF read', basic.atkPct === 200 && basic.defPct === 200 && basic.ki === 3);
const orb = P.profile(card('<b>For every Ki Sphere obtained</b><br>- ATK &amp; DEF 50%<span class="ic up">▲</span>'));
check('per Ki Sphere counts several orbs', orb.atkPct >= 200);
const stack = P.profile(card('<b>For every attack received</b><br>- <span class="tag perm">permanente</span>DEF 20%<span class="ic up">▲</span> (up to 200%)'));
check('stacking DEF read', stack.stackDef > 50 && stack.defPct === 0);
const tank = P.profile(card('<b>Basic effect(s)</b><br>- Guards all attacks<br>- Damage reduction rate 40%<span class="ic up">▲</span>'));
check('guard and damage reduction read', tank.guard === 1 && Math.abs(tank.dr - 0.4) < 1e-9);
const entry = P.profile(card('<b>Activates the Entrance Animation upon the character&#39;s entry</b><br>- <span class="tag once">1 vez</span>DEF 1000%<span class="ic up">▲</span>'));
check('once-only entry boost ignored', entry.defPct === 0);
check('tank takes less than the plain card', P.evaluate(tank).taken < P.evaluate(P.profile(card(''))).taken);

// Outdated = not released or awakened in the last 3 years
const now = Date.parse('2026-12-31');
check('outdated by date', P.isOutdated({ released: '2022-05-01', dates: {} }, now) && !P.isOutdated({ released: '2019-01-01', dates: { glbSeza: '2025-03-01' } }, now));

// Real cards: newer cards are stronger on average, and the strongest aren't old unchanged units
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const yearMedian = (y) => median(fighters.filter((c) => c.released.startsWith(y) && !c.eza && !c.seza).map((c) => P.power(c)));
check('2026 units beat 2017 units without EZA', yearMedian('2026') > yearMedian('2017') * 1.5);
const top20 = [...fighters].sort((a, b) => P.power(b) - P.power(a)).slice(0, 20);
check('top 20 are recent or got an EZA/SEZA since 2024', top20.every((c) => [c.released, c.dates?.glbEza, c.dates?.glbSeza].some((d) => (d || '') >= '2024')));
check('every card gets a finite score', all.every((c) => Number.isFinite(P.power(c))));

// A real hard stage: a full team that follows the name rule, with type advantage over the boss
const dir = new URL('../data/events/', import.meta.url);
let stage = null;
for (const f of await readdir(dir)) {
  const ev = JSON.parse(await readFile(new URL(f, dir), 'utf8'));
  stage = EV.hardStages(ev).map((s) => s.diffs.at(-1)).find((d) => d.battles?.length);
  if (stage) break;
}
if (stage) {
  const boss = P.bossOf(EV.enemiesOf(stage));
  check('boss numbers read', boss.superHit > 0 && boss.hits >= 1 && boss.hp > 0);
  const t0 = performance.now();
  const r = T.teamForBoss(all, boss, { fxMap });
  console.log(`   ${Math.round(performance.now() - t0)} ms · ${boss.cls} ${boss.type} · ${r.team.map((c) => c?.name).join(' | ')}`);
  const own = r.team.slice(0, 6);
  check('full team', r.team.every(Boolean));
  check('no repeated names', new Set(own.map((c) => c.name)).size === 6);
  check('friend = leader', r.team[6] === r.team[0]);
  check('no outdated units when there are enough current ones', own.every((c) => !P.isOutdated(c)) && !r.usedOld);
  const avgLinks = own.reduce((n, c) => n + r.links.get(c).length, 0) / own.length;
  check(`units link with the team (${avgLinks.toFixed(1)} links each on average)`, avgLinks >= 3);
  check('mostly not at a type disadvantage', own.filter((c) => P.evaluate(P.profile(c), boss).adv < 0).length <= 2);
  const old = all.filter((c) => c.released < '2019' && !c.eza && !c.seza);
  const oldTeam = T.teamForBoss(old, boss, { fxMap });
  check('only-old pool still gives a team, and says so', oldTeam?.team.filter(Boolean).length === 7 && oldTeam.usedOld);
} else console.log('   (no hard stage with enemy data: stage checks skipped)');

process.exit(fail ? 1 : 0);
