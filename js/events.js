// Hard events (Red Zone, Supreme Magnificent Battle, Super Battle Road…): reads the boss data that
// scripts/scrape-events.mjs saves in data/events/<id>.json and turns it into advice:
// what each boss does, what doesn't work against it and what kind of card helps.
// Tests: tests/events-check.mjs

// Type cycle: each type deals more damage to the next one and takes less from it.
const BEATS = { AGL: 'STR', STR: 'PHY', PHY: 'INT', INT: 'TEQ', TEQ: 'AGL' };
const BEATEN_BY = Object.fromEntries(Object.entries(BEATS).map(([a, b]) => [b, a]));
export const TYPE_NAMES = Object.keys(BEATS);

const IMMUNE = {
  'ATK down': ['bajar su ATK', 'enemy-atk'],
  'DEF down': ['bajar su DEF', 'enemy-def'],
  Stun: ['aturdir', 'stun'],
  Seal: ['sellar súper ataques', 'seal'],
  Reset: ['quitarle mejoras', ''],
};
export const immuneName = (s) => IMMUNE[s]?.[0] || s;

/** "Stage 4" -> 4 */
export const stageNo = (s) => +(/(\d+)/.exec(s || '')?.[1] || 0);
/** "Phase 1 of 2" -> "Forma 1 de 2" */
export const phaseName = (p) => (p || '').replace(/^Phase (\d+) of (\d+)$/i, 'Forma $1 de $2');
/** "Up to 8" -> 8 */
const upTo = (s) => +(/(\d+)/.exec(s || '')?.[1] || 0);
/** "Extreme STR" -> { cls: 'Extreme', type: 'STR' } */
export function bossType(t) {
  const m = /^(Super|Extreme)?\s*(AGL|TEQ|INT|STR|PHY)$/i.exec((t || '').trim());
  return m ? { cls: m[1] || '', type: m[2].toUpperCase() } : { cls: '', type: '' };
}

// ---------- Spanish versions of the most common texts ----------

const fmtInt = (s) => (+String(s).replace(/,/g, '')).toLocaleString('es-ES');
const ORB = { AGL: 'AGL', TEQ: 'TEQ', INT: 'INT', STR: 'STR', PHY: 'PHY', Rainbow: 'arcoíris' };
const CLS = { Super: 'Super', Extreme: 'Extremo' };
// Whole texts. In the boss's text "enemy" means your cards.
const SKILLS = [
  [/^Reduces damage received \(Damage Reduction \+?(\d+)%\)$/i, (m) => `Recibe un ${m[1]}% menos de daño`],
  [/^Reduces damage received from (Super|Extreme) Types \(Damage Reduction \+?(\d+)%\)$/i, (m) => `Recibe un ${m[2]}% menos de daño de las cartas ${CLS[m[1]]}`],
  [/^Damage reduction rate raised before receiving (\d+) attacks \(Damage Reduction \+?(\d+)%\)$/i, (m) => `Recibe un ${m[2]}% menos de daño hasta que le golpean ${m[1]} veces`],
  [/^Reduces damage below ([\d,]+) to 0$/i, (m) => `Anula cualquier golpe de menos de ${fmtInt(m[1])}`],
  [/^Disables Evasion and attacks guaranteed to hit$/i, () => 'Anula la esquiva: sus ataques siempre aciertan'],
  [/^Attacks guaranteed to hit$/i, () => 'Sus ataques siempre aciertan'],
  [/^Disables DEF Reduction$/i, () => 'No se le puede bajar la DEF'],
  [/^Recovers HP$/i, () => 'Recupera vida'],
  [/^Recovers (\d+)% HP(.*)$/i, (m) => `Recupera un ${m[1]}% de vida${cond(m[2]) ?? m[2]}`],
  [/^Increases damage dealt to enemies \((\d+)%\)$/i, (m) => `Hace un ${m[1]}% más de daño`],
  [/^(?:May evade|Evades) enemies' attacks \(including Super Attacks\)(.*?)(?: \((\d+)% Chance\))?$/i, (m) => `${m[2] ? 'Puede esquivar' : 'Esquiva'} tus ataques${cond(m[1]) ?? m[1]}${m[2] ? ` (${m[2]}% de probabilidad)` : ''}`],
  [/^Randomly changes all Ki Spheres$/i, () => 'Cambia todos los orbes al azar'],
  [/^Changes (\w+) Ki Spheres to (\w+) Ki Spheres$/i, (m) => `Cambia los orbes ${ORB[m[1]] || m[1]} a ${ORB[m[2]] || m[2]}`],
  [/^Locks character switching$/i, () => 'No deja cambiar de personaje'],
  [/^Deals (\d+)% of enemy's max HP as damage to the enemy every turn \(will not be KO'd due to receiving this damage\)$/i, (m) => `Cada turno te quita un ${m[1]}% de la vida máxima (eso solo no te derrota)`],
  [/^Enemy receives ([\d,]+) damage per (\w+) Ki Sphere obtained \(will not be KO'd due to receiving this damage\)$/i, (m) => `Te quita ${fmtInt(m[1])} de vida por cada orbe ${ORB[m[2]] || m[2]} que cojas (eso solo no te derrota)`],
  [/^Enemies' Ki ([+-]\d+)(?: \(will not become lower than 0\))?$/i, (m) => `Tus cartas tienen Ki ${m[1].replace('-', '−')}`],
  [/^Enemies' (ATK & DEF|ATK|DEF) ([+-]\d+%)$/i, (m) => `Tus cartas: ${m[1].replace('&', 'y')} ${m[2].replace('-', '−')}`],
  [/^Damage Reduction \+?(\d+)%$/i, (m) => `Recibe un ${m[1]}% menos de daño`],
  [/^Chance of sealing (\d+) enem(?:y|ies)'s? Super Attacks? \((\d+)% Chance\)$/i, (m) => `${m[2]}% de probabilidad de sellar el súper ataque de ${m[1]} de tus cartas`],
  [/^Limits damage dealt by (\w+) or below characters to a maximum of ([\d,]+)$/i, (m) => `Las cartas ${m[1]} o inferiores no le pueden quitar más de ${fmtInt(m[2])} por golpe`],
  [/^Seals (\d+) enem(?:y|ies)'s? Super Attacks?$/i, (m) => `Sella el súper ataque de ${m[1]} de tus cartas`],
  [/^Nullifies damage from Ki Blast Super Attacks(.*)$/i, (m) => `Anula el daño de los súper ataques de energía${(m[1] && (cond(m[1]) ?? m[1])) || ''}`],
  [/^Grants immunity to being stunned(.*)$/i, (m) => `No se le puede aturdir${cond(m[1]) ?? m[1]}`],
  [/^Performs a critical hit when (?:launching a Super Attack|attacking)(?: with a Super Attack)?(.*)$/i, (m) => `Hace golpe crítico ${/Super/i.test(m[0]) ? 'con su súper ataque' : 'al atacar'}${cond(m[1]) ?? m[1]}`],
  [/^(?:Medium|High|Low|Great) chance of performing a critical hit(?: when attacking)?(?: \((\d+)% Chance.*\))?$/i, (m) => `Puede hacer golpes críticos${m[1] ? ` (${m[1]}% de probabilidad)` : ''}`],
  [/^Greatly increases (ATK|DEF) \((?:ATK|DEF) \+(\d+)%\)$/i, (m) => `${m[1]} +${m[2]}%`],
];
// Conditions at the end of a skill (" with each turn passed (up to 150%)", " when HP is 50% or less"…).
const COND = [
  [/ within the turn/g, ' durante ese turno'],
  [/ with each turn passed/g, ' por cada turno que pasa'],
  [/ with each attack received/g, ' por cada ataque que recibe'],
  [/ with each attack performed/g, ' por cada ataque que hace'],
  [/ with each Super Attack performed/g, ' por cada súper ataque que hace'],
  [/ with each Super Attack received/g, ' por cada súper ataque que recibe'],
  [/ \(up to ([+-]?\d+)%\)/g, ' (hasta $1%)'],
  [/ \(no more than -(\d+)%\)/g, ' (hasta −$1%)'],
  [/ on the (\d+)(?:st|nd|rd|th) turn from the character's entry turn only/g, ' solo en su turno $1'],
  [/ on the (\d+)(?:st|nd|rd|th) turn from the character's entry turn/g, ' en su turno $1'],
  [/ for (\d+) turns? from the character's entry turn/g, ' durante $1 turnos desde que entra'],
  [/ starting from the (\d+)(?:st|nd|rd|th) turn/g, ' desde el turno $1'],
  [/ when HP is (\d+)% or less/g, ' con $1% de vida o menos'],
  [/ when HP is (\d+)% or more/g, ' con $1% de vida o más'],
  [/ when (.+?) is no longer present/g, ' cuando $1 ya no está'],
  [/ \(until it (?:receives an attack|attacks)\)/g, (x) => (/receives/.test(x) ? ' (hasta que recibe un ataque)' : ' (hasta que ataca)')],
  [/ \((-\d+)% DEF\)/g, ' ($1% DEF)'],
  [/ after receiving (\d+) attacks?/g, ' tras recibir $1 ataques'],
  [/ before receiving (\d+) attacks?/g, ' antes de recibir $1 ataques'],
  [/ when an? "([^"]+)" Category character is present/g, ' si hay una carta de «$1»'],
  [/ when a character whose name includes "([^"]+)"(?: or "([^"]+)")? is present/g, (x, a1, a2) => ` si está ${a2 ? `«${a1}» o «${a2}»` : `«${a1}»`}`],
  [/ when (\d+) or more allies are present/g, ' si tiene $1 aliados o más'],
  [/ \(will not become lower than 0\)/g, ''],
  [/ From (.+)$/g, ' (por $1)'],
];
const ENGLISH = /\b(?:the|with|when|from|each|turns?|enem(?:y|ies)|attacks?|received|performed|until|chance|for|and|or|of|is)\b/i;
function cond(rest) {
  let out = rest || '';
  for (const [re, to] of COND) out = out.replace(re, to);
  return ENGLISH.test(out.replace(/\(por [^)]*\)$/, '').replace(/cuando .+ ya no está/, '')) ? null : out;
}
// "ATK +20% with each turn passed (up to 100%)", "All allies' ATK & DEF +150% From Dende", "Damage reduction rate -3% …"
const STAT = /^(All allies' )?(Receives an additional )?(ATK & DEF|ATK|DEF|Damage reduction rate|Chance of performing a critical hit) ([+-]\d+%)(.*)$/i;
const STAT_ES = { 'ATK & DEF': 'ATK y DEF', ATK: 'ATK', DEF: 'DEF', 'damage reduction rate': 'Reducción de daño', 'chance of performing a critical hit': 'Probabilidad de crítico' };

/** Spanish version of a boss skill, or null when it's not one of the known texts. */
export function skillEs(s) {
  for (const [re, fn] of SKILLS) { const m = re.exec(s); if (m) return fn(m); }
  const m = STAT.exec(s);
  if (!m) return null;
  const rest = cond(m[5]);
  if (rest == null) return null;
  return `${m[1] ? 'Sus aliados: ' : ''}${m[2] ? 'Además, ' : ''}${STAT_ES[m[3]] || STAT_ES[m[3].toLowerCase()]} ${m[4].replace('-', '−')}${rest}`;
}

const BEHAVIOR = {
  Action: 'Acción', Limit: 'Límite', Chance: 'Probabilidad', 'Boss HP': 'Su vida',
  'Super Attack': 'Súper ataque', 'Normal attack': 'Ataque normal', 'No attack': 'No ataca',
  'All-Target Attack': 'Ataque a todo el equipo',
};
/** Translates a behavior table cell ("Up to 3 · 50% chance", "1 per turn", "After your slot 3 attacks"…). */
export function behaviorEs(s) {
  return String(s || '').split(' · ').map((p) => BEHAVIOR[p] || p
    .replace(/^Up to (\d+)$/i, 'Hasta $1')
    .replace(/^(\d+)% chance$/i, '$1% de probabilidad')
    .replace(/^(\d+) per turn$/i, '$1 por turno')
    .replace(/^Never$/i, 'Nunca')
    .replace(/^Always$/i, 'Siempre')
    .replace(/^After your slot (\d+) attacks$/i, 'Después de que ataque tu carta del puesto $1')
    .replace(/^(\d+)% ATK on target, (\d+)% on others$/i, '$1% de su ATK a la carta atacada y $2% a las demás')).join(' · ');
}

// ---------- missions ----------

const DIFF_ES = (d) => (/any difficulty/i.test(d) ? ' en cualquier dificultad' : ` en ${d.replace(/\bSUPER\b/i, 'Super').replace(/\bZ-HARD\b/i, 'Z-Hard').replace(/\bHARD\b/, 'Hard')}`);
// Where: "Stage 3", "Stages 1 to 5", "all stages", ""Vs. Cooler"", ""A", "B" and "C"".
function whereEs(w) {
  let m;
  if ((m = /^Stages (\d+) to (\d+)/i.exec(w))) return [`las fases ${m[1]} a ${m[2]}`, m[0]];
  if ((m = /^Stage (\d+)/i.exec(w))) return [`la fase ${m[1]}`, m[0]];
  if ((m = /^all stages/i.exec(w))) return ['todas las fases', m[0]];
  if ((m = /^the event/i.exec(w))) return ['el evento', m[0]];
  if ((m = /^"[^"]+"(?:(?:, | and )"[^"]+")*/.exec(w))) {
    const names = [...m[0].matchAll(/"([^"]+)"/g)].map((x) => `«${x[1]}»`);
    return [names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names[0], m[0]];
  }
  return ['el evento', ''];
}
// Conditions after the place: difficulty, team rules, turns…
const MODS = [
  [/ on (SUPER(?: \d+)?|Z-HARD|HARD|NORMAL|any difficulty)\b/i, (m) => DIFF_ES(m[1])],
  [/ once\b/i, () => ''],
  [/ with (at least )?(\d+) "([^"]+)" Category characters on your team/i, (m) => ` con ${m[1] ? 'al menos ' : ''}${m[2]} cartas de «${m[3]}»`],
  [/ with a team that includes (\d+) "([^"]+)" Category characters of (\d+) Types/i, (m) => ` con ${m[1]} cartas de «${m[2]}» de ${m[3]} tipos distintos`],
  [/ with an? (Super |Extreme )?AGL Type character, an? (?:Super |Extreme )?TEQ Type character, an? (?:Super |Extreme )?INT Type character, an? (?:Super |Extreme )?STR Type character and an? (?:Super |Extreme )?PHY Type character on your team/i,
    (m) => ` con una carta ${m[1] ? `${CLS[m[1].trim()]} ` : ''}de cada tipo (AGL, TEQ, INT, STR y PHY)`],
  [/ with "([^"]+)" on your team/i, (m) => ` con «${m[1]}» en el equipo`],
  [/ without using any Support Items/i, () => ' sin usar objetos de apoyo'],
  [/ within (\d+) turns?/i, (m) => ` en ${m[1]} turnos o menos`],
  [/ in a single attempt/i, () => ' en un solo intento'],
];
function modsEs(rest) {
  let out = '', r = rest;
  for (let guard = 0; r.trim() && guard < 12; guard++) {
    const hit = MODS.map(([re, fn]) => [re.exec(r), fn]).filter(([m]) => m && m.index === 0)[0];
    if (!hit) return null;
    out += hit[1](hit[0]);
    r = r.slice(hit[0][0].length);
  }
  return r.trim() ? null : out;
}

/**
 * What a mission asks for, from its English text:
 * { stage: number|null, category, count, atLeast, noItems, types, text (Spanish, or null if it's an unknown kind) }.
 */
export function readMission(m) {
  const raw = (m.desc || m.name || '').replace(/\s+/g, ' ').trim();
  const stage = +(/\bStage (\d+)\b/i.exec(raw)?.[1] || 0) || null;
  const cat = /with (at least )?(\d+) "([^"]+)" Category characters/i.exec(raw) || /includes (\d+) "([^"]+)" Category characters/i.exec(raw);
  const category = cat ? cat[3] || cat[2] : '';
  const noItems = /without using any Support Items/i.test(raw);
  const types = /Super AGL Type character, a Super TEQ/i.test(raw) ? 'Super' : /Extreme AGL Type character, an Extreme TEQ/i.test(raw) ? 'Extreme' : '';
  // Main sentence without the event's name and the footnotes ("* Friends do not count.").
  // (A "!" inside a quoted name, like "Furious Charge! Breaking the Siege", doesn't end the sentence.)
  const [head, ...tail] = raw.replace(/"[^"]*"/g, (q) => q.replace(/!/g, '\u0001')).split('!').map((x) => x.replace(/\u0001/g, '!'));
  const notes = tail.join('!');
  const d = head.replace(/ (?:of|in) the [\w -]*?Event "[^"]*"/i, '').replace(/\bthe [\w -]*?Event "[^"]*"/i, 'the event').trim();
  let text = null, mm;
  const clear = (w) => { const [es, src] = whereEs(w); const mods = modsEs(w.slice(src.length)); return mods == null ? null : `${es}${mods}`; };
  if ((mm = /^Clear (.+)$/i.exec(d))) { const c = clear(mm[1]); text = c && `Supera ${c}`; }
  else if ((mm = /^Defeat "([^"]+)" in Battle (\d+) of Stage (\d+)$/i.exec(d))) text = `Derrota a «${mm[1]}» en el combate ${mm[2]} de la fase ${mm[3]}`;
  else if ((mm = /^Defeat "([^"]+)"(?: once)? in Phase (\d+)(?: of Stage (\d+))?$/i.exec(d))) text = `Derrota a «${mm[1]}» en la parte ${mm[2]}${mm[3] ? ` de la fase ${mm[3]}` : ''}`;
  else if ((mm = /^Defeat (?:"([^"]+)"|(\d+) bosses) and clear (.+)$/i.exec(d))) { const c = clear(mm[3]); text = c && `Derrota a ${mm[1] ? `«${mm[1]}»` : `${mm[2]} jefes`} y supera ${c}`; }
  else if ((mm = /^Defeat (a total of )?(\d+) (or more )?(.+?)(?: in Stage (\d+))?((?: on [\w -]+| in a single attempt)*)$/i.exec(d))) {
    const mods = modsEs(mm[6] || '');
    text = mods == null ? null : `Derrota a ${mm[1] ? 'un total de ' : ''}${mm[2]}${mm[3] ? ' o más' : ''} «${mm[4]}»${mm[5] ? ` en la fase ${mm[5]}` : ''}${mods}`;
  } else if ((mm = /^Deal ([\d.]+) million or more damage to an enemy with a single attack((?: on [\w -]+)?)$/i.exec(d))) {
    text = `Haz ${mm[1].replace('.', ',')} millones de daño o más de un solo golpe${modsEs(mm[2]) ?? ''}`;
  } else if ((mm = /^Complete all the missions related to Stages? (\d+)(?: to (\d+))?$/i.exec(d))) text = `Completa todas las misiones de ${mm[2] ? `las fases ${mm[1]} a ${mm[2]}` : `la fase ${mm[1]}`}`;
  else if ((mm = /^Set the Burst Mode conditions to reach a score of (\d+) or higher and clear (.+)$/i.exec(d))) { const c = clear(mm[2]); text = c && `Elige condiciones del modo Burst que sumen ${mm[1]} puntos o más y supera ${c}`; }
  else if ((mm = /^Select the Burst Mode condition "([^"]+)" and clear (.+)$/i.exec(d))) { const c = clear(mm[2]); text = c && `Elige la condición «${mm[1]}» del modo Burst y supera ${c}`; }
  if (text) {
    if (/Super and Extreme Types included/i.test(notes)) text += ' (valen Super y Extremo)';
    if (/Friends do not count/i.test(notes)) text += ' (el amigo no cuenta)';
    if (/even if you do not clear|even if you lose/i.test(notes)) text += ' (cuenta aunque no lo superes)';
    if (/First clear only/i.test(notes)) text += ' (solo la primera vez)';
  }
  return { stage, category, count: cat ? +(cat[2] && cat[3] ? cat[2] : cat[1]) : 0, atLeast: !!(cat && cat[3] && cat[1]), noItems, types, text };
}

// ---------- the stage's bosses ----------

/**
 * Every distinct enemy of a stage difficulty, with how many times it appears (survival stages repeat them).
 * The same enemy in several waves counts once; its "Phase x of y" is then dropped.
 */
export function enemiesOf(diff) {
  const out = [];
  for (const battle of diff?.battles || []) for (const e of battle) {
    const same = out.find((x) => x.name === e.name && x.hp === e.hp && x.atk === e.atk);
    if (same) {
      same.times++;
      if (same.phase !== e.phase) same.phase = '';
      if (same.type !== e.type) same.type = ''; // the same soldier in every type
      for (const k of e.skills) if (!same.skills.includes(k)) same.skills = [...same.skills, k];
      if (!same.supers.length) same.supers = e.supers;
    }
    else out.push({ ...e, times: 1 });
  }
  return out;
}

/**
 * { forms, waves } of a stage: "Phase x of N" means N forms of one boss when there are N enemies in all,
 * or N waves of enemies when there are more (survival stages).
 */
export function phasesOf(diff) {
  let n = 0, count = 0;
  for (const battle of diff?.battles || []) for (const e of battle) { count++; n = Math.max(n, +(/of (\d+)/.exec(e.phase || '')?.[1] || 1)); }
  return count > n ? { forms: 1, waves: n > 1 ? n : 0 } : { forms: n, waves: 0 };
}

/** The strongest enemy of a stage difficulty (most HP), for the stage list. */
export function mainBoss(diff) {
  return enemiesOf(diff).reduce((a, b) => (!a || b.hp > a.hp ? b : a), null);
}

const big = (n) => (n >= 1e9 ? `${(n / 1e9).toLocaleString('es-ES', { maximumFractionDigits: 1 })} mil millones`
  : n >= 1e6 ? `${(n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} millones` : n.toLocaleString('es-ES'));
export { big };

/**
 * Advice for one stage difficulty: [{ kind: 'good'|'bad'|'info', text, fx: [effect ids to link] }].
 * Built only from the boss data: types, immunities, skills, damage reduction, attacks per turn, HP.
 */
export function stageAdvice(diff) {
  const list = enemiesOf(diff);
  if (!list.length) return [];
  const out = [];
  const add = (kind, text, fx = []) => out.push({ kind, text, fx });
  const bosses = list.filter((e) => e.hp >= Math.max(...list.map((x) => x.hp)) / 20); // ignore small fry
  const skills = bosses.flatMap((e) => e.skills);
  const has = (re) => skills.some((s) => re.test(s));

  // Types: the main boss's type decides who hits it hard and who gets hit hard.
  const types = [...new Set(bosses.map((e) => bossType(e.type).type).filter(Boolean))];
  if (types.length === 1) {
    const t = types[0];
    add('good', `Es de tipo <b>${t}</b>: las cartas <b>${BEATEN_BY[t]}</b> le hacen más daño y reciben menos de él.`);
    add('bad', `Evita las cartas <b>${BEATS[t]}</b>: él les pega más fuerte.`);
  } else if (types.length > 1) {
    add('info', `Hay rivales de varios tipos: ${types.map((t) => `<b>${t}</b> (le pegan más las ${BEATEN_BY[t]})`).join(', ')}. Mejor un equipo variado o que no dependa del tipo.`);
  }

  // Immunities: effects that don't work here.
  const immune = [...new Set(bosses.flatMap((e) => e.immune))];
  if (immune.length) {
    add('bad', `Es inmune a ${immune.map(immuneName).join(', ').replace(/, ([^,]*)$/, ' y $1')}: las cartas que se basan en eso aquí no sirven para eso.`,
      immune.map((s) => IMMUNE[s]?.[1]).filter(Boolean));
  }
  const hits = Math.max(...bosses.map((e) => upTo(e.attacks)));
  const bigSuper = Math.max(0, ...bosses.flatMap((e) => e.supers.map((s) => s.dmg)));
  const weak = Math.max(...bosses.flatMap((e) => [e.normal || 0, ...e.supers.map((x) => x.dmg)])) < 100000;
  if (!immune.includes('Stun') && hits >= 3 && !weak) add('good', 'Se le puede <b>aturdir</b>: así pasa un turno sin atacar.', ['stun']);
  if (!immune.includes('Seal') && bigSuper && !weak) add('good', 'Se le pueden <b>sellar los súper ataques</b>, que es lo que más pega.', ['seal']);

  // Evasion.
  if (has(/Disables Evasion|guaranteed to hit/i)) add('bad', 'Sus ataques <b>siempre aciertan</b>: esquivar no sirve aquí.', ['evade']);

  // Damage reduction: you need a lot of ATK.
  const dr = Math.max(...bosses.map((e) => e.dr || 0));
  if (dr >= 40) add('info', `Recibe un <b>${dr}% menos de daño</b>: hacen falta cartas con mucho ATK o que lo acumulen durante el combate.`, ['atk-stack']);

  // Many attacks per turn: you need to take hits well.
  if (hits >= 5) add('info', `Ataca <b>hasta ${hits} veces por turno</b>: hacen falta cartas que aguanten muchos golpes (reducción de daño, guardia o DEF que se acumula).`, ['dmg-red', 'guard', 'def-stack']);
  const bigHit = Math.max(bigSuper, ...bosses.map((e) => e.normal || 0));
  if (bigHit && bigHit < 100000) add('good', `Apenas hacen daño (como mucho ${big(bigHit)} por golpe): aquí lo que cuenta es derrotarlos rápido.`);
  else if (bigSuper) add('info', `Su súper ataque más fuerte pega <b>${big(bigSuper)}</b> antes de contar tu defensa.`);

  // Hits below a threshold do nothing / damage cap.
  const floor = Math.max(0, ...skills.map((x) => +(/^Reduces damage below ([\d,]+) to 0/i.exec(x)?.[1] || '0').replace(/,/g, '')));
  if (floor) add('bad', `<b>Anula los golpes de menos de ${big(floor)}</b>: las cartas que no peguen al menos eso no le hacen nada.`, ['atk-stack']);
  const cap = skills.map((x) => /^Limits damage dealt by (\w+) or below characters to a maximum of ([\d,]+)/i.exec(x)).find(Boolean);
  if (cap) add('info', `Las cartas ${cap[1]} o inferiores no le quitan más de <b>${big(+cap[2].replace(/,/g, ''))}</b> por golpe.`);
  // Less damage from one class: bring the other one.
  for (const [k, other] of [['Super', 'Extremo'], ['Extreme', 'Super']]) {
    if (has(new RegExp(`Reduces damage received from ${k} Types`, 'i'))) add('info', `Recibe menos daño de las cartas <b>${k === 'Super' ? 'Super' : 'Extremo'}</b>: mejor llevar cartas <b>${other}</b>.`);
  }
  if (has(/May evade|Evades enemies' attacks/i)) add('info', 'Puede <b>esquivar tus ataques</b>.');

  // Bosses that get stronger (or weaker) as the fight goes on.
  if (has(/^(?:ATK|DEF|ATK & DEF) \+\d+%.*with each (?:attack|Super Attack|Ki Blast Super Attack) received/i)) add('info', 'Se hace <b>más fuerte cada vez que le pegas</b>: mejor pocos golpes muy fuertes que muchos flojos.');
  if (has(/^(?:ATK|DEF|ATK & DEF) \+\d+%.*with each turn passed/i)) add('info', 'Se hace <b>más fuerte con cada turno</b>: intenta acabar rápido.');
  if (has(/^(?:ATK|DEF|ATK & DEF) \+\d+%.*with each (?:attack|Super Attack) performed/i)) add('info', 'Se hace <b>más fuerte cada vez que ataca</b>: cuanto antes caiga, mejor.');
  if (has(/^(?:DEF|ATK & DEF|Damage reduction rate) -\d+%.*with each (?:turn passed|attack received|Super Attack received)/i)) add('good', 'Su defensa <b>baja con los turnos o los golpes</b>: si aguantas, cada vez es más fácil hacerle daño.');
  if (has(/^(?:ATK|ATK & DEF) \+\d+%.*when HP is \d+% or less/i) || has(/^Receives an additional ATK.*when HP is/i)) add('info', 'Pega <b>más fuerte cuando le queda poca vida</b>: guarda tus mejores turnos para el final.');
  if (has(/counter/i)) add('info', '<b>Contraataca</b>: cada golpe tuyo puede costarte vida.');
  if (has(/^Recovers|revive/i)) add('info', '<b>Recupera vida</b>: hay que bajarle la vida rápido.');
  if (has(/^(?:Performs a critical hit|(?:Medium|High|Low|Great) chance of performing a critical hit)/i)) add('info', 'Puede hacer <b>golpes críticos</b>, que pegan más de lo normal.', ['dmg-red', 'guard']);

  // Things it does to your team.
  const drain = Math.max(0, ...skills.map((x) => +(/^Deals (\d+)% of enemy's max HP as damage to the enemy every turn/i.exec(x)?.[1] || 0)));
  if (drain) add('info', `Cada turno <b>te quita un ${drain}% de la vida</b> (eso solo no te derrota): ayudan las cartas que recuperan vida.`, ['heal']);
  const orbHurt = skills.map((x) => /^Enemy receives .* per (\w+) Ki Sphere obtained/i.exec(x)?.[1]).filter(Boolean);
  if (orbHurt.length) add('bad', `Coger orbes <b>${[...new Set(orbHurt)].join(', ')}</b> te hace daño: evítalos si puedes.`);
  const kiDown = Math.max(0, ...skills.map((x) => +(/^Enemies' Ki -(\d+)/i.exec(x)?.[1] || 0)));
  if (kiDown) add('info', `Tus cartas tienen <b>Ki −${kiDown}</b>: ayudan las que cambian orbes o dan Ki a sus aliados.`, ['orbs', 'support']);
  if (has(/changes? (?:all )?Ki Spheres/i)) add('info', '<b>Cambia los orbes</b> del tablero: no cuentes con tener siempre los de tu tipo.', ['orbs']);
  if (has(/^Seals \d+ enem|Chance of sealing/i)) add('info', 'Puede <b>sellar el súper ataque</b> de alguna de tus cartas.');
  if (has(/^Nullifies damage from Ki Blast Super Attacks/i)) add('bad', 'Anula el daño de los <b>súper ataques de energía</b> (Ki Blast) hasta que recibe otro ataque.');

  // Long fights.
  const { forms, waves } = phasesOf(diff);
  const hp = bosses.reduce((n, e) => n + e.hp * e.times, 0);
  if (forms > 1) add('info', `Tiene <b>${forms} formas</b>: al acabar con una aparece la siguiente con toda su vida.`);
  if (waves > 1) add('info', `Los rivales llegan en <b>${waves} oleadas</b>.`);
  if (hp >= 1e9) add('info', `En total tiene <b>${big(hp)} de vida</b>: es un combate largo. Ayudan las cartas que se hacen más fuertes con los turnos y las que recuperan vida.`, ['atk-stack', 'def-stack', 'heal']);
  if (list.length > 5 && list.some((e) => e.times > 3)) add('info', `Muchos rivales seguidos (${list.reduce((n, e) => n + e.times, 0)}): ayudan las cartas que atacan a todos los enemigos.`, ['aoe']);
  return out;
}

/** A short line for the stage list: "2 formas · hasta 8 ataques · −70% daño". */
export function stageSummary(diff) {
  const list = enemiesOf(diff);
  if (!list.length) return '';
  const { forms, waves } = phasesOf(diff);
  const hits = Math.max(...list.map((e) => upTo(e.attacks)));
  const dr = Math.max(...list.map((e) => e.dr || 0));
  const n = list.reduce((k, e) => k + e.times, 0);
  return [n > 1 && forms < n ? `${n} rivales` : '', forms > 1 ? `${forms} formas` : '', waves > 1 ? `${waves} oleadas` : '', hits ? `hasta ${hits} ataque${hits > 1 ? 's' : ''}` : '', dr ? `−${dr}% daño` : '']
    .filter(Boolean).join(' · ');
}

// ---------- which stages the guide shows ----------

/** Super 2, Super 3… (the guide leaves out Normal, Hard, Z-Hard and plain Super). Same rule as HARD in scripts/scrape-events.mjs. */
export const isHard = (diff) => /^Super ([2-9]|\d{2,})\b/i.test(diff?.diff || '');

/** The event's stages that have a Super 2+ difficulty, keeping only those difficulties, in stage order. */
export function hardStages(ev) {
  return (ev?.stages || [])
    .map((s) => ({ ...s, diffs: s.diffs.filter(isHard) }))
    .filter((s) => s.diffs.length)
    .sort((a, b) => stageNo(a.stage) - stageNo(b.stage));
}
