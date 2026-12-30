// Checks the team builder logic against the real card database.
// Run: node tests/teams-check.mjs
import { readFile } from 'node:fs/promises';
import { leaderClauses, coverage, teamMeets, autoFill as fill7, sharedLinks, rotation, optimizeOrder, suggestLeaders, sharedCategories, encodeTeam, decodeTeam } from '../js/teams.js';

const { cards } = JSON.parse(await readFile(new URL('../data/cards.json', import.meta.url), 'utf8'));
const byId = new Map(cards.map((c) => [c.page, c]));
let fail = 0;
const check = (label, ok) => { console.log(ok ? '  ok  ' : '  FAIL', label); if (!ok) fail++; };

// Category leader with an extra clause
const goku = byId.get('1034031'); // "Golden Fighters" or "Planet Namek Saga" Category … +220%
const gc = leaderClauses(goku);
console.log('Goku clauses:', JSON.stringify(gc.map(({ text, ...c }) => c)));
check('category leader', gc.length >= 1 && gc[0].categories.includes('Golden Fighters') && gc[0].pct === 220 && gc[0].ki === 3);
check('covers himself', coverage(goku, goku).covered && coverage(goku, goku).pct === 220);

// Type leader with class
const cooler = byId.get('1009091'); // Extreme PHY Type … ; Super PHY Type …
const cc = leaderClauses(cooler);
console.log('Cooler clauses:', JSON.stringify(cc.map(({ text, ...c }) => c)));
const ephy = cards.find((c) => c.cls === 'Extreme' && c.type === 'PHY' && c.page !== '1009091');
const sagl = cards.find((c) => c.cls === 'Super' && c.type === 'AGL');
check('type leader covers Extreme PHY', coverage(cooler, ephy).covered);
check('type leader skips Super AGL', !coverage(cooler, sagl).covered);

// Every LR/UR leader should be readable unless it isn't a team leader
const unread = cards.filter((c) => c.rarity !== 'SSR' && !leaderClauses(c).length);
console.log(`Leaders not read: ${unread.length}/${cards.filter((c) => c.rarity !== 'SSR').length}`);
unread.slice(0, 8).forEach((c) => console.log('   ', c.page, c.leader.base.replace(/<[^>]+>/g, '').slice(0, 120)));
check('almost all leaders read', unread.length < 40);

// Links, rotation, optimise
const team = ['1034031', '1034201', '1034071', '1034121', '1034091', '1034761', '1034031'].map((id) => byId.get(id));
check('shared links', sharedLinks(team[0], team[1]).length > 0);
const rot = rotation(team);
check('7 turns', rot.length === 7 && rot[2].units.join() === '6,0,1');
const opt = optimizeOrder(team);
console.log('rotation links:', rot.reduce((n, t) => n + t.links, 0), '-> optimised:', opt.score);
check('optimise never worse', opt.score >= rot.reduce((n, t) => n + t.links, 0));
check('leader & friend fixed', opt.order[0] === team[0] && opt.order[6] === team[6]);

const sug = suggestLeaders(team.slice(1, 6), cards, 5);
console.log('suggested leaders:', sug.map((s) => `${s.card.name} (${s.covered}/5, ${s.pct}%)`).join(' | '));
check('suggest leaders', sug.length > 0 && sug[0].covered >= 3);
check('shared categories', sharedCategories(team).length > 0);
check('share code round trip', decodeTeam(encodeTeam(['1034031', null, '1034201'])).join() === '1034031,,1034201,,,,');

// Assistant
const { recommend, autoFill, passiveCategoryChecks, supportLines, nameAllowed } = await import('../js/teams.js');
const partial = [goku, null, null, null, null, null, goku];
const rec = recommend(partial, cards, 5);
console.log('recommend:', rec.map((r) => `${r.card.name} (${r.lead.pct}%, ${r.links} links, ${r.cats} cats)`).join(' | '));
check('recommend covered units', rec.length === 5 && rec.every((r) => r.lead.covered));
const full = autoFill(partial, cards);
console.log('autoFill:', full.map((c) => c?.name).join(' / '));
check('autoFill fills 7', full.every(Boolean));
const own = full.slice(0, 6).map((c) => c.name);
check('autoFill respects name rule', new Set(own).size === own.length);
check('nameAllowed blocks dupes', !nameAllowed([goku, goku, null, null, null, null, null], 2, goku));
const fromUnits = autoFill([null, ...full.slice(1, 6), null], cards);
check('autoFill picks a leader', !!fromUnits[0]);
const known = new Set(cards.flatMap((c) => c.categories));
console.log('passive checks (Goku):', JSON.stringify(passiveCategoryChecks(full, goku, known)));
console.log('support (Goku):', supportLines(goku));
check('support lines', supportLines(goku).length > 0);


// Leaders that need a certain team ("when team includes Super & Extreme Classes / all five Types")
const rainbow = cards.find((c) => /All allies' Ki \+2, HP \+150% and ATK & DEF \+100% when team includes Super & Extreme Classes/.test(leaderClauses(c).map((x) => x.text).join('; ')) || /All allies' Ki \+2, HP \+150% and ATK & DEF \+100% when team includes Super & Extreme/.test(c.leader?.base || ''));
check('rainbow leader found', !!rainbow);
if (rainbow) {
  const rc = leaderClauses(rainbow);
  check('rainbow clauses carry their condition', rc[0].needs?.classes && rc.some((x) => x.extra && x.needs?.types5));
  check('ATK is read apart from HP', rc[0].atk === 100 && rc[0].pct === 150);
  const pick = (pred) => cards.filter((c) => !c.leader?.base?.includes('Super Attack to level up') && pred(c));
  const oneType = [rainbow, ...pick((c) => c.name !== rainbow.name && c.cls === rainbow.cls).filter((c, k, a) => a.findIndex((x) => x.name === c.name) === k).slice(0, 5), rainbow];
  check('condition fails on a one-class team', !teamMeets(rc[0].needs, oneType) && !coverage(rainbow, oneType[1], rc, oneType).covered);
  const mixed = [rainbow];
  for (const t of ['AGL', 'TEQ', 'INT', 'STR', 'PHY']) for (const cls of ['Super', 'Extreme']) {
    const c = cards.find((x) => x.type === t && x.cls === cls && !mixed.some((m) => m.name === x.name));
    if (c && mixed.length < 6) mixed.push(c);
  }
  mixed.push(rainbow);
  const types = new Set(mixed.map((c) => c.type)), classes = new Set(mixed.map((c) => c.cls));
  if (types.size === 5 && classes.size === 2) check('rainbow team gets the full boost', coverage(rainbow, mixed[1], rc, mixed).atk === 170 && coverage(rainbow, mixed[1], rc, mixed).ki === 3);
  check('half-built team still counts', coverage(rainbow, oneType[1], rc, [rainbow, oneType[1], null, null, null, null, null]).covered);
}
// Category team: the best leader of a category is a leader of that category, not a "rainbow" one
const ebf = cards.filter((c) => c.categories.includes('Earth-Bred Fighters') && !c.leader?.base?.includes('Super Attack to level up'));
const ebfLead = suggestLeaders(ebf, ebf, 1)[0]?.card;
check('category team leader names the category', leaderClauses(ebfLead).some((x) => x.categories.includes('Earth-Bred Fighters')));

process.exit(fail ? 1 : 0);
