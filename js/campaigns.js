// The big yearly campaigns of Dokkan Battle (Global, which since the 2023-2025 merge gets the same
// content as Japan at the same time) and when the next one should be.
//
// Dates come from the in-game news archive (DOKKAN.FYI, "Campaign" news) and the banners
// (DokkanStats) of 2025 and 2026, read on 2026-12-30. Bandai Namco doesn't publish a calendar:
// every window here is "what happened the last time", so the screens call them estimates until
// the game's own banners or news confirm them (see `campaignPlan`).

const DAY = 864e5;

/**
 * Each campaign: when it happened (`seen`, newest last, YYYY-MM-DD), the usual window for the next
 * one (`window`, MM-DD; `end` before `start` means it crosses New Year), how to spot it in banner
 * and news titles (`match`), and what it brings.
 */
export const CAMPAIGNS = [
  {
    id: 'anniversary', name: 'Aniversario', color: 'gold', big: true,
    nameFor: (year) => `${year - 2015}.º Aniversario`, // the game came out in Japan on 30 Jan 2015
    window: { start: '01-22', end: '03-05' },
    seen: [{ start: '2026-01-22', end: '2026-03-05', note: '11.º: cuenta atrás 22 ene, parte 1 el 29 ene, parte 2 el 14 feb' }],
    match: /\b\d+(?:st|nd|rd|th) Anniv/i,
    what: ['La campaña más grande del año, en dos partes (la segunda unas dos semanas después).', 'Nuevas LR y UR de aniversario, Dokkan Festival y Legendary Summon Carnival.',
      'Batalla especial difícil nueva, misiones con muchas piedras, login bonus y monedas de aniversario.', 'Desde diciembre hay misiones de «cuenta atrás» que dan piedras.'],
    tip: 'Es la mejor campaña para gastar piedras: guárdalas desde diciembre.',
  },
  {
    id: 'saiyan', name: 'Día de los Saiyan', color: 'orange',
    window: { start: '03-18', end: '04-01' },
    seen: [{ start: '2026-03-18', end: '2026-03-31' }],
    match: /Saiyan Day/i,
    what: ['Campaña corta centrada en los Saiyan, después del aniversario.', 'Suele traer un banner fuerte.'],
    tip: 'Gasta solo si sale una carta que te falte: el aniversario acaba de pasar.',
  },
  {
    id: 'goku-day', name: 'Día de Goku', color: 'orange',
    window: { start: '05-08', end: '05-31' },
    seen: [{ start: '2025-05-08', end: '2025-05-29' }, { start: '2026-05-21', end: '2026-05-31' }],
    match: /Goku Day|Gohan, Goku and Goten Day/i,
    what: ['Campaña de Goku, Gohan y Goten (el 9 de mayo es el Día de Goku en Japón).', 'Dokkan Festival de Goku y misiones.'],
    tip: 'Banner a menudo centrado en Goku: mira si sale alguno que quieras.',
  },
  {
    id: 'tdc', name: 'Transcendent Dokkan Campaign', short: 'TDC', color: 'red', big: true,
    window: { start: '06-27', end: '07-29' },
    seen: [{ start: '2025-08-29', end: '2025-10-15', note: 'en 2025 fue después de la GDC' }, { start: '2026-06-27', end: '2026-07-29', note: 'en 2026 pasó a antes de la GDC' }],
    match: /Transcendent (?:Dokkan )?Campaign|Transcendent Campaign/i,
    what: ['Una de las dos campañas grandes de mitad de año.', 'Dokkan Festival «Select Characters», Bola de Dragón de Porunga, ofertas de piedras de 77 horas.'],
    tip: 'Segunda campaña más fuerte de mitad de año: guarda piedras para la que más te interese, TDC o GDC.',
  },
  {
    id: 'gdc', name: 'Global Dokkan Campaign', short: 'GDC', color: 'blue', big: true,
    nameFor: (year) => `Global Dokkan Campaign ${year}`,
    window: { start: '08-22', end: '10-28' },
    seen: [{ start: '2025-06-24', end: '2025-08-15', note: 'cuenta atrás 24 jun, parte 1 el 7 jul, parte 2 el 23 jul' },
      { start: '2026-08-22', end: '2026-10-28', note: 'cuenta atrás 22 ago, campaña grande desde el 29 sep' }],
    match: /Global (?:Dokkan )?Campaign|Global Ticket|Global Dokkan Countdown|Worldwide/i,
    what: ['La campaña del aniversario de la versión Global (salió el 16 de julio de 2015); antes se llamaba «Worldwide Celebration».',
      'Global Dragon Stones por misiones (hasta 100 en 2025), login bonus con piedras y Global Coins, y Global Tickets para banners especiales.',
      'Nuevas LR, batalla especial y Friend Summon especial.'],
    tip: 'La otra campaña grande para gastar: además da tickets gratis, así que llega con piedras guardadas.',
  },
  {
    id: 'black-friday', name: 'Black Friday', color: 'purple',
    window: { start: '11-19', end: '12-03' },
    seen: [{ start: '2025-11-21', end: '2025-12-03' }, { start: '2026-11-19', end: '2026-12-03' }],
    match: /Black Friday/i,
    what: ['Dokkan Festival y Legendary Summon Carnival de Black Friday.', 'Las primeras 77 horas: haz 3 multis y la 4.ª es gratis.'],
    tip: 'Si vas a tirar, hazlo en las 77 primeras horas: una multi de cada cuatro es gratis.',
  },
  {
    id: 'divine-dragon', name: 'Divine Dragon Carnival', color: 'green',
    window: { start: '12-15', end: '12-28' },
    seen: [{ start: '2025-12-16', end: '2025-12-28' }, { start: '2026-12-15', end: '2026-12-28' }],
    match: /Divine Dragon Carnival/i,
    what: ['Carnaval de Navidad: probabilidad de SSR doble.', 'En 2026: 250 horas en las que 3 multis dan una gratis.'],
    tip: 'Buen momento para tirar en banners viejos que te interesen, pero el aniversario está cerca.',
  },
  {
    id: 'new-year', name: 'Año Nuevo', color: 'gold',
    nameFor: (year) => `Año Nuevo ${year}`, // named after the year it welcomes
    window: { start: '12-28', end: '01-21' },
    seen: [{ start: '2025-12-29', end: '2026-01-21' }, { start: '2026-12-28', end: '2027-01-21' }],
    match: /New Year/i,
    what: ['New Year Dokkan Festival y Legendary Summon Carnival, cofre del tesoro y concurso diario («Dokkan Quiz»).', 'Justo después empieza la cuenta atrás del aniversario.'],
    tip: 'El aniversario llega en unas semanas: si quieres sus cartas nuevas, no gastes aquí.',
  },
];

const ymd = (t) => new Date(t).toISOString().slice(0, 10);
/** The usual window of a campaign whose start falls in `year`: { start, end } as times (UTC). */
export function windowIn(c, year) {
  const start = Date.parse(`${year}-${c.window.start}T05:00:00Z`);
  const crosses = c.window.end < c.window.start;
  const end = Date.parse(`${crosses ? year + 1 : year}-${c.window.end}T04:59:59Z`);
  return { start, end };
}

/** Name of one occurrence ("12.º Aniversario", "Año Nuevo 2027"…). */
export function occurrenceName(c, start) {
  if (!c.nameFor) return c.name;
  const d = new Date(start);
  // A New Year campaign that starts on 28 Dec belongs to the next year.
  const year = c.id === 'new-year' && d.getUTCMonth() === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  return c.nameFor(year);
}

// News that only announces a campaign ("12th Anniv. Is Approaching!", "7 Days Until the Global Campaign!").
const ANNOUNCE = /Approaching|Incoming|Countdown|Coming Soon|Days? Until|Announcement|Is Near/i;

/**
 * Banners and news that belong to a campaign right now (the game's own data, so better than the
 * estimate): { start, end } when it has started, { announced: true } when the news only says it is
 * coming, or null. News only says when it started; the end comes from the banners or, without them,
 * from the usual length of the campaign.
 */
export function detect(c, { banners = [], news = [] }, now = Date.now()) {
  const hits = banners.filter((b) => b.start && b.end && Date.parse(b.end) > now - 3 * DAY && Date.parse(b.start) > now - 75 * DAY
    && c.match.test(`${b.name} ${b.desc || ''}`));
  const fresh = news.filter((n) => n.iso && Date.parse(n.iso) > now - 45 * DAY && Date.parse(n.iso) < now + DAY && c.match.test(n.title));
  const started = fresh.filter((n) => !ANNOUNCE.test(n.title));
  if (!hits.length && !started.length) return fresh.length ? { announced: true } : null;
  const start = Math.min(...hits.map((b) => Date.parse(b.start)), ...started.map((n) => Date.parse(n.iso)));
  const usual = windowIn(c, 2001); // length of the usual window
  const end = hits.length ? Math.max(...hits.map((b) => Date.parse(b.end))) : start + (usual.end - usual.start);
  return { start, end };
}

/**
 * The next occurrence of every campaign, soonest first:
 * [{ campaign, name, start, end, status, confirmed, daysTo, daysLeft }].
 * status: 'live' (on now, seen in the game's banners or news), 'estimate-live' (its usual window is now
 * but the data doesn't show it yet), 'soon' (announced in the news; dates still the usual window) or
 * 'estimate' (just the usual window). confirmed: true (seen running), 'announced' or false.
 */
export function campaignPlan(data = {}, now = Date.now()) {
  const year = new Date(now).getUTCFullYear();
  const out = [];
  for (const c of CAMPAIGNS) {
    const seen = detect(c, data, now);
    let start, end, confirmed = false;
    if (seen?.end > now) ({ start, end } = seen), confirmed = true;
    else {
      if (seen?.announced) confirmed = 'announced';
      // The next usual window that hasn't ended (and isn't the one the data just showed ending).
      for (const y of [year - 1, year, year + 1]) {
        const w = windowIn(c, y);
        if (w.end > now && !(seen?.start && Math.abs(w.start - seen.start) < 60 * DAY)) { ({ start, end } = w); break; }
      }
    }
    const status = start <= now ? (confirmed === true ? 'live' : 'estimate-live') : confirmed ? 'soon' : 'estimate';
    out.push({
      campaign: c, name: occurrenceName(c, start), start, end, status, confirmed,
      daysTo: Math.max(0, Math.ceil((start - now) / DAY)), daysLeft: Math.max(0, Math.ceil((end - now) / DAY)),
      startDay: ymd(start), endDay: ymd(end),
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The next big campaign that hasn't started yet (anniversary, TDC or GDC). */
export const nextBig = (plan) => plan.find((p) => p.campaign.big && p.status !== 'live' && p.status !== 'estimate-live') || null;
