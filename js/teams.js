// Team builder logic (no screen code): leader coverage, links, rotations, suggestions.
// A team is 7 card ids: [leader, unit 2, 3, 4, 5, 6, friend], plus a formation `order` that places
// them in 2 rotations (2 units each, always together) and 3 floaters (see "formation" below).

import { power, REFERENCE, isOutdated } from './power.js';
import { storageName } from './version.js';

export const SLOTS = 7;

/**
 * Cards that are items, not fighters: Elder Kai, Grand Kai, the Christmas cards… They have no
 * super attack or passive, and their "leader skill" text says what they do in Training
 * ("Guarantees Super Attack to level up by 1 in Training").
 */
export function trainingItem(card) {
  if (!card || card.superAttack?.base || card.passive?.base) return null;
  const text = (card.leader?.base || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/Super Attack to level up/i.test(text)) return null;
  const chance = +(/(\d+)% chance/i.exec(text)?.[1] || 100);
  const type = /\b(AGL|TEQ|INT|STR|PHY) Type character/i.exec(text)?.[1] || '';
  return { kind: 'sa-training', chance, type, text };
}
export const isFighter = (card) => !trainingItem(card);
export const SLOT_NAMES = ['Líder', 'Unidad 2', 'Unidad 3', 'Unidad 4', 'Unidad 5', 'Unidad 6', 'Amigo'];

const TYPES = ['AGL', 'TEQ', 'INT', 'STR', 'PHY'];
const plain = (html = '') => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

/** Leader Skill text at its highest awakening. */
export const leaderText = (card) => plain(card?.leader?.seza || card?.leader?.eza || card?.leader?.base || '');

/**
 * Reads a Leader Skill into clauses: [{ extra, all, categories, types, cls, ki, pct, text }].
 * `extra` clauses ("plus an additional … for characters who also belong to …") stack on top.
 */
const clauseCache = new WeakMap();
export function leaderClauses(card) {
  if (!card) return [];
  let c = clauseCache.get(card);
  if (!c) { c = readClauses(card); clauseCache.set(card, c); }
  return c;
}
function readClauses(card) {
  const text = leaderText(card);
  if (!text) return [];
  const parts = [];
  for (const piece of text.split(/;\s*(?:or\s+)?/)) {
    const [main, ...extras] = piece.split(/,?\s*plus an additional\s+/i);
    parts.push({ text: main, extra: false });
    extras.forEach((e) => parts.push({ text: e, extra: true }));
  }
  return parts.map(({ text: t, extra }) => {
    const categories = [...t.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const typeM = /\b(?:(Super|Extreme)\s+)?((?:AGL|TEQ|INT|STR|PHY)(?:\s*(?:,|&|and)\s*(?:AGL|TEQ|INT|STR|PHY))*)\s+Types?\b/.exec(t);
    const classM = /\b(Super|Extreme) (?:Class|Type allies)\b/.exec(t);
    // "All Types …", or a boost that names no group at all ("Ki +3 and ATK & DEF +30% when HP…").
    const noTarget = !categories.length && !typeM && !classM;
    const all = noTarget && (/\bAll Types\b|\ball allies\b/i.test(t) || /^(Ki \+|ATK|DEF|HP)/.test(t));
    const pcts = [...t.matchAll(/\+(\d+)%/g)].map((m) => +m[1]);
    // "when team includes Super & Extreme Classes / all five Types": only works with that team.
    const w = /when team includes (Super & Extreme Classes|all five (?:(Super|Extreme) )?Types)/i.exec(t);
    const needs = !w ? null : /Classes/i.test(w[1]) ? { classes: true } : { types5: true, cls: w[2] || '' };
    const atkM = /ATK(?: & DEF)? \+(\d+)%/.exec(t);
    return {
      extra,
      needs,
      all,
      categories,
      types: typeM ? typeM[2].match(/AGL|TEQ|INT|STR|PHY/g) : [],
      cls: typeM?.[1] || classM?.[1] || '',
      classOnly: !typeM && !!classM,
      ki: +(/Ki \+(\d+)/.exec(t)?.[1] || 0),
      pct: pcts.length ? Math.max(...pcts) : 0,
      // ATK is what decides damage: leaders are compared by it ("HP +200% and ATK & DEF +170%" = 170).
      atk: atkM ? +atkM[1] : (pcts.length ? Math.max(...pcts) : 0),
      text: t,
    };
  }).filter((c) => c.all || c.categories.length || c.types.length || c.classOnly);
}

function matches(clause, unit) {
  if (clause.all) return true;
  if (clause.categories.some((cat) => unit.categories.includes(cat))) return true;
  if (clause.types.length && clause.types.includes(unit.type) && (!clause.cls || clause.cls === unit.cls)) return true;
  if (clause.classOnly && clause.cls === unit.cls) return true;
  return false;
}

/**
 * Whether a team meets a leader clause's condition (see `needs` in leaderClauses).
 * Teams that are still being built (fewer than 7 cards) could still meet it, so they count as yes.
 */
export function teamMeets(needs, team) {
  if (!needs || !team) return true;
  const units = team.filter(Boolean);
  if (units.length < SLOTS) return true;
  if (needs.classes) return units.some((u) => u.cls === 'Super') && units.some((u) => u.cls === 'Extreme');
  const types = new Set(units.filter((u) => !needs.cls || u.cls === needs.cls).map((u) => u.type));
  return TYPES.every((t) => types.has(t));
}

/**
 * How much a leader boosts a unit: { covered, pct, atk, ki, cond, unmet }.
 * With `team`, clauses whose condition the full team doesn't meet give nothing (`unmet` lists them).
 * `cond` = part of the boost depends on how the team is made.
 */
export function coverage(leader, unit, clauses = leaderClauses(leader), team = null) {
  const none = { covered: false, pct: 0, atk: 0, ki: 0, cond: false, unmet: [] };
  if (!leader || !unit) return none;
  const unmet = [];
  const ok = (c) => { if (teamMeets(c.needs, team)) return true; unmet.push(c); return false; };
  let best = null;
  for (const c of clauses) if (!c.extra && matches(c, unit) && ok(c) && (!best || c.atk > best.atk || (c.atk === best.atk && c.pct > best.pct))) best = c;
  if (!best) return { ...none, unmet };
  const extras = clauses.filter((c) => c.extra && matches(c, unit) && ok(c));
  const sum = (k) => extras.reduce((n, c) => n + c[k], 0);
  return { covered: true, pct: best.pct + sum('pct'), atk: best.atk + sum('atk'), ki: best.ki + sum('ki'),
    cond: !!best.needs || extras.some((c) => c.needs), unmet };
}

/** Link Skills two units share. */
export function sharedLinks(a, b) {
  if (!a || !b) return [];
  const set = new Set(b.links);
  return a.links.filter((l) => set.has(l));
}

// ---------- formation: 2 rotations of 2 units + 3 floaters ----------
// As in the game: the two units of a rotation always attack together, and one of the three
// floaters joins them each turn. `order` maps the 7 positions to team slots (0 = leader, 6 = friend).

export const DEFAULT_ORDER = [0, 1, 2, 3, 4, 5, 6];
export const arrange = (team, order = DEFAULT_ORDER) => order.map((i) => team[i] || null);

/** ATK / DEF / Ki a Link Skill gives at level 10, from its text ("Ki +2 and ATK & DEF +5%"). */
export function linkEffect(text = '') {
  const fx = { atk: 0, def: 0, ki: 0 };
  for (const part of text.split(/;|,? and |, /)) {
    if (/enem/i.test(part)) continue;
    const ki = /Ki \+(\d+)/.exec(part);
    if (ki) fx.ki += +ki[1];
    const both = /ATK & DEF \+(\d+)%/.exec(part);
    if (both) { fx.atk += +both[1]; fx.def += +both[1]; continue; }
    const atk = /ATK \+(\d+)%/.exec(part);
    if (atk) fx.atk += +atk[1];
    const def = /DEF \+(\d+)%/.exec(part);
    if (def) fx.def += +def[1];
  }
  return fx;
}

/**
 * One turn with three units: picks who goes in the middle (linking with both sides) and returns
 * { line: [left, middle, right], active: Map(card -> [link names]), total }.
 */
export function trio(units) {
  const present = units.filter(Boolean);
  let best = null;
  for (const mid of present) {
    const sides = present.filter((u) => u !== mid);
    const active = new Map();
    const midLinks = new Set();
    for (const s of sides) {
      const shared = sharedLinks(mid, s);
      active.set(s, shared);
      shared.forEach((l) => midLinks.add(l));
    }
    active.set(mid, [...midLinks]);
    const total = [...active.values()].reduce((n, l) => n + l.length, 0);
    if (!best || total > best.total) best = { line: [sides[0] || null, mid, sides[1] || null], active, total };
  }
  return best || { line: [null, null, null], active: new Map(), total: 0 };
}

/** The 6 turn combinations (each rotation with each floater). */
export function combos(units) {
  const out = [];
  for (const [r, pair] of [[1, [units[0], units[1]]], [2, [units[2], units[3]]]]) {
    for (let f = 0; f < 3; f++) out.push({ rotation: r, floater: f + 1, ...trio([pair[0], pair[1], units[4 + f]]) });
  }
  return out;
}

export const formationScore = (units) => combos(units).reduce((n, c) => n + c.total, 0);

/** Best `order` for the team (most Link Skills active over all 6 turn combinations). */
export function optimizeFormation(team, order = DEFAULT_ORDER) {
  let best = { score: formationScore(arrange(team, order)), order: [...order] };
  const idx = [...DEFAULT_ORDER];
  const permute = (k) => {
    if (k === idx.length) {
      // Skip mirror images: swapping the two units of a rotation or reordering floaters changes nothing.
      if (idx[0] > idx[1] || idx[2] > idx[3] || idx[4] > idx[5] || idx[5] > idx[6]) return;
      const score = formationScore(arrange(team, idx));
      if (score > best.score) best = { score, order: [...idx] };
      return;
    }
    for (let i = k; i < idx.length; i++) {
      [idx[k], idx[i]] = [idx[i], idx[k]];
      permute(k + 1);
      [idx[k], idx[i]] = [idx[i], idx[k]];
    }
  };
  permute(0);
  return best;
}

/** Sum of the effects of a unit's active links: { atk, def, ki }. */
export function linkTotals(names, fxMap) {
  const t = { atk: 0, def: 0, ki: 0 };
  for (const n of names) {
    const fx = linkEffect(fxMap?.[n] || '');
    t.atk += fx.atk; t.def += fx.def; t.ki += fx.ki;
  }
  return t;
}

/**
 * Per-unit numbers shown under each card: links active with its rotation partner (always
 * together) plus the floater that links best with them; floaters use their best rotation.
 */
export function unitLinkView(units, fxMap) {
  const all = combos(units);
  return units.map((u, pos) => {
    if (!u) return null;
    const mine = all.filter((c) => [...c.active.keys()].includes(u));
    let best = { names: [] };
    for (const c of mine) { const names = c.active.get(u) || []; if (names.length > best.names.length) best = { names }; }
    return { names: best.names, ...linkTotals(best.names, fxMap) };
  });
}

// ---------- team summary ----------

/** Every Link Skill on the team: shared ones (2+ units) and unused ones (1 unit). */
export function teamLinks(team) {
  const map = new Map();
  for (const u of team) if (u) for (const l of u.links) { if (!map.has(l)) map.set(l, []); if (!map.get(l).includes(u)) map.get(l).push(u); }
  const list = [...map].map(([name, units]) => ({ name, units, count: units.length }));
  return {
    shared: list.filter((l) => l.count >= 2).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    unused: list.filter((l) => l.count === 1).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Leader numbers: total boost over the 7 units, minimum and average. */
export function leaderStats(leader, team) {
  if (!leader) return null;
  const clauses = leaderClauses(leader);
  const vals = team.filter(Boolean).map((u) => coverage(leader, u, clauses, team).pct);
  if (!vals.length) return { total: 0, min: 0, avg: 0 };
  return { total: vals.reduce((a, b) => a + b, 0), min: Math.min(...vals), avg: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) };
}

/**
 * Synergy score 0-100 and its parts (each 0-100):
 * leader coverage, link quality, passive conditions, support and unit rating (tier list).
 */
export function synergy(team, units, { known = new Set(), tierOf = () => null } = {}) {
  const members = team.filter(Boolean);
  if (!members.length) return null;
  const leader = team[0], friend = team[SLOTS - 1];
  const lc = leader ? leaderClauses(leader) : null, fc = friend ? leaderClauses(friend) : null;
  const cov = members.reduce((n, u) => n + (lc && coverage(leader, u, lc, team).covered ? 0.5 : 0) + (fc && coverage(friend, u, fc, team).covered ? 0.5 : 0), 0) / members.length;

  // Links: share of each unit's Link Skills that are active, averaged over all turn combinations.
  let ratio = 0, samples = 0;
  for (const c of combos(units)) for (const [u, names] of c.active) { if (u.links.length) { ratio += names.length / u.links.length; samples++; } }
  const links = samples ? Math.min(1, (ratio / samples) / 0.75) : 0; // 75% of links active counts as perfect

  let asked = 0, met = 0;
  for (const u of members) for (const chk of passiveCategoryChecks(team, u, known)) { asked++; if (chk.allies) met++; }
  const passive = asked ? met / asked : 1;

  const supporters = members.filter((u) => supportLines(u).length).length;
  const support = Math.min(1, supporters / 3);

  const ratings = members.map((u) => tierOf(u)).map((r) => (r == null ? 0.45 : r));
  const rating = ratings.reduce((a, b) => a + b, 0) / ratings.length;

  const parts = { coverage: cov, links, passive, support, rating };
  const weights = { coverage: 0.3, links: 0.25, passive: 0.15, support: 0.1, rating: 0.2 };
  const total = Object.entries(weights).reduce((n, [k, w]) => n + parts[k] * w, 0);
  const pct = (x) => Math.round(x * 100);
  return { total: pct(total), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, pct(v)])) };
}

/** Counts by rarity and how many units have EZA / SEZA. */
export function teamMakeup(team) {
  const units = team.filter(Boolean);
  const rarity = {};
  for (const u of units) rarity[u.rarity] = (rarity[u.rarity] || 0) + 1;
  return { rarity, eza: units.filter((u) => u.eza || u.seza).length, seza: units.filter((u) => u.seza).length, count: units.length };
}

/** Categories shared by at least two units, most common first: [{ name, count }]. */
export function sharedCategories(units) {
  const count = new Map();
  for (const u of units) if (u) for (const c of u.categories) count.set(c, (count.get(c) || 0) + 1);
  return [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, n]) => ({ name, count: n }));
}

/** Best leaders for the units already in the team: [{ card, covered, pct }]. */
export function suggestLeaders(units, allCards, limit = 10) {
  const members = units.filter(Boolean);
  if (!members.length) return [];
  const out = [];
  for (const card of allCards) {
    if (card.rarity === 'SSR') continue;
    const clauses = leaderClauses(card);
    if (!clauses.length) continue;
    // A boost that needs a certain team (all five Types…) only counts half: the team may not have it.
    const sure = members.length <= SLOTS && members.length >= SLOTS - 1;
    let covered = 0, pct = 0, atk = 0;
    for (const u of members) {
      const cv = coverage(card, u, clauses, sure ? members : null);
      if (!cv.covered) continue;
      const half = cv.cond && !sure ? 0.5 : 1;
      covered++; pct += cv.pct; atk += cv.atk * half;
    }
    if (covered) out.push({ card, covered, pct, atk });
  }
  return out.sort((a, b) => b.covered - a.covered || b.atk - a.atk || b.pct - a.pct).slice(0, limit);
}

/**
 * Ranks candidates for an empty slot: units the leaders cover first, then by links shared
 * with the rest of the team. Returns a score function for sorting.
 */
export function candidateScorer(team) {
  const leader = team[0], friend = team[SLOTS - 1];
  const lc = leader ? leaderClauses(leader) : null;
  const fc = friend ? leaderClauses(friend) : null;
  const members = team.filter(Boolean);
  return (card) => {
    let s = 0;
    if (lc) { const c = coverage(leader, card, lc, team); if (c.covered) s += 1000 + c.pct; }
    if (fc && friend !== leader) { const c = coverage(friend, card, fc, team); if (c.covered) s += 500 + c.pct / 2; }
    for (const m of members) if (m.page !== card.page) s += sharedLinks(card, m).length * 10;
    return s;
  };
}

// ---------- the assistant ----------

/** Name rule of the game: your own 6 units can't share a name (the friend can). */
export function nameAllowed(team, slot, card) {
  if (slot === SLOTS - 1) return true;
  return !team.some((c, k) => c && k !== slot && k !== SLOTS - 1 && c.name === card.name);
}

/**
 * Why a card fits the team: { score, lead, friend, links, cats } — used to rank and to explain
 * recommendations ("+220% líder · 9 links · 5 categorías").
 */
export function fit(team, card, ctx = fitContext(team)) {
  const { leader, friend, lc, fc, leaderCats, wanted } = ctx;
  const lead = leader ? coverage(leader, card, lc, team) : null;
  const fr = friend ? coverage(friend, card, fc, team) : null;
  const members = ctx.members.filter((m) => m.page !== card.page);
  const links = members.reduce((n, m) => n + sharedLinks(card, m).length, 0);
  const cats = card.categories.filter((c) => leaderCats.has(c)).length;
  const helps = card.categories.filter((c) => wanted.has(c)).length;
  // How strong the card itself is (passive, stacking, damage reduction, stats… see power.js), against a
  // typical boss of today's hard events: up to ~500 points, more than links, so old units with many
  // links don't win over new ones; units not released or awakened in the last 3 years lose 300 more.
  const strength = power(card, ctx.boss);
  let score = links * 10 + cats * 15 + helps * 30 + Math.round(strength * 600) - (isOutdated(card) ? 300 : 0);
  if (lead?.covered) score += 1000 + lead.pct;
  if (fr?.covered && friend !== leader) score += 500 + fr.pct / 2;
  return { score, lead, friend: fr, links, cats, helps, strength };
}

/** What `fit` needs to know about the team, worked out once for all the candidates. */
export function fitContext(team, boss = REFERENCE) {
  const leader = team[0], friend = team[SLOTS - 1];
  const lc = leader ? leaderClauses(leader) : [], fc = friend ? leaderClauses(friend) : [];
  const members = team.filter(Boolean);
  // Categories the units' passives ask allies for ("…another "Planet Namek Saga" Category ally").
  const wanted = new Set(members.flatMap((m) => [...plain(m.passive?.seza || m.passive?.eza || m.passive?.base || '').matchAll(/"([^"]+)"/g)].map((x) => x[1])));
  return { leader, friend, lc, fc, members, wanted, boss, leaderCats: new Set([...lc, ...fc].flatMap((c) => c.categories)) };
}

/** Best cards to add next, best first: [{ card, ...fit }]. */
export function recommend(team, allCards, limit = 8, slot = team.findIndex((c, k) => !c && k > 0 && k < SLOTS - 1)) {
  if (slot < 0) return [];
  const taken = new Set(team.filter(Boolean).map((c) => c.page));
  const hasLeader = !!(team[0] || team[SLOTS - 1]);
  const out = [];
  const ctx = fitContext(team);
  for (const card of allCards) {
    if (taken.has(card.page) || !nameAllowed(team, slot, card)) continue;
    const f = fit(team, card, ctx);
    if (hasLeader && !f.lead?.covered && !f.friend?.covered) continue;
    out.push({ card, ...f });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * The leader with the biggest boost that doesn't depend on the team and that at least 5 other
 * characters can use (so a full team can be built); on a tie, the one that covers more, then the newest.
 */
export function strongestLeader(allCards) {
  const atkOf = (card) => Math.max(0, ...leaderClauses(card).filter((c) => !c.extra && !c.needs && (c.categories.length || c.types.length)).map((c) => c.atk));
  const ranked = allCards.filter((c) => c.rarity !== 'SSR' && isFighter(c)).map((card) => ({ card, atk: atkOf(card) }))
    .filter((x) => x.atk > 0).sort((a, b) => b.atk - a.atk);
  let best = null;
  for (const x of ranked) {
    if (best && x.atk < best.atk) break;
    const clauses = leaderClauses(x.card);
    const names = new Set(allCards.filter((u) => u.name !== x.card.name && isFighter(u) && coverage(x.card, u, clauses).atk >= x.atk).map((u) => u.name));
    if (names.size < SLOTS - 2) continue;
    const better = !best || names.size > best.n || (names.size === best.n && (x.card.released || '') > (best.card.released || ''));
    if (better) best = { ...x, n: names.size };
  }
  return best?.card || null;
}

/**
 * What a unit's Link Skills give it in this team: the links it shares with its two best partners
 * (in a turn a unit stands next to two others; the formation puts the best ones together).
 * { atk, def, names }. Without the link texts (`fxMap` empty) each link counts as ATK +10%.
 */
export function linkBonus(unit, mates, fxMap = null) {
  const best = mates.filter((m) => m && m !== unit).map((m) => sharedLinks(unit, m)).sort((a, b) => b.length - a.length).slice(0, 2);
  const names = [...new Set(best.flat())];
  if (!fxMap || !Object.keys(fxMap).length) return { atk: names.length * 10, def: 0, names };
  const t = linkTotals(names, fxMap);
  return { atk: t.atk, def: t.def, names };
}

/**
 * The best team against one boss (power.js `bossOf`), from `pool` (your cards or all of them).
 * Tries the leaders of the pool; for each one, adds units one by one, choosing each time the one that
 * adds most: its own strength against this boss (with the boost that leader really gives it) plus
 * what its Link Skills add to it and to the units already in. Friend = a copy of the leader.
 * Names can't repeat. Outdated units (power.js isOutdated) are left out while there are enough others.
 * Returns { team: [7 cards or null], leader, scores, boosts, links: Map(card → link names), total, usedOld } or null.
 */
export function teamForBoss(pool, boss, { leaders = 30, fxMap = null, now = Date.now() } = {}) {
  const fighters = pool.filter(isFighter);
  if (!fighters.length) return null;
  const fresh = fighters.filter((c) => !isOutdated(c, now));
  const units = new Set(fresh.map((c) => c.name)).size >= SLOTS - 1 ? fresh : fighters;
  const base = new Map(units.map((c) => [c, power(c, boss)]));
  const atkOf = (card) => Math.max(0, ...leaderClauses(card).filter((c) => !c.extra && !c.needs).map((c) => c.atk));
  // Candidate leaders: the strongest leader skills and the strongest units that have one.
  const withLead = units.filter((c) => leaderClauses(c).length);
  const byLead = [...withLead].sort((a, b) => atkOf(b) - atkOf(a) || base.get(b) - base.get(a)).slice(0, leaders);
  const byPower = [...withLead].sort((a, b) => base.get(b) - base.get(a)).slice(0, leaders / 2);
  let best = null;
  for (const L of new Set([...byLead, ...byPower])) {
    const clauses = leaderClauses(L);
    const boosts = new Map();
    const boost = (u) => { if (!boosts.has(u)) boosts.set(u, (2 * coverage(L, u, clauses).atk) / 100); return boosts.get(u); }; // leader + friend
    // The 30 strongest units with this leader (links can't lift a much weaker one into the team).
    const short = units.filter((u) => u !== L && u.name !== L.name).map((u) => [u, power(u, boss, boost(u))])
      .sort((a, b) => b[1] - a[1]).slice(0, 30).map(([u]) => u);
    const team = [L, L]; // leader and friend
    const names = new Set([L.name]);
    const scoreOf = (u, mates) => power(u, boss, boost(u), linkBonus(u, mates, fxMap));
    while (team.length < SLOTS) {
      let pick = null;
      const inTeam = [...new Set(team)];
      const before = inTeam.map((m) => scoreOf(m, team));
      for (const u of short) {
        if (names.has(u.name)) continue;
        const mates = [...team, u];
        // Its own score plus what it adds to the units already in (a new link only helps those it links with).
        let gain = scoreOf(u, mates);
        inTeam.forEach((m, k) => { if (sharedLinks(u, m).length) gain += (scoreOf(m, mates) - before[k]) * (m === L ? 2 : 1); });
        if (!pick || gain > pick.gain) pick = { u, gain };
      }
      if (!pick) break;
      team.push(pick.u); names.add(pick.u.name);
    }
    const final = [L, ...team.slice(2), ...Array(SLOTS - team.length).fill(null), L];
    const scores = new Map(), links = new Map();
    for (const u of new Set(final.filter(Boolean))) {
      const lb = linkBonus(u, final, fxMap);
      links.set(u, lb.names);
      scores.set(u, power(u, boss, boost(u), lb));
    }
    const total = final.reduce((n, u) => n + (u ? scores.get(u) : 0), 0);
    if (!best || total > best.total) best = { team: final, leader: L, scores, boosts, links, total, usedOld: units === fighters && fighters.length > fresh.length };
  }
  return best;
}

/** Fills every empty slot (best leader first if missing), then optimises the order. */
export function autoFill(team, allCards) {
  const t = [...team];
  if (!t[0]) {
    const members = t.slice(1, SLOTS - 1).filter(Boolean);
    // Empty team: start from the friend if there is one, or else from the strongest leader.
    t[0] = members.length ? suggestLeaders(members, allCards, 1)[0]?.card || null : t[SLOTS - 1] || strongestLeader(allCards);
  }
  if (!t[SLOTS - 1] && t[0]) t[SLOTS - 1] = t[0];
  for (let k = 1; k < SLOTS - 1; k++) {
    if (t[k]) continue;
    const [best] = recommend(t, allCards, 1, k);
    if (best) t[k] = best.card;
  }
  return t;
}

// ---------- passive conditions and support ----------

const plainLines = (html = '') => html.replace(/<span class="tag[^"]*">[^<]*<\/span>/g, '')
  .split(/<br>|<hr>/).map(plain).filter(Boolean);

/**
 * Categories a unit's Passive Skill asks allies for, and whether the team has them:
 * [{ name, allies }] where `allies` = how many other team members belong to it.
 */
export function passiveCategoryChecks(team, card, knownCategories) {
  const text = plain(card.passive?.seza || card.passive?.eza || card.passive?.base || '');
  const names = [...new Set([...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((n) => knownCategories.has(n)))];
  return names.map((name) => ({ name, allies: team.filter((m) => m && m.page !== card.page && m.categories.includes(name)).length }));
}

/** Lines of a unit's Passive Skill that boost allies ("Super Class allies' DEF 70%"). */
export function supportLines(card) {
  const html = card.passive?.seza || card.passive?.eza || card.passive?.base || '';
  return plainLines(html).map((l) => l.replace(/^- /, '')).filter((l) => /\ballies'|\ball allies\b|\bally\b.*\+/i.test(l) && !/^When|^For every|^Starting/i.test(l)).slice(0, 4);
}

/** Totals for the summary box. */
export function summary(team) {
  const units = team.filter(Boolean);
  const types = Object.fromEntries(TYPES.map((t) => [t, 0]));
  let cost = 0;
  for (const u of units) { cost += u.cost || 0; if (types[u.type] != null) types[u.type]++; }
  return { count: units.length, cost, types };
}

// ---------- saving / sharing ----------

const KEY = storageName('dokkandb-teams');

export function loadTeams() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function saveTeams(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
}
/** Team -> short text for a share link ("1034031.1032241.-.…"). */
export const encodeTeam = (ids) => ids.map((id) => id || '-').join('.');
export const decodeTeam = (s = '') => {
  const ids = s.split('.').slice(0, SLOTS).map((x) => (/^\d{7}$/.test(x) ? x : null));
  while (ids.length < SLOTS) ids.push(null);
  return ids;
};
