// How strong a card really is, from its own numbers: max stats, what its passive gives (basic boosts,
// boosts per Ki Sphere, boosts that stack during the battle, damage reduction, guard, evasion,
// critical hits, extra attacks) and its super attack. Then, against one boss, roughly how much it
// hits for and how much it takes per hit, so a team for a hard stage can pick units that survive
// today's bosses instead of old ones with many links.
//
// It is an estimate: no Hidden Potential, items or links, and the game's formula is simplified.
// It is only used to compare cards with each other. Tests: tests/power-check.mjs
import { passiveSections } from './effects.js';

const top = (o) => (o ? o.seza || o.eza || o.base || '' : '');
const plain = (html = '') => html.replace(/<[^>]+>/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&').replace(/’/g, "'").replace(/\s+/g, ' ').trim();

const ORBS = 5; // Ki Spheres a unit usually gets in one turn
const CHANCE = { low: 0.2, medium: 0.35, high: 0.5, great: 0.7, huge: 0.85, rare: 0.15 };
// Super attack damage words → multiplier (rough, at max super attack level).
const SA_MULT = { low: 1.3, damage: 1.7, huge: 2.5, destructive: 2.5, extreme: 2.9, massive: 2.9, supreme: 4.3,
  immense: 5.05, colossal: 4.25, 'mega-colossal': 5.4, ultimate: 6.3, tremendous: 2.9 };
const BEATS = { AGL: 'STR', STR: 'PHY', PHY: 'INT', INT: 'TEQ', TEQ: 'AGL' };

// Lines about allies or enemies are not the card's own.
const others = /(?:enem(?:y|ies)|all(?:y|ies))'?s?\b|\ball (?:enemies|allies)\b|\bally\b/i;

/** How likely a passive section is to be on during a typical turn (0 to 1). */
function sectionWeight(head) {
  const h = head || '';
  if (!h || /^Basic effect/i.test(h)) return 1;
  if (/Entrance Animation|upon the character's entry/i.test(h)) return 0; // once, on entry
  if (/For every (?:Ki Sphere|attack|Super Attack)|each turn|every turn|with each/i.test(h)) return 1; // handled as stacking
  let m = /For (\d+) turns? from the (?:character's )?entry turn/i.exec(h);
  if (m) return +m[1] >= 99 ? 1 : +m[1] >= 7 ? 0.85 : +m[1] >= 4 ? 0.65 : 0.35;
  m = /Starting from the (\d+)/i.exec(h);
  if (m) return +m[1] <= 2 ? 0.8 : +m[1] <= 4 ? 0.6 : 0.4;
  if (/attacking with (\d+) or more Ki/i.test(h)) return 0.85;
  const slots = (h.match(/\b(?:1st|2nd|3rd)\b/g) || []).length;
  if (/As the .*attacker/i.test(h)) return Math.min(1, (slots || 1) / 3 + 0.1);
  if (/another .*ally (?:attacking|on the team)|in the same turn/i.test(h)) return 0.6;
  if (/When there is an? .*enemy/i.test(h)) return 0.4;
  if (/HP is \d+% or more/i.test(h)) return 0.55;
  if (/HP is \d+% or less/i.test(h)) return 0.35;
  if (/after|when (?:the character )?(?:evades|guards|receiv|deliver)/i.test(h)) return 0.45;
  return 0.5;
}

// "When attacking a Super Class enemy", "When facing an AGL Type enemy": on or off depending on the boss.
const bossCondition = (h) => {
  const cls = /(Super|Extreme) Class enem/i.exec(h)?.[1];
  const type = /\b(AGL|TEQ|INT|STR|PHY) Type enem/i.exec(h)?.[1];
  return cls || type ? { cls, type } : null;
};

// A line inside a section repeats during the battle (stacks) or counts per Ki Sphere.
const STACKS = /For every (?:attack|Super Attack|turn)|each turn|every turn|with each|whenever|every time|each time/i;

function emptyProfile() {
  return { atk: 0, def: 0, dr: 0, guard: 0, evade: 0, crit: 0, extra: 0, effAll: 0, ki: 0,
    stackAtk: 0, stackDef: 0, flatAtk: 0, flatDef: 0, cond: [] };
}

// Adds probability p to an "any of these" chance: 1 − (1 − a)(1 − p).
const orChance = (a, p) => 1 - (1 - a) * (1 - Math.max(0, Math.min(1, p)));

/** What one passive line gives, scaled by weight w (and by Ki Spheres or stacking where it says so). */
function readLine(P, line, w, { perOrb, stacking }) {
  if (others.test(line.replace(/chance of evading enemy's attack|enemy's attack/gi, '')) && !/^(?:Ki \+\d+ and )?(?:ATK|DEF)/.test(line)) return;
  if (/1 vez/.test(line)) return; // once per battle
  let lw = w;
  if (/when attacking with \d+ or more Ki/i.test(line)) lw *= 0.85;
  else if (/\bwhen\b|\bif\b|\bafter\b/i.test(line)) lw *= 0.6;
  const perOrbLine = perOrb || /per (?:Ki Sphere|.*Ki Sphere) obtained/i.test(line);
  const stackLine = stacking || /permanente/.test(line) && STACKS.test(line);
  const ki = /Ki \+(\d+)/.exec(line);
  if (ki && !perOrbLine) P.ki += +ki[1] * lw;
  // "ATK & DEF 177%▲", "Chance of evading enemy's attack 17%▲ (up to 77%)", "damage reduction rate 50%▲"
  const re = /(\d+)%\s*▲(?:\s*\(up to (\d+)%\))?/g;
  let m, from = 0;
  while ((m = re.exec(line))) {
    const label = line.slice(from, m.index);
    from = re.lastIndex;
    const x = +m[1], cap = m[2] ? +m[2] : 0;
    // Value in a typical turn: per Ki Sphere ×5, stacking ≈ reached half its cap (or ×3 without one).
    let v = x;
    if (perOrbLine) v = cap ? Math.min(cap, x * ORBS) : x * ORBS;
    if (stackLine) v = cap ? cap * 0.6 : x * 3;
    const isAtk = /\bATK\b/.test(label), isDef = /\bDEF\b/.test(label);
    if (stackLine && !perOrbLine) { if (isAtk) P.stackAtk += v * lw; if (isDef) P.stackDef += v * lw; }
    else { if (isAtk) P.atk += v * lw; if (isDef) P.def += v * lw; }
    if (/damage reduction/i.test(label)) P.dr = orChance(P.dr, (v / 100) * lw);
    if (/evading/i.test(label)) P.evade = orChance(P.evade, (v / 100) * lw);
    if (/critical/i.test(label)) P.crit = orChance(P.crit, (v / 100) * lw);
    if (/guard/i.test(label)) P.guard = orChance(P.guard, (v / 100) * lw);
  }
  // "An additional DEF 1000▲ per Ki Sphere obtained"
  const flat = /additional ((?:ATK|DEF)(?: & (?:ATK|DEF))?) ([\d,]+)\s*▲ per/i.exec(line);
  if (flat) { const n = +flat[2].replace(/,/g, '') * ORBS * lw; if (/ATK/.test(flat[1])) P.flatAtk += n; if (/DEF/.test(flat[1])) P.flatDef += n; }
  const reduce = /reduces damage received by (\d+)%/i.exec(line);
  if (reduce) P.dr = orChance(P.dr, (+reduce[1] / 100) * lw);
  const chance = (what) => {
    const c = new RegExp(`(low|medium|high|great|huge|rare) chance of (?:${what})`, 'i').exec(line);
    return c ? CHANCE[c[1].toLowerCase()] : new RegExp(`^(?:${what})`, 'i').test(line.replace(/^Ki \+\d+ and /, '')) ? 1 : 0;
  };
  if (/guard/i.test(line) && !/%/.test(line.split(/guard/i)[0].slice(-3))) P.guard = orChance(P.guard, chance('guarding all attacks|guards all attacks|guards? all attacks') * lw);
  if (/evading/i.test(line) && !/evading enemy's attack \d+%/i.test(line)) P.evade = orChance(P.evade, chance("evading enemy's attack") * lw);
  if (/critical hit/i.test(line) && !/critical hit[^%▲]*\d+%/i.test(line)) P.crit = orChance(P.crit, chance('performing a critical hit|performs a critical hit') * lw);
  if (/additional (?:Super )?Attack|additional attack/i.test(line)) {
    const c = /(low|medium|high|great|huge|rare) chance of launching/i.exec(line);
    P.extra += (c ? CHANCE[c[1].toLowerCase()] : 1) * (/additional attack that has/i.test(line) ? 0.75 : 1) * lw;
  }
  if (/effective against all types/i.test(line)) P.effAll = Math.max(P.effAll, lw);
}

/** The super attack the card usually launches: { mult, atkUp, defUp, stacksAtk, stacksDef, text }. */
function superOf(c, form) {
  const usa = top(form?.ultraSuperAttack || c.ultraSuperAttack), sa = top(form?.superAttack || c.superAttack);
  const text = plain(c.rarity === 'LR' && usa ? usa : sa);
  const word = /causes? (?:an? )?([\w-]+) damage/i.exec(text)?.[1]?.toLowerCase();
  // "Greatly raises ATK & DEF for 1 turn", "Massively raises ATK and raises DEF", "raises allies' ATK by 20%" (allies: not counted).
  let atkUp = 0, defUp = 0;
  for (const m of text.matchAll(/(greatly |massively |tremendously |hugely |)raises? (allies' |all allies' )?((?:ATK|DEF)(?: (?:&|and) (?:ATK|DEF))?)(?: by (\d+)%)?/gi)) {
    if (m[2]) continue;
    const adv = m[1].trim().toLowerCase();
    const v = m[4] ? +m[4] / 100 : adv === 'greatly' ? 0.5 : adv ? 1 : 0.3;
    if (/ATK/.test(m[3])) atkUp = Math.max(atkUp, v);
    if (/DEF/.test(m[3])) defUp = Math.max(defUp, v);
  }
  const lasting = !/for \d+ turns?|temporarily/i.test(text.split(/causes/i)[0] || '');
  return { mult: SA_MULT[word] || 2.9, atkUp, defUp, stacksAtk: atkUp && lasting, stacksDef: defUp && lasting, text };
}

const cache = new WeakMap();

/**
 * A card's numbers for a typical turn: { hp, atk, def, ki, atkPct, defPct, stackAtk, stackDef, dr, guard,
 * evade, crit, extra, effAll, sa, cond } (percents as 177 = +177%; chances 0..1). Transformations:
 * the strongest form. Cached per card object.
 */
export function profile(c) {
  let hit = cache.get(c);
  if (hit) return hit;
  const stats = { hp: c.stats?.hp?.[1] || c.stats?.hp?.[0] || 0, atk: c.stats?.atk?.[1] || c.stats?.atk?.[0] || 0, def: c.stats?.def?.[1] || c.stats?.def?.[0] || 0 };
  const byForm = new Map();
  for (const sec of passiveSections(c)) {
    const key = sec.form || '';
    if (!byForm.has(key)) byForm.set(key, emptyProfile());
    const P = byForm.get(key);
    const cond = bossCondition(sec.head);
    const target = cond ? emptyProfile() : P;
    const w = cond ? 1 : sectionWeight(sec.head);
    const perOrb = /For every Ki Sphere obtained|per Ki Sphere/i.test(sec.head);
    const typedOrb = /For every (?:AGL|TEQ|INT|STR|PHY|Rainbow) Ki Sphere/i.test(sec.head);
    const stacking = !perOrb && !typedOrb && STACKS.test(sec.head) && sec.lines.some((l) => /permanente|up to/.test(l));
    for (const line of sec.lines) readLine(target, line, typedOrb ? w * 0.4 : w, { perOrb: perOrb || typedOrb, stacking });
    if (cond) P.cond.push({ ...cond, fx: target });
  }
  if (!byForm.size) byForm.set('', emptyProfile());
  const forms = (c.forms || []);
  let best = null;
  for (const [key, P] of byForm) {
    const form = key ? forms.find((f) => (f.name || 'otra forma') === key) : null;
    const sa = superOf(c, form);
    if (sa.stacksAtk) P.stackAtk += sa.atkUp * 100 * 3;
    if (sa.stacksDef) P.stackDef += sa.defUp * 100 * 3;
    const out = { ...stats, rarity: c.rarity, type: c.type, cls: c.cls, ki: P.ki, atkPct: P.atk, defPct: P.def, stackAtk: P.stackAtk, stackDef: P.stackDef,
      flatAtk: P.flatAtk, flatDef: P.flatDef, dr: Math.min(0.8, P.dr), guard: P.guard, evade: Math.min(0.9, P.evade), crit: P.crit,
      extra: Math.min(3, P.extra), effAll: P.effAll, sa, cond: P.cond, form: key };
    const s = evaluate(out, REFERENCE).score;
    if (!best || s > best.s) best = { s, out };
  }
  cache.set(c, best.out);
  return best.out;
}

// A typical boss of today's hard stages, for comparing cards without a stage.
export const REFERENCE = { type: '', cls: '', atk: 600000, normal: 600000, superHit: 1500000, def: 10000, dr: 50, hits: 7, hp: 3e8,
  alwaysHit: false, critDef: 0, drVs: {}, dmgUp: 0 };

/** The boss numbers `evaluate` needs, from a stage's main enemy (events.js enemy objects). */
export function bossOf(enemies) {
  const list = (enemies || []).filter(Boolean);
  if (!list.length) return null;
  const maxHp = Math.max(...list.map((e) => e.hp || 0));
  const bosses = list.filter((e) => (e.hp || 0) >= maxHp / 20);
  const main = bosses.reduce((a, b) => ((b.supers?.[0]?.dmg || b.atk || 0) > (a.supers?.[0]?.dmg || a.atk || 0) ? b : a));
  const skills = bosses.flatMap((e) => e.skills || []);
  const pct = (re) => Math.max(0, ...skills.map((s) => +(re.exec(s)?.[1] || 0)));
  const [cls, type] = (main.type || '').split(' ');
  const drVs = {};
  for (const k of ['Super', 'Extreme']) drVs[k] = pct(new RegExp(`Reduces damage received from ${k} (?:Types|Class) \\(Damage Reduction (\\d+)%`, 'i'));
  return {
    type: type || '', cls: cls || '', atk: main.atk || 0, normal: main.normal || main.atk || 0,
    superHit: Math.max(0, ...bosses.flatMap((e) => (e.supers || []).map((s) => s.dmg || 0))) || (main.atk || 0) * 2.5,
    def: main.def || 0, dr: Math.max(0, ...bosses.map((e) => e.dr || 0)),
    hits: Math.max(1, ...bosses.map((e) => +(/(\d+)/.exec(e.attacks || '')?.[1] || 1))),
    hp: bosses.reduce((n, e) => n + (e.hp || 0) * (e.times || 1), 0),
    alwaysHit: skills.some((s) => /Disables Evasion|guaranteed to hit/i.test(s)),
    critDef: pct(/critical hit when (?:launching a Super Attack|attacking) \(-(\d+)% DEF\)/i) / 100,
    dmgUp: pct(/^Increases damage dealt to enemies \((\d+)%\)/i) / 100,
    drVs,
  };
}

const LEAD = 2.0; // +200% from each of leader and friend when the stage doesn't say otherwise

/**
 * One card against one boss: { dealt, taken, takenSuper, takenNormal, adv, score }.
 * dealt = damage per turn (super attack + extra attacks), taken = damage per boss hit on average
 * (a super attack weighs as two normal hits). `lead` = leader + friend boost (2 = +200% … total).
 * `links` = { atk, def } in % from the Link Skills active with its teammates (teams.js linkBonus).
 */
export function evaluate(P, boss = REFERENCE, lead = LEAD * 2, links = null) {
  // Conditions on the boss's class or type.
  let atkPct = P.atkPct, defPct = P.defPct, crit = P.crit, extra = P.extra, effAll = P.effAll, dr = P.dr, guard = P.guard;
  for (const c of P.cond) {
    const on = boss === REFERENCE ? 0.5 : (c.cls ? c.cls === boss.cls : true) && (c.type ? c.type === boss.type : true) ? 1 : 0;
    atkPct += c.fx.atk * on; defPct += c.fx.def * on; crit = orChance(crit, c.fx.crit * on); extra += c.fx.extra * on;
    effAll = Math.max(effAll, c.fx.effAll * on); dr = orChance(dr, c.fx.dr * on); guard = orChance(guard, c.fx.guard * on);
  }
  const kiMult = P.rarity === 'LR' ? 1.8 : P.rarity === 'UR' ? 1.5 : 1.3;
  const adv = boss.type && BEATS[P.type] === boss.type ? 1 : boss.type && BEATS[boss.type] === P.type ? -1 : 0;
  // Damage dealt (type advantage ×1.5, disadvantage ×0.9; "effective against all types" counts as advantage).
  const typeOut = adv > 0 || effAll >= 0.5 ? 1.5 : adv < 0 ? 0.9 : 1;
  const base = P.atk * (1 + lead) * (1 + (atkPct + P.stackAtk * 0.6) / 100) * (1 + (links?.atk || 0) / 100) * kiMult * P.sa.mult * (1 + P.sa.atkUp) + P.flatAtk;
  const bossDr = Math.min(0.95, (boss.dr + (boss.drVs?.[P.cls] || 0)) / 100);
  const hit = (mult) => Math.max(0, base * mult * (1 - bossDr) - boss.def);
  const perAttack = crit * hit(1.875 * 1.5) + (1 - crit) * hit(typeOut);
  const dealt = perAttack * (1 + extra);
  // Damage taken (type disadvantage ×1.5, advantage ×0.5; guard: ×0.5 and no disadvantage).
  const defStat = P.def * (1 + lead) * (1 + (defPct + P.stackDef * 0.6) / 100) * (1 + (links?.def || 0) / 100) * (1 + P.sa.defUp * 0.8) + P.flatDef;
  const typeIn = adv > 0 ? 0.5 : adv < 0 ? 1.5 : 1;
  const one = (raw) => {
    const r = raw * (1 + (boss.dmgUp || 0));
    const def = defStat * (1 - (boss.critDef || 0) * 0.5);
    const normal = Math.max(0, r * typeIn * (1 - dr) - def);
    const guarded = Math.max(0, r * Math.min(typeIn, 1) * 0.5 * (1 - dr) - def);
    const evade = boss.alwaysHit ? 0 : P.evade;
    return (1 - evade) * (guard * guarded + (1 - guard) * normal);
  };
  const takenSuper = one(boss.superHit), takenNormal = one(boss.normal || boss.atk);
  const taken = (takenSuper * 2 + takenNormal * Math.max(1, boss.hits - 1)) / (Math.max(1, boss.hits - 1) + 2);
  // 0..1 each: damage against a 1/20 of the boss's HP, and taken against a tenth of its super attack.
  const off = dealt / (dealt + Math.max(1, boss.hp / 20));
  const ref = boss.superHit * 0.1 + 1;
  const def = ref / (ref + taken);
  const wDef = defWeight(boss);
  return { dealt, taken, takenSuper, takenNormal, adv: adv > 0 || effAll >= 0.5 ? 1 : adv, defStat, dr, guard, score: (1 - wDef) * off + wDef * def };
}

/** How much surviving matters against this boss (0..1): more when it hits hard and often. */
export function defWeight(boss) {
  const hard = Math.max(boss.superHit || 0, boss.normal || 0);
  if (hard < 100000) return 0.2;
  let w = 0.55;
  if (boss.hits >= 7 || hard >= 1e6) w += 0.1;
  if (boss.dr >= 60 || boss.hp >= 1e9) w -= 0.1;
  return w;
}

/** A card's score (0..1) against a boss; without a boss, against a typical hard boss of today. */
export const power = (c, boss = REFERENCE, lead, links) => evaluate(profile(c), boss, lead, links).score;

/** Last time the card changed: its release, EZA or Super EZA (YYYY-MM-DD). */
export const lastUpdate = (c) => [c.released, c.dates?.glbEza, c.dates?.glbSeza].filter(Boolean).sort().pop() || '';

/**
 * Outdated: not released or awakened (EZA / Super EZA) in the last `years` years. Today's hard
 * bosses are made for newer units, so these only go in a team when there aren't enough others.
 */
export function isOutdated(c, now = Date.now(), years = 3) {
  const d = new Date(now);
  const cut = `${d.getUTCFullYear() - years}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return lastUpdate(c) < cut;
}

/** Short Spanish notes on why a card fares well or badly against this boss. */
export function notes(c, boss = REFERENCE) {
  const P = profile(c), e = evaluate(P, boss);
  const out = [];
  if (e.adv > 0) out.push('ventaja de tipo');
  else if (e.adv < 0) out.push('desventaja de tipo');
  if (e.dr >= 0.25) out.push(`reduce el daño ${Math.round(e.dr * 100)}%`);
  if (e.guard >= 0.45) out.push(e.guard >= 0.95 ? 'guardia' : 'suele hacer guardia');
  if (P.evade >= 0.3 && !boss.alwaysHit) out.push(`esquiva (${Math.round(P.evade * 100)}%)`);
  if (P.stackDef >= 100) out.push('acumula DEF');
  if (P.stackAtk >= 100) out.push('acumula ATK');
  if (P.extra >= 0.7) out.push('ataques adicionales');
  if (P.crit >= 0.5) out.push('críticos');
  return out;
}
