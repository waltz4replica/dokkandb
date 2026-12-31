// Screens and navigation. Each screen is a function in `views` that returns HTML,
// and can optionally return a `mount(el)` function to wire up interactions.
// To add a new feature: add a view, a route in ROUTES and (optionally) a tab in index.html.

import { store, loadLocal, sync, onChange, isSyncing, cardById, hasEventDetails, loadEvent } from './sync.js';
import { cardThumb } from './wiki.js';
import { APP_VERSION, CHANGELOG_URL, RELEASES_URL, CHANNEL, storageName, STABLE_URL, BETA_URL } from './version.js';
import * as T from './teams.js';
import * as FX from './effects.js';
import * as ADV from './advice.js';
import * as EV from './events.js';
import * as CP from './campaigns.js';
import * as PW from './power.js';

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const AUTO_SYNC_MIN = 30;

// ---------- helpers ----------

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}
function ago(iso) {
  if (!iso) return 'nunca';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'ahora mismo';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}
// Card art from DOKKAN.FYI's image server, with the wiki's copy as a backup.
const cardImg = (c) => c.image || cardThumb(c.id);
const thumbTag = (c, cls = 'thumb') => `<img class="${cls}" loading="lazy" alt="" src="${esc(cardImg(c))}" data-fallback="${esc(cardThumb(c.id))}">`;
const sourceUrl = (c) => c.source || `https://dokkan.fyi/characters/${c.page}`;

// Small rarity + type label over a card image (filled = Super, outlined = Extreme).
function rtTag(c) {
  if (!c?.rarity && !c?.type) return '';
  const t = (c.type || '').toLowerCase();
  return `<span class="rt">${c.rarity ? `<i class="r-${esc(c.rarity.toLowerCase())}">${esc(c.rarity)}</i>` : ''}${c.type ? `<i class="ty-${esc(t)}${c.cls === 'Extreme' ? ' ex' : ''}" title="${esc(`${c.cls || ''} ${c.type}`.trim())}">${esc(c.type)}</i>` : ''}</span>`;
}

function tile(c) {
  const isNew = c.firstSeen && Date.now() - Date.parse(c.firstSeen) < 7 * 864e5;
  return `<a class="tile k-${esc((c.type || '').toLowerCase())}${isOwned(c) ? ' is-own' : ''}" href="#/card/${enc(c.page)}" data-page="${esc(c.page)}">
    <span class="pic">${thumbTag(c)}${rtTag(c)}</span>
    ${isNew ? '<span class="flag">NUEVA</span>' : ''}
    ${c.seza ? '<span class="flag eza">SEZA</span>' : c.eza ? '<span class="flag eza">EZA</span>' : ''}
    ${T.trainingItem(c) ? '<span class="flag item">ENTRENAR</span>' : ''}
    <div class="nm">${isOwned(c) ? '<span class="own" title="La tienes">★</span> ' : isWished(c) ? '<span class="wish" title="La quieres">♥</span> ' : ''}${esc(c.name)}</div></a>`;
}

// Newest first (cards without a date yet go on top).
function byRelease(a, b) {
  return (b.released || '9999').localeCompare(a.released || '9999') || b.page.localeCompare(a.page);
}

// "1 carta" / "2 cartas": number and word, singular or plural.
const pl = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

let toastTimer;
function toast(msg) {
  let el = $('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.append(el); }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

// Phone share sheet when there is one; otherwise copy the link.
async function shareLink(title, url) {
  try {
    if (navigator.share) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast('Enlace copiado'); }
  } catch (err) {
    if (err?.name !== 'AbortError') toast('No se pudo compartir. Enlace: ' + url);
  }
}

// ---------- views ----------

const views = {};

views.home = () => {
  if (!store.cards.size) return firstRunView();
  const cards = [...store.cards.values()];
  // Newest release batch: every LR/UR from the last 3 release dates.
  const sorted = cards.filter((c) => c.rarity !== 'SSR').sort(byRelease);
  const dates = [...new Set(sorted.map((c) => c.released))].slice(0, 3);
  const latest = sorted.filter((c) => dates.includes(c.released)).slice(0, 15);
  const eza = cards.filter((c) => lastEza(c)).sort((a, b) => lastEza(b).localeCompare(lastEza(a))).slice(0, 12);
  const active = bannerList().filter((b) => bannerStatus(b) === 'live' && !isPermanent(b))
    .sort((a, b) => (a.end || '').localeCompare(b.end || '')).slice(0, 8);
  const news = (store.extra?.news?.items || []).slice(0, 3);
  const top = (store.extra?.tierlist?.tiers || []).flatMap((t) => t.units).slice(0, 6);
  return {
    title: '<span class="logo">Dokkan</span>DB',
    html: `
      <form id="home-search" role="search"><input class="search" type="search" id="hq" placeholder="Buscar una carta…" autocomplete="off" enterkeyhint="search" aria-label="Buscar una carta"></form>
      <div class="quick">
        <a href="#/cards" id="q-mine"><b>${owned.size}</b><span>Mis cartas</span></a>
        <a href="#/cards" id="q-wish2"><b>${wished.size}</b><span>Deseadas</span></a>
        <a href="#/teams"><b>${T.loadTeams().length}</b><span>Equipos</span></a>
      </div>
      ${active.length ? `<h2>Se puede invocar ahora <a href="#/banners">Todos</a></h2><div class="rail">${active.map(bannerCard).join('')}<a class="rail-more" href="#/banners?v=cal"><b>Calendario</b><span>Qué termina y qué viene</span></a></div>` : ''}
      ${campaignsHome()}
      ${wishHome()}
      <h2>Cartas nuevas <a href="#/cards">Todas</a></h2>
      ${groupByDate(latest, (c) => c.released, tile)}
      ${eza.length ? `<h2>Últimos EZA / SEZA</h2>${groupByDate(eza, lastEza, tile)}` : ''}
      ${top.length ? `<h2>Lo mejor de la tier list <a href="#/tierlist">Completa</a></h2><div class="grid">${top.map(tierTile).join('')}</div>` : ''}
      ${news.length ? `<h2>Noticias del juego <a href="#/events?tab=news">Todas</a></h2>${news.map(newsRow).join('')}` : ''}`,
    mount(el) {
      // Searching from the home screen opens Cards with that search.
      $('#home-search', el).addEventListener('submit', (e) => {
        e.preventDefault();
        const q = $('#hq', el).value.trim();
        if (!q) return;
        filters.q = q; filters.category = ''; filters.mine = false; filters.wish = false;
        addRecentSearch(q);
        saveFilters();
        location.hash = '#/cards';
      });
      $('#q-mine', el).addEventListener('click', () => { filters.mine = true; filters.wish = false; saveFilters(); });
      for (const id of ['#q-wish', '#q-wish2']) $(id, el)?.addEventListener('click', () => { filters.wish = true; filters.mine = false; saveFilters(); });
      mountStones(el);
    },
  };
};
const lastEza = (c) => [c.dates.glbSeza, c.dates.glbEza].filter(Boolean).sort().pop() || '';

// Renders items in a grid with a small date heading each time the date changes.
function groupByDate(items, dateOf, render) {
  let html = '', last = null;
  for (const it of items) {
    const d = dateOf(it) || '';
    if (d !== last) { html += `${last !== null ? '</div>' : ''}<div class="date-head">${d ? fmtDate(d) : 'Sin fecha'}</div><div class="grid">`; last = d; }
    html += render(it);
  }
  return html ? html + '</div>' : '';
}

// Tabs inside a section (Cartas: Todas / Tier list...). They replace the address, so Back leaves the section.
function subTabs(items, active) {
  return `<nav class="subtabs" aria-label="Apartados">${items.map(([href, label]) => `<a href="${href}"${href === active ? ' class="on" aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}
const cardTabs = (active) => subTabs([['#/cards', 'Todas'], ['#/tierlist', 'Tier list']], active);

function firstRunView() {
  return {
    title: '<span class="logo">Dokkan</span>DB',
    html: `<div class="box" style="margin-top:20px">
      <h2 style="margin-top:0">Bienvenido</h2>
      <p>La primera vez la app descarga toda la base de datos: unas 1.150 cartas LR, UR y SSR (datos sacados del juego) y los banners. Tarda menos de un minuto con Wi-Fi; después solo descarga lo nuevo.</p>
      <p class="muted small" id="sync-msg">${isSyncing() ? 'Descargando…' : 'Pulsa el botón para empezar.'}</p>
      ${isSyncing() ? '<div class="progress"><i></i></div>' : '<div class="btns"><button class="btn primary" id="start">Descargar datos</button></div>'}
    </div>`,
    mount(el) {
      $('#start', el)?.addEventListener('click', () => runSync({ full: true }));
    },
  };
}

// Filters live here so they survive moving between screens.
const filters = { q: '', rarity: new Set(), type: new Set(), cls: new Set(), eza: false, mine: false, wish: false, sort: 'new', category: '',
  cats: new Set(), fx: new Set(), orb: new Set(), moreOpen: false };
const advancedCount = () => filters.cats.size + filters.fx.size + filters.orb.size;
let listShown = 60; // cards the list had loaded, so coming back from a card lands in the same place

// The Cards filters are remembered between visits (on this phone only).
const FILTERS_KEY = storageName('cardFilters');
const SET_KEYS = ['rarity', 'type', 'cls', 'cats', 'fx', 'orb'];
function saveFilters() {
  try {
    const out = { q: filters.q, eza: filters.eza, mine: filters.mine, wish: filters.wish, sort: filters.sort, moreOpen: filters.moreOpen };
    for (const k of SET_KEYS) out[k] = [...filters[k]];
    localStorage.setItem(FILTERS_KEY, JSON.stringify(out));
  } catch { /* storage unavailable */ }
}
try {
  const saved = JSON.parse(localStorage.getItem(FILTERS_KEY) || 'null');
  if (saved) {
    for (const k of ['q', 'eza', 'mine', 'wish', 'sort', 'moreOpen']) if (k in saved) filters[k] = saved[k];
    for (const k of SET_KEYS) if (Array.isArray(saved[k])) filters[k] = new Set(saved[k]);
  }
} catch { /* ignore a damaged copy */ }

// "Mis cartas": the cards you own, marked from each card's page (on this phone only).
const OWNED_KEY = storageName('ownedCards');
let owned = new Set();
try { owned = new Set(JSON.parse(localStorage.getItem(OWNED_KEY) || '[]')); } catch { /* start empty */ }
const isOwned = (c) => !!c && owned.has(c.page);
function setOwned(page, on) {
  on ? owned.add(page) : owned.delete(page);
  try { localStorage.setItem(OWNED_KEY, JSON.stringify([...owned])); } catch { toast('No se pudo guardar en este móvil.'); }
}

// "Lista de deseos": cards you want, to see when a banner brings them (on this phone only).
const WISH_KEY = storageName('wishCards');
let wished = new Set();
try { wished = new Set(JSON.parse(localStorage.getItem(WISH_KEY) || '[]')); } catch { /* start empty */ }
const isWished = (c) => !!c && wished.has(c.page);
function setWished(page, on) {
  on ? wished.add(page) : wished.delete(page);
  try { localStorage.setItem(WISH_KEY, JSON.stringify([...wished])); } catch { toast('No se pudo guardar en este móvil.'); }
}
// The wished cards a banner can give (each card once, even if the banner lists it twice).
function wishedIn(b) {
  const seen = new Set();
  return b.cards.map((id) => cardById(id)).filter((c) => isWished(c) && !seen.has(c.page) && seen.add(c.page));
}
// Banners still worth planning for: running now (also permanent ones) or coming soon.
const openBanners = () => bannerList().filter((b) => bannerStatus(b) !== 'ended');

// Your Dragon Stones, to know how many summons you can do.
const DS_KEY = storageName('dragonStones');
const MULTI = 50, SINGLE = 5;
function readStones() { try { return Math.max(0, parseInt(localStorage.getItem(DS_KEY), 10) || 0); } catch { return 0; } }
function stonesText(n) {
  if (!n) return 'Escribe cuántas tienes para saber cuántas invocaciones puedes hacer.';
  const multis = Math.floor(n / MULTI), singles = Math.floor((n % MULTI) / SINGLE);
  const parts = [];
  if (multis) parts.push(`<b>${multis}</b> multi${multis > 1 ? 's' : ''}`);
  if (singles) parts.push(`<b>${singles}</b> individual${singles > 1 ? 'es' : ''}`);
  if (!parts.length) return `Te faltan <b>${SINGLE - n}</b> para una invocación individual (${SINGLE}).`;
  const rest = n % MULTI;
  return `Te da para ${parts.join(' y ')}.${rest ? ` Te faltan <b>${MULTI - rest}</b> para ${multis ? 'otra' : 'una'} multi.` : ''}`;
}
const stonesBox = () => `<div class="box ds-box"><label for="ds">💎 Tus Dragon Stones</label>
  <input id="ds" type="number" inputmode="numeric" min="0" max="99999" placeholder="0" value="${readStones() || ''}">
  <p class="small" id="ds-out">${stonesText(readStones())}</p>
  <p class="muted small">Multi = ${MULTI} piedras (10 cartas) · Individual = ${SINGLE} piedras.</p></div>`;
function mountStones(el) {
  const input = $('#ds', el);
  input?.addEventListener('input', () => {
    const n = Math.min(99999, Math.max(0, parseInt(input.value, 10) || 0));
    try { localStorage.setItem(DS_KEY, String(n)); } catch { /* storage unavailable */ }
    $('#ds-out', el).innerHTML = stonesText(n);
  });
}
// "Termina en 3 días", "Empieza mañana"...
function timeLeft(b, now = Date.now()) {
  const st = bannerStatus(b, now);
  if (isPermanent(b) || st === 'ended') return '';
  const ms = Date.parse(st === 'soon' ? b.start : b.end) - now;
  if (!(ms > 0)) return '';
  // Count calendar days, so "mañana" really means tomorrow on this phone's clock.
  const at = new Date(now + ms), today = new Date(now);
  const d = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 864e5);
  const hour = at.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  const when = d >= 2 ? `en ${d} días` : d === 1 ? `mañana a las ${hour}` : `hoy a las ${hour}`;
  return `${st === 'soon' ? 'Empieza' : 'Termina'} ${when}`;
}

// Home: where your wished cards can be summoned.
function wishHome() {
  if (!wished.size) return '';
  const rows = openBanners().map((b) => [b, wishedIn(b)]).filter(([, l]) => l.length)
    .sort(([a], [b]) => (bannerStatus(a) === 'soon') - (bannerStatus(b) === 'soon') || isPermanent(a) - isPermanent(b) || (a.end || '').localeCompare(b.end || ''));
  const inSome = new Set(rows.flatMap(([, l]) => l.map((c) => c.page)));
  const missing = [...wished].filter((p) => store.cards.has(p) && !inSome.has(p)).length;
  return `<h2>♥ Tus deseadas <a href="#/cards" id="q-wish">Ver lista</a></h2>
    ${rows.length ? rows.map(([b, l]) => wishRow(b, l)).join('') : '<div class="box small muted">Ahora mismo no sale ninguna de tus deseadas en un banner.</div>'}
    ${rows.length && missing ? `<p class="muted small">${missing} de tus deseadas no sale${missing > 1 ? 'n' : ''} en ningún banner abierto.</p>` : ''}
    ${stonesBox()}`;
}
function wishRow(b, list) {
  const [label, cls] = STATUS[bannerStatus(b)];
  const left = timeLeft(b);
  const soon = left.startsWith('Termina') && Date.parse(b.end) - Date.now() < 3 * 864e5;
  return `<a class="row wish-row" href="#/banner/${enc(b.id)}">
    <img class="banner-img" loading="lazy" alt="" src="${esc(b.image)}">
    <div class="info"><b>${esc(b.name)}</b>
      <span class="small"><span class="status ${cls}">${label}</span> <span class="${soon ? 'warn' : 'muted'}">${isPermanent(b) ? 'Permanente' : esc(left)}</span></span>
      <div class="minis">${list.slice(0, 6).map((c) => `<img loading="lazy" alt="" class="hl" title="${esc(c.name)}" src="${esc(cardImg(c))}">`).join('')}</div></div></a>`;
}

// ----- "Mejores compañeros": the cards that share the most Link Skills with a card -----
// The same card at other rarities (a UR that Dokkan-awakens into an LR, for example),
// joined through "awakensFrom". Returns every version, lowest rarity first, or [c] alone.
const RARITY_ORDER = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4, LR: 5 };
let versionsCache = { cards: null, size: 0, groups: new Map() };
function versionsOf(c) {
  if (versionsCache.cards !== store.cards || versionsCache.size !== store.cards.size) {
    const byKey = new Map();
    for (const d of store.cards.values()) { byKey.set(String(d.id), d); byKey.set(String(d.page), d); }
    const parent = new Map();
    const find = (p) => { while (parent.has(p) && parent.get(p) !== p) p = parent.get(p); return p; };
    for (const d of store.cards.values()) {
      for (const e of d.awakensFrom || []) {
        const o = byKey.get(String(e));
        if (!o || o === d) continue;
        for (const p of [d.page, o.page]) if (!parent.has(p)) parent.set(p, p);
        parent.set(find(d.page), find(o.page));
      }
    }
    const groups = new Map();
    for (const d of store.cards.values()) {
      if (!parent.has(d.page)) continue;
      const root = find(d.page);
      groups.set(root, [...(groups.get(root) || []), d]);
    }
    const byPage = new Map();
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => (RARITY_ORDER[a.rarity] ?? 9) - (RARITY_ORDER[b.rarity] ?? 9) || String(a.released || '').localeCompare(String(b.released || '')));
      for (const d of list) byPage.set(d.page, list);
    }
    versionsCache = { cards: store.cards, size: store.cards.size, groups: byPage };
  }
  return versionsCache.groups.get(c.page) || [c];
}
// Tabs on a card page to jump between its versions (SSR / UR / LR).
function versionTabs(c) {
  const list = versionsOf(c);
  if (list.length < 2) return '';
  const label = (d) => list.filter((x) => x.rarity === d.rarity).length > 1 ? `${d.rarity} · ${d.title}` : d.rarity;
  return `<div class="versions"><span class="muted small">Otras rarezas de esta carta</span>${subTabs(list.map((d) => [`#/card/${enc(d.page)}`, esc(label(d))]), `#/card/${enc(c.page)}`)}</div>`;
}

function bestMates(c, mineOnly = false, limit = 12) {
  const best = new Map(); // one version per character name
  const same = new Set(versionsOf(c).map((d) => d.page)); // the card itself at other rarities
  for (const d of store.cards.values()) {
    if (same.has(d.page) || d.page === c.page || d.name === c.name || !T.isFighter(d) || (mineOnly && !owned.has(d.page))) continue;
    const links = T.sharedLinks(c, d);
    if (links.length < 2) continue;
    const cats = d.categories.filter((k) => c.categories.includes(k)).length;
    const score = links.length * 100 + Math.min(cats, 8) * 4 + (d.rarity === 'LR' ? 6 : d.rarity === 'UR' ? 4 : 0)
      + (d.seza ? 4 : d.eza ? 2 : 0) + (d.released ? (+d.released.slice(0, 4) - 2015) / 4 : 0);
    const prev = best.get(d.name);
    if (!prev || score > prev.score) best.set(d.name, { card: d, links, cats, score });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
function matesGrid(c, mineOnly) {
  const list = bestMates(c, mineOnly);
  if (!list.length) return `<p class="muted small">${mineOnly ? 'Ninguna de tus cartas comparte 2 o más links con ella.' : 'Ninguna carta comparte 2 o más links con ella.'}</p>`;
  return `<div class="grid mates">${list.map((m) => tile(m.card).replace(/<\/a>$/,
    `<div class="mate-n" title="${esc(m.links.join(' · '))}"><b>${m.links.length}</b> links${m.cats ? ` · ${m.cats} cat.` : ''}</div></a>`)).join('')}</div>`;
}

let matesMine = false; // "Solo mis cartas" in Mejores compañeros

// ----- Compare: up to 3 cards side by side -----
const CMP_KEY = storageName('compareCards');
const CMP_MAX = 3;
let comparing = [];
try { comparing = JSON.parse(localStorage.getItem(CMP_KEY) || '[]').filter((p) => typeof p === 'string').slice(0, CMP_MAX); } catch { /* start empty */ }
function setComparing(list) {
  comparing = list.slice(-CMP_MAX);
  try { localStorage.setItem(CMP_KEY, JSON.stringify(comparing)); } catch { /* storage unavailable */ }
  paintCompareBar();
}
// Small floating button to open the comparison while you pick cards.
function paintCompareBar() {
  let bar = $('#cmp-bar');
  const n = comparing.filter((p) => store.cards.has(p)).length;
  const hide = !n || /^#\/compare/.test(location.hash);
  if (hide) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'cmp-bar';
    bar.addEventListener('click', (e) => { if (e.target.closest('[data-clear]')) setComparing([]); });
    document.body.append(bar);
  }
  bar.innerHTML = `<a href="#/compare">⚖ Comparar <b>${n}</b>/${CMP_MAX}</a><button data-clear aria-label="Vaciar comparación">✕</button>`;
}
function tierNameOf(c) {
  return (store.extra?.tierlist?.tiers || []).find((t) => t.units.some((u) => u.cardId === c.id || (c.awakensFrom || []).includes(u.cardId)))?.tier || '';
}

// Every category, most common first, for the category picker.
let categoryList = null;
function allCategories() {
  if (categoryList && categoryList.size === store.cards.size) return categoryList.list;
  const n = new Map();
  for (const c of store.cards.values()) for (const k of c.categories) n.set(k, (n.get(k) || 0) + 1);
  categoryList = { size: store.cards.size, list: [...n].sort((a, b) => a[0].localeCompare(b[0])) };
  return categoryList.list;
}

function advancedFiltersHtml() {
  const chip = (group, val, label, extra = '') => `<button class="chip ${extra} ${filters[group].has(val) ? 'on' : ''}" data-g="${group}" data-v="${esc(val)}">${label}</button>`;
  return `
    <div class="adv-sec"><b>Categorías</b> <span class="muted small">(la carta debe tenerlas todas)</span>
      <select id="cat-add"><option value="">+ Añadir categoría…</option>
        ${allCategories().filter(([k]) => !filters.cats.has(k)).map(([k, n]) => `<option value="${esc(k)}">${esc(k)} (${n})</option>`).join('')}
      </select>
      <div class="chips" id="cat-chips">${[...filters.cats].map((k) => `<button class="chip on" data-g="cats" data-v="${esc(k)}">${esc(k)} ✕</button>`).join('')}</div></div>
    ${FX.EFFECT_GROUPS.map(([title, list]) => `<div class="adv-sec"><b>${title}</b>
      <div class="chips">${list.map(([id, label]) => chip('fx', id, label)).join('')}</div></div>`).join('')}
    <div class="adv-sec"><b>Cambia orbes a</b>
      <div class="chips">${FX.ORB_TYPES.map((t) => chip('orb', t, FX.ORB_LABELS[t] || t, t === 'Rainbow' ? 'orb-rb' : 't-' + t.toLowerCase())).join('')}</div></div>
    <p class="muted small">Los efectos se leen del texto de la pasiva, los súper ataques y la habilidad activa (al nivel más alto: SEZA, EZA o base, y sus transformaciones).</p>
    ${advancedCount() ? '<div class="btns"><button class="btn" id="adv-clear">Quitar estos filtros</button></div>' : ''}`;
}

views.cards = (params) => {
  if (!store.cards.size) return firstRunView();
  if (params.get('category') != null) { filters.category = params.get('category'); filters.q = ''; }
  // From a card's "Qué hace" tags: show every card with that effect.
  if (params.get('fx') || params.get('orb')) {
    filters.fx = new Set(params.get('fx') ? [params.get('fx')] : []);
    filters.orb = new Set(params.get('orb') ? [params.get('orb')] : []);
    filters.cats.clear(); filters.q = ''; filters.moreOpen = true;
  }
  const chip = (group, val, label, extra = '') => `<button class="chip ${extra} ${filters[group].has(val) ? 'on' : ''}" data-g="${group}" data-v="${val}">${label}</button>`;
  return {
    title: 'Cartas',
    html: `${cardTabs('#/cards')}
      <input class="search" type="search" placeholder="Buscar por nombre, categoría, link…" value="${esc(filters.q)}" id="q" autocomplete="off" enterkeyhint="search">
      <div class="chips recent" id="recent"></div>
      <div class="chips">
        <button class="chip mine ${filters.mine ? 'on' : ''}" data-g="mine">★ Mis cartas</button>
        <button class="chip wish ${filters.wish ? 'on' : ''}" data-g="wish">♥ Deseadas</button>
        ${['LR', 'UR', 'SSR'].map((r) => chip('rarity', r, r)).join('')}
        ${['AGL', 'TEQ', 'INT', 'STR', 'PHY'].map((t) => chip('type', t, t, 't-' + t.toLowerCase())).join('')}
        ${chip('cls', 'Super', 'Super')}${chip('cls', 'Extreme', 'Extreme')}
        <button class="chip ${filters.eza ? 'on' : ''}" data-g="eza">EZA</button>
      </div>
      ${filters.category ? `<div class="chips"><button class="chip on" data-g="category">Categoría: ${esc(filters.category)} ✕</button></div>` : ''}
      <details class="adv" id="adv" ${filters.moreOpen ? 'open' : ''}>
        <summary>Más filtros: categorías y habilidades <span class="adv-n" id="adv-n">${advancedCount() || ''}</span></summary>
        <div id="adv-body">${advancedFiltersHtml()}</div>
      </details>
      <div class="toolbar"><span id="count"></span>
        <button class="btn small-btn mark-btn" id="mark" aria-pressed="false">☑ Marcar varias</button>
        <select id="sort">
          <option value="new">Más recientes</option>
          <option value="old">Más antiguas</option>
          <option value="atk">Mayor ATK</option>
          <option value="hp">Mayor HP</option>
          <option value="def">Mayor DEF</option>
          <option value="name">Nombre</option>
        </select></div>
      <div class="mark-bar" id="mark-bar" hidden><span id="mark-n"></span><button class="btn small-btn" id="mark-done">Hecho</button></div>
      <div class="grid" id="grid"></div><div class="sentinel" id="more"></div>`,
    mount(el) {
      $('#sort', el).value = filters.sort;
      const grid = $('#grid', el);
      // "Marcar varias": while on, tapping a card adds or removes its ★ instead of opening it.
      let marking = false, added = 0, removed = 0;
      const paintMarkBar = () => {
        $('#mark-n', el).innerHTML = added || removed
          ? `<b>${owned.size}</b> tuyas · ${[added && `+${added}`, removed && `−${removed}`].filter(Boolean).join(' ')}`
          : 'Toca las cartas que tienes';
      };
      const setMarking = (on) => {
        marking = on;
        grid.classList.toggle('marking', on);
        $('#mark-bar', el).hidden = !on;
        $('#mark', el).classList.toggle('on', on);
        $('#mark', el).setAttribute('aria-pressed', on);
        if (on) { added = removed = 0; paintMarkBar(); }
        else if (added || removed) toast(`Mis cartas: ${owned.size}${added ? ` · ${added} añadidas` : ''}${removed ? ` · ${removed} quitadas` : ''}`);
      };
      $('#mark', el).addEventListener('click', () => setMarking(!marking));
      $('#mark-done', el).addEventListener('click', () => setMarking(false));
      grid.addEventListener('click', (e) => {
        if (!marking) return;
        const a = e.target.closest('a.tile');
        const c = a && store.cards.get(a.dataset.page);
        if (!c) return;
        e.preventDefault();
        const on = !isOwned(c);
        setOwned(c.page, on);
        // Once you have it, it leaves the wish list.
        if (on && isWished(c)) setWished(c.page, false);
        if (on) removed ? removed-- : added++; else added ? added-- : removed++;
        a.outerHTML = tile(c);
        paintMarkBar();
      });
      let list = [], shown = 0;
      // When sorted by date, a heading marks each release day.
      let lastDate = null;
      const renderMore = (n = 60) => {
        const next = list.slice(shown, shown + n);
        const byDate = filters.sort === 'new' || filters.sort === 'old';
        grid.insertAdjacentHTML('beforeend', next.map((c) => {
          if (!byDate || c.released === lastDate) return tile(c);
          lastDate = c.released;
          return `<div class="date-head in-grid">${c.released ? fmtDate(c.released) : 'Sin fecha'}</div>${tile(c)}`;
        }).join(''));
        shown += next.length;
        listShown = shown;
      };
      // keep = coming back to the list: load as many cards as before so the scroll position still fits.
      const refresh = (keep = false) => {
        list = filterCards();
        shown = 0;
        lastDate = null;
        grid.innerHTML = list.length ? '' : `<div class="empty" style="grid-column:1/-1">${filters.mine && !owned.size
          ? 'Todavía no has marcado ninguna carta como tuya.<br>Entra en una carta y pulsa <b>☆ La tengo</b>.'
          : filters.wish && !wished.size
            ? 'Tu lista de deseos está vacía.<br>Entra en una carta y pulsa <b>♡ La quiero</b>.'
            : 'No hay cartas con esos filtros.'}</div>`;
        $('#count', el).textContent = searchWasFuzzy ? `${pl(list.length, 'parecida')} a «${filters.q.trim()}»` : pl(list.length, 'carta');
        paintRecent();
        renderMore(keep ? Math.max(60, listShown) : 60);
        if (!keep) saveFilters();
      };
      // Recent searches show while the box is empty; tapping one searches it again.
      const paintRecent = () => {
        const r = filters.q.trim() ? [] : recentSearches();
        $('#recent', el).innerHTML = r.length ? `<span class="muted small">Recientes:</span>${r.map((x) => `<button class="chip" data-recent="${esc(x)}">${esc(x)}</button>`).join('')}` : '';
      };
      $('#recent', el).addEventListener('click', (e) => {
        const b = e.target.closest('[data-recent]');
        if (!b) return;
        e.stopPropagation();
        filters.q = b.dataset.recent;
        $('#q', el).value = filters.q;
        addRecentSearch(filters.q);
        refresh();
      });
      let t;
      $('#q', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { filters.q = e.target.value; refresh(); }, 150); });
      // "change" = Enter or leaving the box: remember searches that found something.
      $('#q', el).addEventListener('change', (e) => { if (list.length) addRecentSearch(e.target.value); });
      $('#sort', el).addEventListener('change', (e) => { filters.sort = e.target.value; refresh(); });
      const redrawAdv = () => { $('#adv-body', el).innerHTML = advancedFiltersHtml(); $('#adv-n', el).textContent = advancedCount() || ''; };
      $('#adv', el).addEventListener('toggle', (e) => { filters.moreOpen = e.target.open; saveFilters(); });
      el.addEventListener('change', (e) => {
        if (e.target.id !== 'cat-add' || !e.target.value) return;
        filters.cats.add(e.target.value);
        redrawAdv();
        refresh();
      });
      el.addEventListener('click', (e) => {
        if (e.target.closest('#adv-clear')) { filters.cats.clear(); filters.fx.clear(); filters.orb.clear(); redrawAdv(); refresh(); return; }
        const b = e.target.closest('.chip');
        if (!b) return;
        const g = b.dataset.g;
        if (g === 'cats' || g === 'fx' || g === 'orb') {
          filters[g].has(b.dataset.v) ? filters[g].delete(b.dataset.v) : filters[g].add(b.dataset.v);
          redrawAdv();
          refresh();
          return;
        }
        if (g === 'eza' || g === 'mine' || g === 'wish') filters[g] = !filters[g];
        else if (g === 'category') { filters.category = ''; b.parentElement.remove(); }
        else filters[g].has(b.dataset.v) ? filters[g].delete(b.dataset.v) : filters[g].add(b.dataset.v);
        b.classList.toggle('on', g === 'eza' || g === 'mine' || g === 'wish' ? filters[g] : g === 'category' ? false : filters[g].has(b.dataset.v));
        refresh();
      });
      const io = new IntersectionObserver((entries) => { if (entries[0].isIntersecting && shown < list.length) renderMore(); }, { rootMargin: '600px' });
      io.observe($('#more', el));
      refresh(true);
      return () => { io.disconnect(); if (marking) setMarking(false); };
    },
  };
};

// All chosen effects must be there; for orbs, any of the chosen types.
function matchesEffects(c) {
  const e = FX.cardEffects(c);
  return [...filters.fx].every((id) => e.fx.has(id)) && (!filters.orb.size || [...filters.orb].some((t) => e.orbs.has(t)));
}

// ----- Search: accents don't matter, common abbreviations work and one typo is forgiven -----
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ALIASES = {
  ss: 'super saiyan', ssj: 'super saiyan', ssj1: 'super saiyan', ssj2: 'super saiyan 2', ssj3: 'super saiyan 3', ssj4: 'super saiyan 4',
  ss2: 'super saiyan 2', ss3: 'super saiyan 3', ss4: 'super saiyan 4', ssg: 'super saiyan god', ssgss: 'super saiyan god ss',
  ssb: 'super saiyan god ss', ssbe: 'super saiyan god ss evolved', lssj: 'legendary super saiyan', ui: 'ultra instinct',
  mui: 'ultra instinct', fp: 'full power', ft: 'future', db: 'dragon ball', dbs: 'dragon ball super', dbz: 'dragon ball z', gt: 'dragon ball gt',
};
const searchIndex = new WeakMap();
function searchEntry(c) {
  let e = searchIndex.get(c);
  if (!e) {
    const text = fold(c.search);
    e = { text, words: [...new Set(text.split(/[^a-z0-9]+/).filter((w) => w.length > 2))] };
    searchIndex.set(c, e);
  }
  return e;
}
// True when a and b differ by at most one letter (missing, extra, different or two swapped).
function near(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
const queryTerms = (q) => fold(q).split(/\s+/).filter(Boolean);
function matchesTerm(c, term, fuzzy) {
  const e = searchEntry(c);
  // An abbreviation ("ui", "ssj3") means its full name, not any word that happens to contain those letters.
  if (ALIASES[term]) return e.text.includes(ALIASES[term]) || e.words.includes(term);
  if (e.text.includes(term)) return true;
  if (!fuzzy || term.length < 4) return false;
  return e.words.some((w) => near(w, term) || (term.length >= 5 && w.length > term.length && near(w.slice(0, term.length), term)));
}
let searchWasFuzzy = false; // the last list came from "parecidos", not exact matches

// Recent searches (this phone only).
const RECENT_KEY = storageName('recentSearches');
function recentSearches() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').slice(0, 6); } catch { return []; } }
function addRecentSearch(q) {
  q = q.trim();
  if (q.length < 2) return;
  const list = [q, ...recentSearches().filter((x) => fold(x) !== fold(q))].slice(0, 6);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

function filterCards() {
  const terms = queryTerms(filters.q);
  const base = [...store.cards.values()].filter((c) =>
    (!filters.mine || owned.has(c.page)) &&
    (!filters.wish || wished.has(c.page)) &&
    (!filters.rarity.size || filters.rarity.has(c.rarity)) &&
    (!filters.type.size || filters.type.has(c.type)) &&
    (!filters.cls.size || filters.cls.has(c.cls)) &&
    (!filters.eza || c.eza || c.seza) &&
    (!filters.category || c.categories.includes(filters.category) || c.links.includes(filters.category)) &&
    [...filters.cats].every((k) => c.categories.includes(k)) &&
    (!filters.fx.size && !filters.orb.size || matchesEffects(c)));
  // Exact matches first; only when there are none, cards with a similar word (one letter off).
  let out = base.filter((c) => terms.every((t) => matchesTerm(c, t, false)));
  searchWasFuzzy = false;
  if (!out.length && terms.length) {
    out = base.filter((c) => terms.every((t) => matchesTerm(c, t, true)));
    searchWasFuzzy = out.length > 0;
  }
  return sortCards(out);
}

function sortCards(out) {
  const stat = (k) => (c) => c.stats[k][1] || c.stats[k][0] || 0;
  const sorters = {
    new: byRelease,
    old: (a, b) => -byRelease(a, b),
    atk: (a, b) => stat('atk')(b) - stat('atk')(a),
    hp: (a, b) => stat('hp')(b) - stat('hp')(a),
    def: (a, b) => stat('def')(b) - stat('def')(a),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return out.sort(sorters[filters.sort] || byRelease);
}

// "Guía rápida" box on a card: summary, effects, teams, events, slot and timing (js/advice.js).
// Items such as Elder Kai: what they are for, instead of the battle guide.
function itemGuideHtml(c, item) {
  const who = item.type ? `una carta de tipo <b>${item.type}</b>` : '<b>cualquier carta</b>';
  const odds = item.chance >= 100 ? 'sube <b>siempre</b> 1 nivel' : `tiene un <b>${item.chance}%</b> de probabilidad de subir 1 nivel`;
  return `<section class="box guide">
    <div class="g-head"><h2>Guía rápida</h2><span class="g-role">Objeto de entrenamiento</span></div>
    <ul>
      <li><b>No sirve para combatir</b>: no tiene súper ataque, pasiva ni links. No la pongas en equipos.</li>
      <li>Úsala en <b>Entrenamiento</b> como compañera de ${who}: su súper ataque ${odds}.</li>
      <li>Guárdala para las cartas que más uses o que tengan el súper ataque más bajo.${item.type ? ` Con una carta de otro tipo no sube nada.` : ''}</li>
    </ul>
    <p class="g-note">El efecto exacto, en inglés, está abajo en «Efecto en el entrenamiento».</p>
  </section>`;
}

function guideHtml(c) {
  const item = T.trainingItem(c);
  if (item) return itemGuideHtml(c, item);
  const a = ADV.cardAdvice(c, [...store.cards.values()], { tier: tierOf(c) });
  const e = FX.cardEffects(c);
  const tags = FX.EFFECTS.filter(([id]) => e.fx.has(id) && id !== 'orbs').map(([id, label]) => `<a href="#/cards?fx=${id}">${esc(label)}</a>`);
  for (const o of e.orbs) tags.push(`<a href="#/cards?orb=${enc(o)}">Orbes → ${esc(FX.ORB_LABELS[o] || o)}</a>`);
  const tierName = (store.extra?.tierlist?.tiers || []).find((t) => t.units.some((u) => u.cardId === c.id || (c.awakensFrom || []).includes(u.cardId)))?.tier;
  const li = (xs) => `<ul>${xs.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  const leaderRow = (t) => `<a class="g-lead" href="#/card/${enc(t.leader.page)}">
      <img alt="" loading="lazy" src="${esc(cardImg(t.leader))}">
      <span><b>${esc(t.group)}</b><span class="small muted">Líder: ${esc(t.leader.name)} · <span class="ok">+${t.pct}%</span>${t.ki ? ` · Ki +${t.ki}` : ''}</span></span></a>`;
  return `<section class="box guide">
    <div class="g-head"><h2>Guía rápida</h2><span class="g-role">${esc(a.role)}</span>${tierName ? `<a class="g-tier" href="#/tierlist">Tier ${esc(tierName)}</a>` : ''}</div>
    ${li(a.summary.map(esc))}
    ${tags.length ? `<div class="tags fx-tags">${tags.join('')}</div>` : ''}
    ${a.math.length ? `<h3>📈 Cómo cambian sus estadísticas</h3>${a.math.map((m) => `<div class="g-math">
      <b>${esc(m.title)}</b>
      ${m.rows.length ? `<table><thead><tr><th>Turno</th><th>Pasiva</th><th>Cuenta</th></tr></thead><tbody>${m.rows.map(([t, v, f]) => `<tr><td>${esc(t.replace(/^Turno /, ''))}</td><td><b>${esc(v)}</b></td><td class="muted">${esc(f)}</td></tr>`).join('')}</tbody></table>` : ''}
      <p class="small"><b>Por qué:</b> ${esc(m.why)}</p>
      ${m.notes.map((n) => `<p class="small muted">${esc(n)}</p>`).join('')}
    </div>`).join('')}` : ''}
    <h3>🛡️ En qué equipo</h3>
    ${a.teams.length ? a.teams.map(leaderRow).join('') : '<p class="small muted">No hay ningún líder en la base de datos que la cubra con +120% o más.</p>'}
    ${a.ownLead >= 150 ? `<p class="small">También sirve de <b>líder</b>: da +${a.ownLead}% a su grupo.</p>` : ''}
    <h3>🎯 En qué eventos</h3>
    ${li(a.events.map((x) => `<b>${esc(x.title)}</b>: ${esc(x.why)}.`))}
    <h3>📍 Slot</h3>
    ${li(a.slot.map(esc))}
    <h3>⏱️ Cuándo usarla</h3>
    ${li(a.timing.map(esc))}
    <p class="g-note">Guía automática a partir del texto de la carta en su nivel más alto${c.seza ? ' (SEZA)' : c.eza ? ' (EZA)' : ''} y de los líderes de la base de datos. Tómala como orientación.</p>
  </section>`;
}

views.card = (params, page) => {
  const c = store.cards.get(page);
  if (!c) return { title: 'Carta', back: true, html: `<div class="empty">Esta carta no está en la base de datos.<br><br><a href="https://dokkan.fyi/characters/${enc(page)}" target="_blank" rel="noopener">Buscar en DOKKAN.FYI</a></div>` };
  const levels = [['base', 'Base'], ...(c.eza ? [['eza', 'EZA']] : []), ...(c.seza ? [['seza', 'SEZA']] : [])];
  const t = (c.type || '').toLowerCase();
  const num = (n) => (typeof n === 'number' ? n.toLocaleString('es-ES') : n ?? '–');
  const item = T.trainingItem(c);
  const skill = (label, name, body, cond) => body ? `<div class="box skill"><h3>${label}</h3>${name ? `<div class="sn">${esc(name)}</div>` : ''}<div class="desc">${body}</div>${cond ? `<div class="cond">${cond}</div>` : ''}</div>` : '';
  const render = (lv) => {
    const pick = (o) => (o ? o[lv] || (lv === 'seza' ? o.eza : '') || o.base : '');
    return `
      ${skill(T.trainingItem(c) ? 'Efecto en el entrenamiento' : 'Habilidad de líder', '', pick(c.leader))}
      ${skill('Súper ataque', c.superAttack.name, pick(c.superAttack))}
      ${c.ultraSuperAttack ? skill('Ultra súper ataque', c.ultraSuperAttack.name, pick(c.ultraSuperAttack)) : ''}
      ${c.exSuperAttack ? skill('EX súper ataque', c.exSuperAttack.name, c.exSuperAttack.desc, c.exSuperAttack.condition) : ''}
      ${skill('Habilidad pasiva', c.passive.name, pick(c.passive))}
      ${c.active ? skill('Habilidad activa', c.active.name, c.active.desc, c.active.condition) : ''}
      ${c.transformation ? skill('Transformación', '', c.transformation) : ''}
      ${(c.forms || []).map((f) => formBox(f, lv)).join('')}`;
  };
  // A transformation / exchange form, shown inside its base card.
  const formBox = (f, lv) => {
    const pick = (o) => (o ? o[lv] || (lv === 'seza' ? o.eza : '') || o.base : '');
    return `<details class="box form"><summary>
        ${f.image ? `<img alt="" loading="lazy" src="${esc(f.image)}">` : ''}
        <span><span class="muted small">${f.how === 'Active Skill' ? 'Se transforma (habilidad activa)' : /exchange/i.test(f.how || '') ? 'Intercambio' : 'Se transforma'}</span><br><b>${esc(f.name || '')}</b>
        ${f.type ? ` <span class="type t-${esc(f.type.toLowerCase())}">${esc(f.type)}</span>` : ''}</span></summary>
      ${f.condition ? `<div class="cond">${f.condition}</div>` : ''}
      ${f.superAttack?.base ? `<div class="skill"><h3>Súper ataque</h3><div class="sn">${esc(f.superAttack.name)}</div><div class="desc">${pick(f.superAttack)}</div></div>` : ''}
      ${f.ultraSuperAttack?.base ? `<div class="skill"><h3>Ultra súper ataque</h3><div class="sn">${esc(f.ultraSuperAttack.name)}</div><div class="desc">${pick(f.ultraSuperAttack)}</div></div>` : ''}
      ${f.passive?.base ? `<div class="skill"><h3>Habilidad pasiva</h3><div class="sn">${esc(f.passive.name)}</div><div class="desc">${pick(f.passive)}</div></div>` : ''}
      ${f.active ? `<div class="skill"><h3>Habilidad activa</h3><div class="sn">${esc(f.active.name)}</div><div class="desc">${f.active.desc}</div>${f.active.condition ? `<div class="cond">${f.active.condition}</div>` : ''}</div>` : ''}
    </details>`;
  };
  const d = c.dates;
  const dateRows = [['Lanzamiento', d.glb, d.jp], ['EZA', d.glbEza, d.jpEza], ['SEZA', d.glbSeza, d.jpSeza]].filter((r) => r[1] || r[2]);
  return {
    title: esc(c.name),
    back: true,
    html: `${versionTabs(c)}
      <div class="hero k-${esc(t)}">${thumbTag(c, '')}
        <div><div class="t">${esc(c.title)}</div><div class="n">${esc(c.name)}</div>
        <div class="badges"><span class="badge ${esc((c.rarity || '').toLowerCase())}">${esc(c.rarity)}</span><span class="badge t-${esc(t)}">${esc(c.cls)} ${esc(c.type)}</span>
        ${c.cost && !item ? `<span class="badge">Coste ${c.cost}</span>` : ''}${c.seza ? '<span class="badge">SEZA</span>' : c.eza ? '<span class="badge">EZA</span>' : ''}</div></div>
      </div>
      <div class="card-actions">
        <button class="btn own-btn ${isOwned(c) ? 'on' : ''}" id="own" aria-pressed="${isOwned(c)}">${isOwned(c) ? '★ La tengo' : '☆ La tengo'}</button>
        <button class="btn wish-btn ${isWished(c) ? 'on' : ''}" id="wish" aria-pressed="${isWished(c)}" ${isOwned(c) ? 'hidden' : ''}>${isWished(c) ? '♥ La quiero' : '♡ La quiero'}</button>
        <button class="btn cmp-btn ${comparing.includes(c.page) ? 'on' : ''}" id="cmp" aria-pressed="${comparing.includes(c.page)}">${comparing.includes(c.page) ? '⚖ En comparación' : '⚖ Comparar'}</button>
        <button class="btn" id="share">Compartir</button>
      </div>
      ${levels.length > 1 ? `<div class="seg" id="lv">${levels.map(([k, l], i) => `<button data-lv="${k}" class="${i === levels.length - 1 ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
      ${guideHtml(c)}
      <div id="skills" style="margin-top:10px">${render(levels[levels.length - 1][0])}</div>
      ${item ? '' : `<div class="box"><table class="stats"><tr><th></th><th>Base</th><th>Máx.</th></tr>
        ${[['HP', 'hp'], ['ATK', 'atk'], ['DEF', 'def']].map(([l, k]) => `<tr><td>${l}</td><td>${num(c.stats?.[k]?.[0])}</td><td>${num(c.stats?.[k]?.[1])}</td></tr>`).join('')}</table>
        ${c.ki12 ? `<div class="small muted" style="margin-top:8px">Multiplicador a 12 de ki: ${esc(c.ki12)}</div>` : ''}</div>`}
      ${c.links.length ? `<h2>Links (${c.links.length})</h2><div class="tags">${c.links.map((l) => `<a href="#/cards?category=${enc(l)}">${esc(l)}</a>`).join('')}</div>` : ''}
      ${c.links.length && !item ? `<h2>🤝 Mejores compañeros</h2>
        <p class="muted small">Las cartas que comparten más links con ella: juntas en la misma rotación se activan más links. Toca el número para ver cuáles.</p>
        ${owned.size ? `<div class="chips"><button class="chip mine ${matesMine ? 'on' : ''}" id="mates-mine">★ Solo mis cartas</button></div>` : ''}
        <div id="mates">${matesGrid(c, matesMine && owned.size > 0)}</div>` : ''}
      ${c.categories.length ? `<h2>Categorías (${c.categories.length})</h2><div class="tags">${c.categories.map((l) => `<a href="#/cards?category=${enc(l)}">${esc(l)}</a>`).join('')}</div>` : ''}
      ${dateRows.length ? `<h2>Fechas</h2><div class="box dates"><span></span><b>Global</b><b>Japón</b>${dateRows.map(([l, g, j]) => `<b>${l}</b><span>${fmtDate(g) || '–'}</span><span>${fmtDate(j) || '–'}</span>`).join('')}</div>` : '<p class="muted small">Sin fecha de lanzamiento todavía (próximamente o solo en Japón).</p>'}
      <p class="small"><a href="${esc(sourceUrl(c))}" target="_blank" rel="noopener">Ver en DOKKAN.FYI ↗</a></p>`,
    mount(el) {
      $('#own', el).addEventListener('click', (e) => {
        const on = !isOwned(c);
        setOwned(c.page, on);
        e.currentTarget.classList.toggle('on', on);
        e.currentTarget.setAttribute('aria-pressed', on);
        e.currentTarget.textContent = on ? '★ La tengo' : '☆ La tengo';
        // Once you have it, it leaves the wish list.
        const w = $('#wish', el);
        w.hidden = on;
        if (on && isWished(c)) { setWished(c.page, false); paintWish(w, false); toast('¡Conseguida! Añadida a Mis cartas y quitada de deseadas'); }
        else toast(on ? 'Añadida a Mis cartas' : 'Quitada de Mis cartas');
      });
      const paintWish = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.textContent = on ? '♥ La quiero' : '♡ La quiero'; };
      $('#wish', el).addEventListener('click', (e) => {
        const on = !isWished(c);
        setWished(c.page, on);
        paintWish(e.currentTarget, on);
        const where = on ? openBanners().filter((b) => wishedIn(b).some((x) => x.page === c.page)).length : 0;
        toast(!on ? 'Quitada de deseadas' : where ? `Añadida a deseadas · sale en ${where} banner${where > 1 ? 's' : ''} ahora` : 'Añadida a deseadas · la verás en Inicio cuando salga en un banner');
      });
      $('#share', el).addEventListener('click', () => shareLink(`${c.name} (${c.rarity} ${c.type}) en DokkanDB`, `${location.origin}${location.pathname}#/card/${enc(c.page)}`));
      $('#cmp', el).addEventListener('click', (e) => {
        const on = !comparing.includes(c.page);
        const dropped = on && comparing.length >= CMP_MAX ? store.cards.get(comparing[0]) : null;
        setComparing(on ? [...comparing, c.page] : comparing.filter((p) => p !== c.page));
        e.currentTarget.classList.toggle('on', on);
        e.currentTarget.setAttribute('aria-pressed', on);
        e.currentTarget.textContent = on ? '⚖ En comparación' : '⚖ Comparar';
        toast(!on ? 'Quitada de la comparación'
          : comparing.length < 2 ? 'Añadida. Abre otra carta y pulsa ⚖ Comparar'
            : `Añadida (${comparing.length}/${CMP_MAX})${dropped ? ` · sale ${dropped.name}` : ''}. Toca «⚖ Comparar» abajo para verlas`);
      });
      // Tapping the link count shows which links they share.
      el.addEventListener('click', (e) => {
        const n = e.target.closest('.mate-n');
        if (n) { e.preventDefault(); toast(`Links en común: ${n.title}`); }
      });
      $('#mates-mine', el)?.addEventListener('click', (e) => {
        matesMine = !matesMine;
        e.currentTarget.classList.toggle('on', matesMine);
        $('#mates', el).innerHTML = matesGrid(c, matesMine);
      });
      $('#lv', el)?.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        el.querySelectorAll('#lv button').forEach((x) => x.classList.toggle('on', x === b));
        $('#skills', el).innerHTML = render(b.dataset.lv);
      });
    },
  };
};

// ----- Compare screen -----
views.compare = () => {
  if (!store.cards.size) return firstRunView();
  const list = comparing.map((p) => store.cards.get(p)).filter(Boolean);
  if (list.length < 2) {
    return { title: 'Comparar', back: true, html: `<div class="empty"><span class="empty-ic">⚖</span>Añade al menos 2 cartas para compararlas.<br>Abre una carta y pulsa <b>⚖ Comparar</b> (hasta ${CMP_MAX}).
      ${list.length ? `<br><br>Ahora tienes: <a href="#/card/${enc(list[0].page)}">${esc(list[0].name)}</a>` : ''}<br><br><a class="btn" href="#/cards">Ir a Cartas</a></div>` };
  }
  const n = list.length;
  const all = [...store.cards.values()];
  const adv = list.map((c) => (T.trainingItem(c) ? null : ADV.cardAdvice(c, all, { tier: tierOf(c) })));
  const fx = list.map((c) => FX.cardEffects(c).fx);
  const inAll = (arr) => (x) => arr.every((a) => a.includes(x));
  const linksAll = inAll(list.map((c) => c.links));
  const catsAll = inAll(list.map((c) => c.categories));
  const row = (label, cells, note = '') => `<div class="cmp-label">${label}${note ? ` <span class="muted small">${note}</span>` : ''}</div>${cells.map((x) => `<div class="cmp-cell">${x}</div>`).join('')}`;
  // Highest value in green.
  const numRow = (label, get) => {
    const vals = list.map(get);
    const top = Math.max(...vals.filter((v) => typeof v === 'number'));
    return row(label, vals.map((v) => (typeof v === 'number' ? `<b class="${v === top && vals.filter((x) => x === top).length < n ? 'best' : ''}">${v.toLocaleString('es-ES')}</b>` : '<span class="muted">–</span>')));
  };
  const statMax = (k) => (c) => c.stats?.[k]?.[1] || c.stats?.[k]?.[0] || null;
  const tags = (xs, isShared) => `<div class="cmp-tags">${xs.map((x) => `<span class="${isShared(x) ? 'shared' : ''}">${esc(x)}</span>`).join('')}</div>`;
  return {
    title: 'Comparar',
    back: true,
    html: `<div class="cmp" style="--n:${n}">
      ${list.map((c) => `<div class="cmp-head k-${esc((c.type || '').toLowerCase())}">
        <button class="cmp-x" data-rm="${esc(c.page)}" aria-label="Quitar ${esc(c.name)}">✕</button>
        <a href="#/card/${enc(c.page)}">${thumbTag(c, '')}</a>
        <b>${esc(c.name)}</b><span class="muted small">${esc(c.title)}</span>
        ${rtTag(c).replace('class="rt"', 'class="rt inline"')}</div>`).join('')}
      ${numRow('HP máx.', statMax('hp'))}
      ${numRow('ATK máx.', statMax('atk'))}
      ${numRow('DEF máx.', statMax('def'))}
      ${row('Coste', list.map((c) => (c.cost ? String(c.cost) : '–')))}
      ${list.some((c) => c.ki12) ? row('Multiplicador a 12 de ki', list.map((c) => esc(c.ki12 || '–'))) : ''}
      ${row('Tier list', list.map((c) => (tierNameOf(c) ? `<span class="tier-badge">${esc(tierNameOf(c))}</span>` : '<span class="muted">–</span>')))}
      ${row('Papel', adv.map((a) => (a ? `<span class="g-role">${esc(a.role)}</span>` : '<span class="muted">Entrenamiento</span>')))}
      ${row('Lo que hace', fx.map((s) => tags(FX.EFFECTS.filter(([id]) => s.has(id) && id !== 'orbs').map(([, l]) => l), () => false)), '')}
      ${row('Habilidad de líder', list.map((c) => `<span class="small">${esc(T.leaderText(c)) || '–'}</span>`))}
      ${row(`Links`, list.map((c) => tags(c.links, linksAll)), 'resaltados: los que tienen todas')}
      ${row('Categorías', list.map((c) => `<span class="small"><b>${c.categories.length}</b> · ${c.categories.filter(catsAll).length} en común</span>`))}
      ${row('Salida en Global', list.map((c) => fmtDate(c.dates?.glb) || '–'))}
    </div>
    <div class="btns"><button class="btn" id="cmp-clear">Vaciar comparación</button><a class="btn" href="#/cards">Añadir otra carta</a></div>`,
    mount(el) {
      el.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rm]');
        if (rm) { setComparing(comparing.filter((p) => p !== rm.dataset.rm)); route(); }
        if (e.target.closest('#cmp-clear')) { setComparing([]); route(); }
      });
    },
  };
};

// ----- Banners (DokkanStats summons, via data/extra.json) -----

const bannerList = () => [...(store.extra?.summons?.items || [])].sort((a, b) => (b.start || '').localeCompare(a.start || ''));
function bannerStatus(b, now = Date.now()) {
  if (b.start && Date.parse(b.start) > now) return 'soon';
  if (b.end && Date.parse(b.end) < now) return 'ended';
  return 'live';
}
// Ticket / point summons that run for years.
const isPermanent = (b) => b.end && Date.parse(b.end) - Date.now() > 365 * 864e5;
const STATUS = { live: ['Activo', 'live'], soon: ['Próximamente', 'soon'], ended: ['Terminado', 'ended'] };
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '');

function bannerCardImg(id) {
  return cardById(id)?.image || `https://cdn.dokkan.fyi/assets/en/character/thumb/card_${id}_thumb/card_${id}_thumb.png`;
}

function bannerRow(b) {
  const [label, cls] = STATUS[bannerStatus(b)];
  const main = new Set(b.groups?.main || []);
  const w = bannerStatus(b) === 'ended' ? [] : wishedIn(b);
  const minis = b.cards.slice(0, 6).map((id) => `<img loading="lazy" alt=""${main.has(id) ? ' class="hl"' : ''} src="${esc(bannerCardImg(id))}">`).join('');
  const dates = isPermanent(b) ? 'Permanente' : `${shortDate(b.start)} – ${shortDate(b.end)}`;
  return `<a class="row" href="#/banner/${enc(b.id)}">
    <img class="banner-img" loading="lazy" alt="" src="${esc(b.image)}">
    <div class="info"><b>${esc(b.name)}</b>
      <span class="small"><span class="status ${cls}">${label}</span> <span class="muted">${dates}</span>${w.length ? ` <span class="wish-n" title="De tu lista de deseos">♥ ${w.length}</span>` : ''}</span>
      ${minis ? `<div class="minis">${minis}</div>` : ''}</div></a>`;
}

function bannerCard(b) {
  const left = timeLeft(b);
  const soon = Date.parse(b.end) - Date.now() < 3 * 864e5;
  const main = new Set(b.groups?.main || []);
  const ids = [...b.cards].sort((x, y) => main.has(y) - main.has(x)).slice(0, 5);
  const w = wishedIn(b).length;
  return `<a class="bcard" href="#/banner/${enc(b.id)}">
    <img class="bc-img" loading="lazy" alt="" src="${esc(b.image)}">
    <span class="bc-body">
      <span class="bc-time${soon ? ' soon' : ''}">${esc(left || 'Activo')}</span>
      <b class="bc-name">${esc(b.name)}</b>
      <span class="bc-foot"><span class="minis">${ids.map((id) => `<img loading="lazy" alt="" src="${esc(bannerCardImg(id))}">`).join('')}</span>${w ? `<span class="wish-n" title="De tu lista de deseos">♥ ${w}</span>` : ''}</span>
    </span></a>`;
}

views.banners = (params) => {
  const all = bannerList();
  if (!all.length) return { title: 'Banners', html: noExtra() };
  const cal = params.get('v') === 'cal';
  const groups = [
    ['Activos ahora', all.filter((b) => bannerStatus(b) === 'live' && !isPermanent(b))],
    ['Próximamente', all.filter((b) => bannerStatus(b) === 'soon')],
    ['Permanentes (tickets y puntos)', all.filter((b) => bannerStatus(b) === 'live' && isPermanent(b))],
    ['Anteriores', all.filter((b) => bannerStatus(b) === 'ended')],
  ].filter(([, list]) => list.length);
  const src = store.extra.summons;
  return {
    title: 'Banners',
    html: `${subTabs([['#/banners', 'Lista'], ['#/banners?v=cal', 'Calendario']], cal ? '#/banners?v=cal' : '#/banners')}
      ${cal ? `${campaignsSection()}<h2>Banners de las próximas semanas</h2>${bannerCalendar()}` : `${groups.map(([title, list], i) => `<h2>${title} <span class="muted small">${list.length}</span></h2>${list.map(bannerRow).join('')}${i === 0 ? stonesBox() : ''}`).join('')}`}
      <p class="muted small">Fuente: <a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.source)}</a>. Los banners anteriores se van guardando desde que la app empezó a recogerlos.</p>`,
    mount(el) {
      mountStones(el);
    },
  };
};

// Timeline of the banners running now and coming soon (permanent ones left out).
function bannerCalendar(now = Date.now()) {
  const DAY = 864e5;
  const day0 = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const list = bannerList().filter((b) => b.start && b.end && !isPermanent(b) && Date.parse(b.end) > now - 2 * DAY)
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  if (!list.length) return '<div class="empty">No hay banners activos ni anunciados ahora mismo.</div>';
  const from = day0(Math.min(now - 2 * DAY, ...list.map((b) => Date.parse(b.start)).filter((t) => t > now - 21 * DAY)));
  const to = day0(Math.min(from + 60 * DAY, Math.max(from + 21 * DAY, ...list.map((b) => Date.parse(b.end))))) + DAY;
  const pct = (t) => Math.min(100, Math.max(0, ((t - from) / (to - from)) * 100));
  // A tick every Monday (and on the first day).
  const ticks = [];
  for (let t = from; t < to; t += DAY) {
    const d = new Date(t);
    if (d.getDay() === 1 || (t === from && d.getDay() >= 1 && d.getDay() <= 4)) ticks.push(`<i style="left:${pct(t)}%"><span>${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</span></i>`);
  }
  const nowLine = `<b class="cal-now" style="left:${pct(now)}%"></b>`;
  const rows = list.map((b) => {
    const st = bannerStatus(b, now);
    const left = pct(Date.parse(b.start)), right = pct(Date.parse(b.end));
    const w = wishedIn(b).length;
    const tl = timeLeft(b, now);
    return `<a class="cal-row" href="#/banner/${enc(b.id)}">
      <span class="cal-name">${w ? `<span class="wish-n">♥ ${w}</span> ` : ''}${esc(b.name)}</span>
      <span class="cal-sub small muted">${shortDate(b.start)} – ${shortDate(b.end)}${tl ? ` · ${esc(tl)}` : st === 'ended' ? ' · Terminado' : ''}</span>
      <span class="cal-track">${nowLine}<i class="cal-bar ${st}" style="left:${left}%;width:${Math.max(1.5, right - left)}%"></i></span></a>`;
  }).join('');
  return `<div class="cal">
      <div class="cal-ticks">${ticks.join('')}${nowLine.replace('cal-now', 'cal-now lbl')}</div>
      ${rows}
    </div>
    <p class="muted small"><span class="cal-key live"></span> Activo · <span class="cal-key soon"></span> Próximamente · <span class="cal-key now"></span> Hoy. Los banners permanentes (tickets y puntos) no salen. Los eventos no traen fechas en los datos, por eso no aparecen aquí.</p>`;
}

// ----- Big yearly campaigns (anniversary, GDC…): js/campaigns.js -----
const campaignPlanNow = (now = Date.now()) => CP.campaignPlan({ banners: bannerList(), news: store.extra?.news?.items || [] }, now);
const dayMonth = (t) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const dayMonthYear = (t) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const CAMP_STATUS = { live: ['En marcha', 'live'], 'estimate-live': ['Debería estar en marcha', 'est'], soon: ['Anunciada', 'soon'], estimate: ['Estimada', 'est'] };
function campaignWhen(p) {
  if (p.status === 'live') return `${dayMonth(p.start)} – ${dayMonth(p.end)} · ${p.daysLeft <= 1 ? 'termina hoy o mañana' : `quedan ${p.daysLeft} días`}`;
  if (p.status === 'estimate-live') return `Sus fechas habituales son ${dayMonth(p.start)} – ${dayMonth(p.end)}, pero el juego aún no la ha anunciado`;
  return `Hacia el ${dayMonth(p.start)} – ${dayMonth(p.end)} · ${p.daysTo <= 1 ? 'muy pronto' : `en unos ${p.daysTo} días`}`;
}

function campaignsSection(now = Date.now()) {
  const plan = campaignPlanNow(now);
  // The next 12 months, from the 1st of this month.
  const d = new Date(now), from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const to = new Date(d.getFullYear() + 1, d.getMonth(), 1).getTime();
  const pct = (t) => Math.min(100, Math.max(0, ((t - from) / (to - from)) * 100));
  const ticks = [];
  for (let m = 0; m < 12; m++) {
    const t = new Date(d.getFullYear(), d.getMonth() + m, 1).getTime();
    ticks.push(`<i style="left:${pct(t)}%"><span>${MONTHS[new Date(t).getMonth()]}</span></i>`);
  }
  const nowLine = `<b class="cal-now" style="left:${pct(now)}%"></b>`;
  const year = plan.filter((p) => p.start < to);
  const rows = year.map((p) => {
    const [label, cls] = CAMP_STATUS[p.status];
    const left = pct(p.start), right = pct(p.end);
    return `<button class="cal-row camp" data-camp="${esc(p.campaign.id)}">
      <span class="cal-name">${p.campaign.big ? '★ ' : ''}${esc(p.name)} <span class="camp-st ${cls}">${label}</span></span>
      <span class="cal-track">${nowLine}<i class="cal-bar camp-${p.campaign.color} ${cls}" style="left:${left}%;width:${Math.max(1.5, right - left)}%"></i></span></button>`;
  }).join('');
  const next = CP.nextBig(plan);
  const card = (p) => {
    const c = p.campaign;
    const [label, cls] = CAMP_STATUS[p.status];
    const seen = c.seen.map((x) => `${dayMonth(Date.parse(x.start))} – ${dayMonthYear(Date.parse(x.end))}${x.note ? ` (${esc(x.note)})` : ''}`).join('; ');
    return `<div class="box camp-card camp-${c.color}" id="camp-${esc(c.id)}">
      <div class="camp-head"><b>${c.big ? '★ ' : ''}${esc(p.name)}</b><span class="camp-st ${cls}">${label}</span></div>
      <p class="small" style="margin:4px 0 6px">${campaignWhen(p)}</p>
      <ul class="camp-what">${c.what.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <p class="small camp-tip">💎 ${esc(c.tip)}</p>
      <p class="muted small" style="margin-bottom:0">Las últimas veces: ${seen}.</p></div>`;
  };
  return `<h2>Grandes campañas del año</h2>
    ${next ? `<div class="box camp-next">Próxima campaña grande: <b>${esc(next.name)}</b>, ${next.status === 'soon' ? 'ya anunciada, ' : ''}hacia el ${dayMonth(next.start)} (en unos ${next.daysTo} días). <span class="muted">Es buen momento para ir guardando piedras.</span></div>` : ''}
    <div class="cal camp-cal"><div class="cal-ticks">${ticks.join('')}${nowLine.replace('cal-now', 'cal-now lbl')}</div>${rows}</div>
    <p class="muted small"><span class="cal-key live"></span> En marcha · <span class="cal-key soon"></span> Anunciada · <span class="cal-key est"></span> Estimada con las fechas de los años anteriores. ★ = de las más grandes. Bandai Namco no publica el calendario: las fechas pueden moverse (en 2026 la TDC y la GDC cambiaron de mes).</p>
    ${year.map(card).join('')}`;
}

// Home: the campaign on now and the next big one, in one line each.
function campaignsHome() {
  const plan = campaignPlanNow();
  const live = plan.filter((p) => p.status === 'live');
  const next = CP.nextBig(plan);
  if (!live.length && !next) return '';
  return `<a class="box camp-home" href="#/banners?v=cal">
    ${live.map((p) => `<span>🎉 <b>${esc(p.name)}</b> · ${p.daysLeft <= 1 ? 'termina ya' : `quedan ${p.daysLeft} días`}</span>`).join('')}
    ${next ? `<span>⏳ Próxima grande: <b>${esc(next.name)}</b> ${next.status === 'soon' ? '(anunciada)' : '(estimada)'} · en unos ${next.daysTo} días</span>` : ''}
    <span class="muted small">Ver el calendario de campañas →</span></a>`;
}

// A banner's cards in three blocks: headline units, other rate-up SSRs, rate-up SR/R.
function bannerGroups(g, cardTile) {
  const block = (cls, label, hint, ids) => (ids.length ? `<section class="bgroup ${cls}">
    <h2><span class="gtag ${cls}">${label}</span> <span class="muted small">${ids.length}</span></h2>
    <p class="muted small">${hint}</p>
    <div class="grid">${ids.map(cardTile).join('')}</div></section>` : '');
  return block('main', '★ Principales', 'Las cartas protagonistas del banner.', g.main)
    + block('feat', 'Featured', 'SSR con probabilidad aumentada.', g.featured)
    + block('sec', 'Secundarios', 'SR y R con probabilidad aumentada: se usan para despertar o como relleno.', g.secondary)
    + (g.unfeatured ? `<p class="muted small">Además ${g.unfeatured === 1 ? 'puede salir otra carta' : `pueden salir otras ${g.unfeatured} cartas`} con la probabilidad normal.</p>` : '');
}

views.banner = (params, id) => {
  const b = bannerList().find((x) => x.id === id);
  if (!b) return { title: 'Banner', back: true, html: '<div class="empty">Banner no encontrado.</div>' };
  const [label, cls] = STATUS[bannerStatus(b)];
  const names = b.groups?.names || {};
  // Hercule Statues ("Worth 1,000,000 Zeni") are only for selling.
  const zeniOf = (cid) => /Worth ([\d,.]+) Zeni/i.exec(names[cid] || '')?.[1];
  const statues = b.cards.filter(zeniOf);
  const cardTile = (cid) => {
    const c = cardById(cid);
    if (c) return tile(c);
    const zeni = zeniOf(cid);
    const label = zeni ? `Estatua de Mr. Satán · ${zeni.replace(/,/g, '.')} zeni` : names[cid] ? `${names[cid]} ↗` : 'DokkanStats ↗';
    return `<a class="tile" href="https://dokkanstats.com/en/cards/${+cid + 1}/" target="_blank" rel="noopener"><span class="pic"><img class="thumb" loading="lazy" alt="" src="${esc(bannerCardImg(cid))}"></span>${zeni ? '<span class="flag sell">VENDER</span>' : ''}<div class="nm ${zeni ? '' : 'muted'}">${esc(label)}</div></a>`;
  };
  return {
    title: esc(b.name),
    back: true,
    html: `<img alt="" src="${esc(b.image)}" style="width:100%;border-radius:12px;background:var(--bg2)">
      <p><span class="status ${cls}">${label}</span>
        <span class="muted small">${isPermanent(b) ? 'Permanente' : `${fmtDate(b.start)} – ${fmtDate(b.end)}`}</span></p>
      ${b.desc ? `<p class="small">${esc(b.desc)}</p>` : ''}
      ${wishedIn(b).length ? `<div class="box small wish-note">♥ ${bannerStatus(b) === 'ended' ? 'Aquí salían' : 'Aquí salen'} <b>${wishedIn(b).map((c) => esc(c.name)).join(', ')}</b>, de tu lista de deseos.${timeLeft(b) ? ` ${timeLeft(b)}.` : ''}</div>` : ''}
      ${statues.length ? '<div class="box small note-item">💰 Las <b>estatuas de Mr. Satán</b> no sirven para combatir ni para entrenar: solo se venden por zeni (lo que indica cada una).</div>' : ''}
      ${b.cards.some((cid) => T.trainingItem(cardById(cid))) ? '<div class="box small note-item">📈 Las cartas marcadas <b>ENTRENAR</b> (Elder Kai, Grand Kai…) no sirven para combatir: se usan en Entrenamiento para subir el nivel del súper ataque de otras cartas.</div>' : ''}
      ${b.groups ? bannerGroups(b.groups, cardTile)
        : b.cards.length ? `<h2>Cartas destacadas <span class="muted small">${b.cards.length}</span></h2><div class="grid">${b.cards.map(cardTile).join('')}</div>` : ''}
      <p class="small" style="margin-top:20px"><a href="${esc(b.url)}" target="_blank" rel="noopener">Ver en DokkanStats ↗</a></p>`,
  };
};

// ----- Events + news (from the fan sites, via data/extra.json) -----

const EVENT_GROUPS = [
  ['Limited', 'Limitados'], ['Challenge', 'Desafíos'], ['Bonus', 'Bonus'], ['Story', 'Historia'],
  ['Z-Battles', 'Batallas Z extremas'], ['Growth', 'Entrenamiento'], ['Quests', 'Misiones'], ['DB Story', 'Historia DB'],
];
const groupName = (g) => (EVENT_GROUPS.find(([k]) => k === g) || [g, g || 'Otros'])[1];

function newsRow(n) {
  return `<a class="row" href="${esc(n.url)}" target="_blank" rel="noopener">
    ${n.image ? `<img class="banner-img" loading="lazy" alt="" src="${esc(n.image)}">` : ''}
    <div class="info"><b>${esc(n.title)}</b><span class="muted small">${esc(n.tags.join(' · '))}${n.iso ? ' · ' + fmtDate(n.iso) : ''}</span></div></a>`;
}

function noExtra() {
  return '<div class="empty">Todavía no hay datos de eventos. Se descargan junto con la próxima actualización.</div>';
}

views.events = (params) => {
  const ex = store.extra;
  const tab = params.get('tab') === 'news' ? 'news' : 'events';
  const items = ex?.events?.items || [];
  const present = EVENT_GROUPS.map(([k]) => k).filter((k) => items.some((e) => e.group === k));
  const others = [...new Set(items.map((e) => e.group))].filter((g) => !present.includes(g));
  const groups = [...present, ...others];
  const tabs = subTabs([['#/events', 'Eventos activos'], ['#/events?tab=news', 'Noticias del juego']], tab === 'news' ? '#/events?tab=news' : '#/events');
  const withStones = items.filter((e) => e.stones > 0);
  const withGuide = items.filter((e) => hasEventDetails(eventId(e)));
  const eventsHtml = !items.length ? noExtra() : `
    <input class="search" type="search" id="evq" placeholder="Buscar evento…" autocomplete="off">
    <div class="chips">${withGuide.length ? `<button class="chip" data-g="__guide">🛡 Con guía (${withGuide.length})</button>` : ''}${groups.map((g, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-g="${esc(g)}">${esc(groupName(g))} (${items.filter((e) => e.group === g).length})</button>`).join('')}
      ${withStones.length ? '<button class="chip" data-g="__stones">💎 Más piedras</button>' : ''}
</div>
    ${withGuide.length ? '<p class="muted small">🛡 = evento difícil con guía: sus fases, cómo es cada rival y qué cartas sirven.</p>' : ''}
    <div class="ev-grid" id="ev"></div>
    <p class="muted small">Fuente: <a href="${esc(ex.events.url)}" target="_blank" rel="noopener">${esc(ex.events.source)}</a>${ex.events.updated ? ' · cambios detectados ' + ago(ex.events.updated) : ''}</p>`;
  const news = ex?.news?.items || [];
  const newsHtml = !news.length ? noExtra() : `${news.map(newsRow).join('')}
    <p class="muted small">Fuente: <a href="${esc(ex.news.url)}" target="_blank" rel="noopener">${esc(ex.news.source)}</a></p>`;
  return {
    title: 'Eventos',
    html: `${tabs}<div id="tab-body">${tab === 'news' ? newsHtml : eventsHtml}</div>`,
    mount(el) {
      const box = $('#ev', el);
      if (!box) return;
      let group = groups[0];
      // A search looks in every group; otherwise the chosen group (or every event with stones).
      const show = () => {
        const words = ($('#evq', el).value || '').toLowerCase().split(/\s+/).filter(Boolean);
        const list = words.length ? items.filter((e) => words.every((w) => e.title.toLowerCase().includes(w)))
          : group === '__stones' ? withStones.slice().sort((a, b) => b.stones - a.stones)
          : group === '__guide' ? withGuide : items.filter((e) => e.group === group);
        // Events with a guide open inside the app; the rest go to DokkanStats.
        box.innerHTML = list.length ? list.map((e) => {
          const guide = hasEventDetails(eventId(e));
          return `<a class="ev" href="${esc(guide ? `#/event/${eventId(e)}` : e.url)}" ${guide ? '' : 'target="_blank" rel="noopener"'} title="${esc(e.title)}">
            <img loading="lazy" alt="" src="${esc(e.image)}"><span>${guide ? '<b class="ev-guide">🛡</b> ' : ''}${esc(e.title)}${e.stones ? ` <b class="stones">💎 ${e.stones}</b>` : ''}${words.length ? ` <i class="muted">· ${esc(groupName(e.group))}</i>` : ''}</span></a>`;
        }).join('')
          : '<div class="empty">No hay eventos con ese nombre.</div>';
      };
      el.querySelector('.chips').addEventListener('click', (e) => {
        const c = e.target.closest('.chip');
        if (!c) return;
        el.querySelectorAll('.chips .chip').forEach((x) => x.classList.toggle('on', x === c));
        group = c.dataset.g;
        $('#evq', el).value = '';
        show();
      });
      let t;
      $('#evq', el).addEventListener('input', () => { clearTimeout(t); t = setTimeout(show, 150); });
      show();
    },
  };
};

// ----- Hard events: stages, bosses and what you need to win (data/events/<id>.json) -----

const eventId = (e) => /\/events\/[^/]+\/(\d+)/.exec(e?.url || '')?.[1] || '';
const bossImg = (id) => (id ? `https://assets.dokkanstats.com/assets/global/en/character/thumb/card_${id}_thumb/card_${id}_thumb.png` : '');
const fmtN = (n) => (n ? Number(n).toLocaleString('es-ES') : '–');
const stageLabel = (s) => (s.stage || '').replace(/^Stage\b/i, 'Fase');
const missionsOf = (ev, no) => (ev.missions || []).map((m) => ({ ...m, ...EV.readMission(m) })).filter((m) => m.stage === no);

// Draws an event screen once its data has downloaded (or a message if it can't).
function withEvent(el, id, render) {
  const box = $('#evd', el);
  loadEvent(id).then((ev) => {
    if (!box.isConnected) return;
    box.innerHTML = render(ev);
  }).catch(() => {
    if (box.isConnected) box.innerHTML = '<div class="empty">No se han podido descargar los datos de este evento.<br>Comprueba la conexión y vuelve a intentarlo.</div>';
  });
}

function missionRow(m) {
  const cat = m.category ? `<div class="btns m-btns"><button class="btn small-btn" data-cat-team="${esc(m.category)}">Montar equipo «${esc(m.category)}»</button>
    <a class="btn small-btn" href="#/cards?category=${enc(m.category)}">Ver cartas</a></div>` : '';
  return `<div class="mission"><div class="m-text">${m.text ? esc(m.text) : `<span lang="en">${esc(m.desc || m.name)}</span>`}</div>
    ${m.stones ? `<b class="stones">💎 ${m.stones}</b>` : ''}${cat}</div>`;
}

// "Montar equipo «categoría»" buttons: same as Equipos → Equipo por categoría, with your cards if you have marked any.
function mountMissionButtons(el) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat-team]');
    if (!b) return;
    const r = categoryTeam(b.dataset.catTeam, owned.size > 0);
    if (r.error) { toast(r.error); return; }
    toast(r.note);
    location.hash = '#/team/new';
  });
}

views.event = (params, id) => {
  const item = (store.extra?.events?.items || []).find((e) => eventId(e) === id);
  return {
    title: esc(item?.title || 'Evento'),
    back: true,
    html: '<div id="evd"><div class="empty">Cargando el evento…</div></div>',
    mount(el) {
      mountMissionButtons(el);
      withEvent(el, id, (ev) => {
        if (!item) setTitle(ev.title);
        // Only the Super 2+ stages (and only those difficulties).
        const stages = EV.hardStages(ev);
        const hidden = ev.stages.length - stages.length;
        const general = missionsOf(ev, null);
        const stones = [...general, ...stages.flatMap((s) => missionsOf(ev, EV.stageNo(s.stage)))].reduce((n, m) => n + m.stones, 0);
        const pending = stages.filter((s) => s.diffs.every((d) => !d.battles?.length)).length;
        const row = (s) => {
          const d = s.diffs[s.diffs.length - 1]; // hardest difficulty
          const boss = EV.mainBoss(d);
          const st = missionsOf(ev, EV.stageNo(s.stage)).reduce((n, m) => n + m.stones, 0);
          return `<a class="row stage-row" href="#/stage/${esc(id)}/${esc(d.id)}" data-name="${esc(fold(`${s.stage} ${s.name} ${boss?.name || ''}`))}">
            ${boss?.card ? `<img class="boss-thumb" loading="lazy" alt="" src="${esc(bossImg(boss.card))}">` : '<span class="boss-thumb"></span>'}
            <div class="info"><b>${esc(stageLabel(s))} · ${esc(s.name)}</b>
              <span class="muted small">${s.diffs.map((x) => esc(x.diff)).join(' / ')}${boss ? ` · ${esc(EV.stageSummary(d))}` : ' · sin datos del rival'}</span></div>
            ${st ? `<b class="stones">💎 ${st}</b>` : ''}</a>`;
        };
        return `${ev.image ? `<img alt="" src="${esc(ev.image)}" class="ev-hero">` : ''}
          <p class="small">${stages.length} fase${stages.length !== 1 ? 's' : ''} de dificultad Super 2 o más${stones ? ` · <b class="stones">💎 ${stones}</b> en sus misiones` : ''}.
            Toca una fase para ver cómo es el rival y qué necesitas para ganarle.</p>
          ${hidden ? `<p class="muted small">No salen las ${hidden} fase${hidden > 1 ? 's' : ''} más fácil${hidden > 1 ? 'es' : ''} (Super, Z-Hard o menos).</p>` : ''}
          ${pending ? `<p class="muted small">De ${pending} fase${pending > 1 ? 's' : ''} no hay datos de los rivales: DokkanStats todavía no los tiene o el PC aún no los ha leído (lee unas pocas cada 3 horas).</p>` : ''}
          ${general.length ? `<h2>Misiones de todo el evento</h2><div class="box">${general.map(missionRow).join('')}</div>` : ''}
          <h2>Fases</h2>
          ${stages.length > 12 ? '<input class="search" type="search" id="stq" placeholder="Buscar fase o rival…" autocomplete="off">' : ''}
          <div id="stages">${stages.map(row).join('')}</div>
          <p class="muted small" style="margin-top:20px">Datos de <a href="${esc(ev.url)}" target="_blank" rel="noopener">DokkanStats ↗</a></p>`;
      });
      el.addEventListener('input', (e) => {
        if (e.target.id !== 'stq') return;
        const words = queryTerms(e.target.value);
        el.querySelectorAll('.stage-row').forEach((r) => { r.hidden = !words.every((w) => r.dataset.name.includes(w)); });
      });
    },
  };
};

function enemyBox(e) {
  const { cls, type } = EV.bossType(e.type);
  const t = type.toLowerCase();
  const beh = e.behavior?.rows?.length ? `<table class="stats beh"><tr>${e.behavior.head.map((h) => `<th>${esc(EV.behaviorEs(h))}</th>`).join('')}</tr>
    ${e.behavior.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(EV.behaviorEs(c))}</td>`).join('')}</tr>`).join('')}</table>` : '';
  return `<div class="box boss k-${esc(t)}">
    <div class="boss-head">${e.card ? `<img class="boss-thumb" loading="lazy" alt="" src="${esc(bossImg(e.card))}">` : ''}
      <div><b class="boss-name">${esc(e.name)}</b>${e.times > 1 ? ` <span class="muted">×${e.times}</span>` : ''}
        <div class="badges">${type ? `<span class="badge t-${esc(t)}">${esc(cls === 'Extreme' ? 'Extremo' : cls)} ${esc(type)}</span>` : ''}${e.phase ? `<span class="badge">${esc(EV.phaseName(e.phase))}</span>` : ''}</div></div></div>
    <div class="kv boss-kv"><b>Vida</b><span>${fmtN(e.hp)}</span>
      <b>ATK</b><span>${fmtN(e.atk)}${e.atkBase && e.atkBase !== e.atk ? ` <span class="muted small">(${fmtN(e.atkBase)} sin mejoras)</span>` : ''}</span>
      <b>DEF</b><span>${fmtN(e.def)}</span>
      ${e.dr ? `<b>Reduce el daño</b><span>${e.dr}%</span>` : ''}
      ${e.attacks ? `<b>Ataques por turno</b><span>${esc(EV.behaviorEs(e.attacks))}</span>` : ''}</div>
    ${e.immune.length ? `<h3>Inmune a</h3><div class="tags immune">${e.immune.map((x) => `<span>${esc(EV.immuneName(x))}</span>`).join('')}</div>` : ''}
    ${e.skills.length ? `<h3>Habilidades</h3><ul class="boss-skills">${e.skills.map((x) => { const es = EV.skillEs(x); return `<li>${es ? esc(es) : `<span lang="en">${esc(x)}</span>`}</li>`; }).join('')}</ul>` : ''}
    ${e.supers.length || e.normal ? `<h3>Cuánto pega <span class="muted small">(antes de tu defensa)</span></h3><div class="kv boss-kv">
      ${e.supers.map((x) => `<b>${esc(x.name || 'Súper ataque')}</b><span>${fmtN(x.dmg)}${x.pct ? ` <span class="muted small">(${x.pct}% de su ATK)</span>` : ''}</span>`).join('')}
      ${e.normal ? `<b>Ataque normal</b><span>${fmtN(e.normal)}</span>` : ''}</div>` : ''}
    ${beh ? `<h3>Qué hace cada turno</h3>${beh}` : ''}
  </div>`;
}

function adviceBox(diff) {
  const list = EV.stageAdvice(diff);
  if (!list.length) return '';
  const icon = { good: '<span class="adv-i good">✓</span>', bad: '<span class="adv-i bad">✗</span>', info: '<span class="adv-i info">•</span>' };
  const fxTags = (a) => (a.kind !== 'bad' && a.fx.length ? `<div class="tags fx-tags">${a.fx.map((f) => `<a href="#/cards?fx=${enc(f)}">${esc(FX.EFFECT_LABEL[f] || f)}</a>`).join('')}</div>` : '');
  return `<div class="box guide win-guide"><div class="g-head"><h2>Qué necesitas para ganar</h2></div>
    <ul class="win-list">${list.map((a) => `<li class="${a.kind}">${icon[a.kind]}<div>${a.text}${fxTags(a)}</div></li>`).join('')}</ul>
    <p class="muted small">Sale de los datos del rival. Toca un efecto para ver las cartas que lo tienen (con «★ Mis cartas», solo las tuyas).</p></div>`;
}

views.stage = (params, arg) => {
  const [id, diffId] = arg.split('/');
  return {
    title: 'Fase',
    back: true,
    html: '<div id="evd"><div class="empty">Cargando la fase…</div></div>',
    mount(el) {
      mountMissionButtons(el);
      withEvent(el, id, (ev) => {
        // Only Super 2+ difficulties; a link to an easier one shows the hardest of its stage.
        const stage = EV.hardStages(ev).find((s) => ev.stages.some((o) => o.stage === s.stage && o.diffs.some((d) => d.id === diffId)));
        if (!stage) return '<div class="empty">Esta fase no tiene dificultad Super 2 o más, o ya no está en el evento.</div>';
        const d = stage.diffs.find((x) => x.id === diffId) || stage.diffs[stage.diffs.length - 1];
        setTitle(`${stageLabel(stage)} · ${stage.name}`);
        const missions = missionsOf(ev, EV.stageNo(stage.stage));
        const battles = d.battles || [];
        // Few battles: show them one by one. Survival stages (dozens of battles): each enemy once, with ×N.
        const rivals = !battles.length ? '<div class="empty">No hay datos de los rivales de esta fase: DokkanStats todavía no los tiene o el PC aún no los ha leído.</div>'
          : battles.length <= 6 ? battles.map((b, i) => `${battles.length > 1 ? `<h2>Combate ${i + 1}</h2>` : ''}${EV.enemiesOf({ battles: [b] }).map(enemyBox).join('')}`).join('')
          : EV.enemiesOf(d).map(enemyBox).join('');
        stageCtx = { boss: PW.bossOf(EV.enemiesOf(d)), cats: [...new Set(missions.map((m) => m.category).filter(Boolean))], name: `${stageLabel(stage)} · ${stage.name}` };
        stageTeamPrefs.cat = '';
        setTimeout(() => drawStageTeam(el), 30);
        return `<p class="small muted" style="margin-top:0"><a href="#/event/${esc(id)}">${esc(ev.title)}</a></p>
          ${stage.diffs.length > 1 ? `<div class="seg" id="diffs">${stage.diffs.map((x) => `<button data-d="${esc(x.id)}" class="${x.id === diffId ? 'on' : ''}">${esc(x.diff)}</button>`).join('')}</div>`
            : `<p><span class="badge">${esc(d.diff)}</span></p>`}
          ${adviceBox(d)}
          ${battles.length ? '<div id="stage-team"><h2>Equipo para este combate</h2><div class="empty">Calculando el mejor equipo…</div></div>' : ''}
          ${missions.length ? `<h2>Misiones de esta fase</h2><div class="box">${missions.map(missionRow).join('')}</div>` : ''}
          <h2>Rivales</h2>${rivals}
          <p class="muted small" style="margin-top:20px"><a href="${esc(d.url)}" target="_blank" rel="noopener">Ver en DokkanStats ↗</a> (con su simulador de combate)</p>`;
      });
      el.addEventListener('click', (e) => {
        const b = e.target.closest('#diffs [data-d]');
        if (b && !b.classList.contains('on')) location.replace(`#/stage/${id}/${b.dataset.d}`);
        const m = e.target.closest('#stage-team [data-pool]');
        if (m) { stageTeamPrefs.pool = m.dataset.pool; saveStageTeamPrefs(); drawStageTeam(el); }
        const c = e.target.closest('#stage-team [data-scat]');
        if (c) { stageTeamPrefs.cat = c.dataset.scat; drawStageTeam(el); }
        if (e.target.closest('#st-open')) openStageTeam(el);
      });
    },
  };
};

// ----- «Equipo para este combate»: the best team against the stage's boss (teams.js teamForBoss, power.js) -----
let stageCtx = null; // { boss, cats, name } of the stage on screen
const STAGE_TEAM_KEY = storageName('stageTeam');
const stageTeamPrefs = (() => { try { return { pool: localStorage.getItem(STAGE_TEAM_KEY) || '', cat: '' }; } catch { return { pool: '', cat: '' }; } })();
function saveStageTeamPrefs() { try { localStorage.setItem(STAGE_TEAM_KEY, stageTeamPrefs.pool); } catch { /* private mode */ } }
const dots = (n) => `<span class="dots" aria-label="${n} de 5">${'●'.repeat(n)}<i>${'●'.repeat(5 - n)}</i></span>`;
const level = (x, steps) => 1 + steps.filter((t) => x >= t).length;
let stageResult = null;

function drawStageTeam(el) {
  const box = $('#stage-team', el);
  if (!box || !stageCtx?.boss) return;
  const fighters = [...store.cards.values()].filter(T.isFighter);
  const mine = fighters.filter((c) => owned.has(c.page));
  const useMine = stageTeamPrefs.pool ? stageTeamPrefs.pool === 'mine' && mine.length : mine.length >= 7;
  const cat = stageTeamPrefs.cat;
  const pool = (useMine ? mine : fighters).filter((c) => !cat || c.categories.includes(cat));
  const r = pool.length ? T.teamForBoss(pool, stageCtx.boss, { fxMap: store.linkFx }) : null;
  stageResult = r;
  const boss = stageCtx.boss;
  const seg = `<div class="seg st-seg"><button data-pool="mine" class="${useMine ? 'on' : ''}" ${mine.length ? '' : 'disabled'}>★ Mis cartas${mine.length ? ` (${mine.length})` : ''}</button><button data-pool="all" class="${useMine ? '' : 'on'}">Todas las cartas</button></div>`;
  const cats = stageCtx.cats.length ? `<div class="chips st-cats"><button class="chip ${cat ? '' : 'on'}" data-scat="">Sin condición</button>${stageCtx.cats.map((c) => `<button class="chip ${c === cat ? 'on' : ''}" data-scat="${esc(c)}">Solo «${esc(c)}»</button>`).join('')}</div>` : '';
  if (!r) {
    box.innerHTML = `<h2>Equipo para este combate</h2>${seg}${cats}<div class="empty">${cat ? `No ${useMine ? 'tienes' : 'hay'} cartas de «${esc(cat)}».` : 'No hay cartas para elegir.'}</div>`;
    return;
  }
  const evals = new Map(r.team.filter(Boolean).map((c) => [c, PW.evaluate(PW.profile(c), boss, r.boosts.get(c), T.linkBonus(c, r.team, store.linkFx))]));
  const maxDealt = Math.max(...[...evals.values()].map((e) => e.dealt), 1);
  const ref = boss.superHit * 0.1 + 1;
  const row = (c, i) => {
    if (!c) return `<div class="st-row empty-slot"><span class="role">${i + 1}</span><span class="muted small">Sin más cartas${cat ? ` de «${esc(cat)}»` : ''}</span></div>`;
    const e = evals.get(c);
    const tank = level(ref / (ref + e.taken), [0.35, 0.55, 0.75, 0.9]);
    const hit = level(e.dealt / maxDealt, [0.2, 0.4, 0.6, 0.8]);
    const role = i === 0 ? '<span class="role l">L</span>' : i === T.SLOTS - 1 ? '<span class="role f">A</span>' : '';
    const lead = r.boosts.get(c) ? `líder +${Math.round(r.boosts.get(c) * 50)}%` : "el líder no le da bonus";
    return `<a class="st-row" href="#/card/${enc(c.page)}">
      <img class="st-thumb k-${esc((c.type || '').toLowerCase())}" loading="lazy" alt="" src="${esc(cardImg(c))}" data-fallback="${esc(c.image || '')}">
      <span class="st-main"><b>${role}${esc(c.name)}</b><span class="muted small">${esc(c.rarity)} ${esc(c.cls === 'Extreme' ? 'Extremo' : c.cls)} ${esc(c.type)} · ${(c.released || '').slice(0, 4)}${c.dates?.glbSeza ? ` (SEZA ${c.dates.glbSeza.slice(0, 4)})` : c.dates?.glbEza ? ` (EZA ${c.dates.glbEza.slice(0, 4)})` : ''} · ${lead}${owned.has(c.page) ? ' · ★ tuya' : ''}</span>
        <span class="st-tags">${PW.isOutdated(c) ? '<i class="bad">antigua</i>' : ''}${r.links.get(c)?.length ? `<i class="lk" title="${esc(r.links.get(c).join(', '))}">${pl(r.links.get(c).length, 'link')} con el equipo</i>` : ''}${PW.notes(c, boss).map((n) => `<i class="${/desventaja/.test(n) ? 'bad' : ''}">${esc(n)}</i>`).join('')}</span></span>
      <span class="st-lv"><span>Aguante ${dots(tank)}</span><span>Daño ${dots(hit)}</span></span></a>`;
  };
  // Other good picks: the best units not in the team (any leader), one per name.
  const inTeam = new Set(r.team.filter(Boolean).map((c) => c.name));
  const others = [];
  for (const c of [...pool].sort((a, b) => PW.power(b, boss) - PW.power(a, boss))) {
    if (inTeam.has(c.name) || (!r.usedOld && PW.isOutdated(c))) continue;
    inTeam.add(c.name); others.push(c);
    if (others.length === 6) break;
  }
  box.innerHTML = `<h2>Equipo para este combate</h2>${seg}${cats}
    <div class="box st-team">${r.team.map(row).join('')}
      <div class="btns"><button class="btn primary" id="st-open">Abrir en Equipos</button></div></div>
    ${r.usedOld ? `<div class="box small note-old">⚠ ${useMine ? 'No tienes' : 'No hay'} bastantes cartas al día${cat ? ` de «${esc(cat)}»` : ''} (salidas o con EZA o Super EZA en los últimos 3 años), así que el equipo lleva alguna <b>antigua</b>: puede que no aguante los golpes de este rival.</div>` : ''}
    <p class="muted small">Elegido por lo que de verdad aguanta y pega cada carta contra este rival: sus estadísticas, su pasiva (también lo que acumula durante el combate y lo que gana por orbe), reducción de daño, guardia, esquiva, críticos, ataques adicionales, súper ataque y el tipo, con el bonus que le da el líder y lo que le dan sus <b>links</b> con el resto del equipo. Solo usa cartas al día (salidas o con EZA o Super EZA en los últimos 3 años). Es una estimación: no cuenta el potencial oculto ni los objetos.${useMine ? '' : ' Toca «★ Mis cartas» para usar solo las tuyas.'}</p>
    ${others.length ? `<h2>Otras buenas opciones</h2><div class="grid">${others.map(tile).join('')}</div>` : ''}`;
}

function openStageTeam() {
  if (!stageResult) return;
  editing = { ...newTeam(), name: `Equipo · ${stageCtx.name}`.slice(0, 60), ids: stageResult.team.map((c) => c?.page || null) };
  editing.order = T.optimizeFormation(teamCards(), [...T.DEFAULT_ORDER]).order;
  toast('Equipo montado. Revísalo y pulsa Guardar');
  location.hash = '#/team/new';
}

// ----- Tier list (DokkanStats community votes) -----

const TREND = { up: '<span class="trend up" title="Sube">▲</span>', down: '<span class="trend down" title="Baja">▼</span>', same: '' };

function tierTile(u) {
  const c = cardById(u.cardId, u.title, u.name);
  const img = c ? cardImg(c) : `https://assets.dokkanstats.com/assets/global/en/character/thumb/card_${u.cardId}_thumb/card_${u.cardId}_thumb.png`;
  const href = c ? `#/card/${enc(c.page)}` : `https://dokkanstats.com/en/cards/${u.id}/`;
  return `<a class="tile k-${esc((c?.type || '').toLowerCase())}" href="${esc(href)}" ${c ? '' : 'target="_blank" rel="noopener"'} title="${esc(u.title)}">
    <span class="pic"><img class="thumb" loading="lazy" alt="" src="${esc(img)}" data-fallback="${esc(c?.image || '')}">${rtTag(c)}</span>${TREND[u.trend] || ''}
    <div class="nm">${esc(u.name)}</div></a>`;
}

views.tierlist = () => {
  const tl = store.extra?.tierlist;
  if (!tl?.tiers?.length) return { title: 'Tier list', html: cardTabs('#/tierlist') + noExtra() };
  return {
    title: 'Tier list',
    html: `${cardTabs('#/tierlist')}<p class="muted small">Las mejores cartas LR y UR según los votos de la comunidad de
      <a href="${esc(tl.url)}" target="_blank" rel="noopener">${esc(tl.source)}</a>. ▲▼ = sube o baja respecto a la última vez.</p>
      ${tl.tiers.map((t) => `<h2><span><span class="tier-badge">${esc(t.tier)}</span> <span class="muted small">puestos ${esc(t.ranks)}</span></span></h2>
        <div class="grid">${t.units.map(tierTile).join('')}</div>`).join('')}
      ${tl.updated ? `<p class="muted small">Última vez que cambió: ${fmtDate(tl.updated)}</p>` : ''}`,
  };
};

// ----- Team builder -----
// The team being edited lives in `editing` while you move between the editor and the card picker.

let editing = null; // { id, name, ids: [7 card ids or null], history: [previous ids], fromList }
const teamCards = () => editing.ids.map((id) => (id ? store.cards.get(id) || null : null));
const newTeam = () => ({ id: String(Date.now()), name: 'Equipo nuevo', ids: Array(T.SLOTS).fill(null), history: [] });
let allCats = null;
const knownCategories = () => (allCats ||= new Set([...store.cards.values()].flatMap((c) => c.categories)));

// Every change goes through here so it can be undone.
// Remembers the team as it is now (cards and formation), so the next change can be undone.
function snapshot() {
  (editing.history ||= []).push({ ids: [...editing.ids], order: editing.order ? [...editing.order] : null });
  if (editing.history.length > 30) editing.history.shift();
}
function undoTeam() {
  const prev = editing.history?.pop();
  if (!prev) return;
  editing.ids = prev.ids;
  if (prev.order) editing.order = prev.order;
  route();
}
function changeTeam(fn) {
  snapshot();
  fn(editing.ids);
  route();
}

// "Equipo por categoría": the best team using only one category (for category-restricted events).
const CAT_TEAM_KEY = storageName('categoryTeam');
function lastCatTeam() { try { return localStorage.getItem(CAT_TEAM_KEY) || ''; } catch { return ''; } }
function categoryTeam(cat, mineOnly) {
  const inCat = [...store.cards.values()].filter((c) => T.isFighter(c) && c.categories.includes(cat));
  const pool = mineOnly ? inCat.filter((c) => owned.has(c.page)) : inCat;
  if (!pool.length) return { error: mineOnly ? `No tienes ninguna carta de «${cat}». Quita «Solo con mis cartas» para verlo con todas.` : `No hay cartas de «${cat}».` };
  // Leader: the card of the pool that boosts the most of the pool, the most. Friend: same idea with every card of the category.
  const leader = T.suggestLeaders(pool, pool, 1)[0]?.card || null;
  const friend = T.suggestLeaders(pool, inCat, 1)[0]?.card || leader;
  const team = T.autoFill([leader, null, null, null, null, null, friend], pool);
  editing = { ...newTeam(), name: `Equipo ${cat}`, ids: team.map((c) => c?.page || null) };
  editing.order = T.optimizeFormation(teamCards(), [...T.DEFAULT_ORDER]).order;
  const n = team.slice(0, T.SLOTS - 1).filter(Boolean).length;
  return { note: n < T.SLOTS - 1 ? `Solo hay ${n} carta${n > 1 ? 's' : ''} de «${cat}»${mineOnly ? ' entre las tuyas' : ''}: el resto queda libre` : `Equipo «${cat}» montado. Revísalo y pulsa Guardar` };
}

function deleteTeam(id) {
  T.saveTeams(T.loadTeams().filter((t) => t.id !== id));
  if (editing?.id === id) editing = null;
}

views.teams = () => {
  if (!store.cards.size) return firstRunView();
  const list = T.loadTeams();
  const row = (t, i) => {
    const cards = t.ids.map((id) => (id ? store.cards.get(id) : null));
    const leader = cards[0];
    return `<div class="team-row">
      <a class="row" href="#/team/${i}">
        ${leader ? `<img class="banner-img sq" alt="" src="${esc(cardImg(leader))}">` : '<span class="mini-empty big"></span>'}
        <div class="info"><b>${esc(t.name)}</b>
          <span class="muted small">${cards.filter(Boolean).length}/7 cartas · coste ${T.summary(cards).cost}${cards.some(Boolean) ? ` · sinergia ${T.synergy(cards, T.arrange(cards, t.order), { known: knownCategories(), tierOf }).total}` : ''}</span>
          <div class="minis">${cards.slice(1).map((c) => c ? `<img loading="lazy" alt="" src="${esc(cardImg(c))}">` : '<span class="mini-empty"></span>').join('')}</div>
        </div></a>
      <button class="icon-btn danger" data-del="${esc(t.id)}" aria-label="Borrar ${esc(t.name)}">🗑</button>
    </div>`;
  };
  return {
    title: 'Equipos',
    html: `<div class="btns" style="margin-top:0"><a class="btn primary" href="#/team/new?fresh">+ Nuevo equipo</a></div>
      <h2>Equipo por categoría</h2>
      <div class="box cat-team">
        <p class="small" style="margin-top:0">Para los eventos que solo dejan usar una categoría: elige cuál y la app monta el mejor equipo con un líder de esa categoría.</p>
        <select id="ct-cat" aria-label="Categoría"><option value="">Elige una categoría…</option>
          ${allCategories().map(([k, n]) => `<option value="${esc(k)}" ${k === lastCatTeam() ? 'selected' : ''}>${esc(k)} (${n})</option>`).join('')}</select>
        ${owned.size ? '<label class="check"><input type="checkbox" id="ct-mine" checked> Solo con mis cartas <span class="muted small">(el amigo puede ser cualquiera)</span></label>' : '<p class="muted small">Marca tus cartas con ☆ La tengo para montarlo solo con las tuyas.</p>'}
        <div class="btns"><button class="btn primary" id="ct-go">Montar equipo</button></div>
      </div>
      ${list.length ? `<h2>Mis equipos <span class="muted small">${list.length}</span></h2>${list.map(row).join('')}`
        : '<div class="empty">Todavía no tienes equipos.<br>Crea uno: elige un líder y la app te recomienda las mejores cartas para él, o pulsa «Completar» y lo monta ella.</div>'}
      <p class="muted small">Los equipos se guardan en este móvil. Usa «Compartir» para pasarlos a otro dispositivo.</p>`,
    mount(el) {
      $('#ct-go', el).addEventListener('click', () => {
        const cat = $('#ct-cat', el).value;
        if (!cat) { toast('Elige primero una categoría'); $('#ct-cat', el).focus(); return; }
        try { localStorage.setItem(CAT_TEAM_KEY, cat); } catch { /* storage unavailable */ }
        const r = categoryTeam(cat, !!$('#ct-mine', el)?.checked);
        if (r.error) { toast(r.error); return; }
        toast(r.note);
        location.hash = '#/team/new';
      });
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-del]');
        if (!b) return;
        const t = T.loadTeams().find((x) => x.id === b.dataset.del);
        if (t && confirm(`¿Borrar el equipo «${t.name}»? No se puede deshacer.`)) { deleteTeam(t.id); toast('Equipo borrado'); route(); }
      });
    },
  };
};

// Tier list position -> 0..1 rating, for the synergy score.
const TIER_SCORE = { 'S++': 1, 'S+': 0.95, S: 0.9, 'S-': 0.85, 'A+': 0.8, A: 0.75, 'A-': 0.7, 'B+': 0.65, B: 0.6, 'B-': 0.55 };
function tierOf(card) {
  for (const t of store.extra?.tierlist?.tiers || []) {
    if (t.units.some((u) => u.cardId === card.id || (card.awakensFrom || []).includes(u.cardId))) return TIER_SCORE[t.tier] ?? 0.6;
  }
  return null;
}

const shareUrl = () => `${location.origin}${location.pathname}#/team/new?c=${T.encodeTeam(editing.ids)}&o=${(editing.order || T.DEFAULT_ORDER).join('')}`;

views.team = (params, which) => {
  if (!store.cards.size) return firstRunView();
  const saved = T.loadTeams();
  // "?c=" = team opened from a share link; "?fresh" = "New team" button. Both are then dropped from
  // the address so coming back from the card picker keeps the team being edited.
  if (params.get('c') || params.has('fresh')) {
    editing = params.get('c') ? { ...newTeam(), name: 'Equipo compartido', ids: T.decodeTeam(params.get('c')) } : newTeam();
    const o = (params.get('o') || '').split('').map(Number);
    if (o.length === T.SLOTS && new Set(o).size === T.SLOTS && o.every((n) => n >= 0 && n < T.SLOTS)) editing.order = o;
    history.replaceState(null, '', '#/team/new');
  } else if (/^\d+$/.test(which) && saved[+which] && (!editing || editing.id !== saved[+which].id)) {
    editing = { ...saved[+which], ids: [...saved[+which].ids], order: saved[+which].order ? [...saved[+which].order] : null, history: [], fromList: true };
  }
  if (!editing) editing = newTeam();
  editing.order ||= [...T.DEFAULT_ORDER];

  const all = [...store.cards.values()].filter(T.isFighter);
  const team = teamCards();
  const order = editing.order;
  const units = T.arrange(team, order);
  const leader = team[0], friend = team[T.SLOTS - 1];
  const lc = leader ? T.leaderClauses(leader) : [];
  const fc = friend ? T.leaderClauses(friend) : [];
  const filled = team.filter(Boolean).length;
  const members = team.slice(1, T.SLOTS - 1);
  const known = knownCategories();
  const view = T.unitLinkView(units, store.linkFx);
  const syn = T.synergy(team, units, { known, tierOf });
  const lStats = T.leaderStats(leader, team), fStats = T.leaderStats(friend, team);
  const own = team.slice(0, T.SLOTS - 1).filter(Boolean).map((c) => c.name);
  const dupes = [...new Set(own.filter((n, k) => own.indexOf(n) !== k))];
  const hasFx = Object.keys(store.linkFx || {}).length > 0;
  const tab = editing.tab || 'summary';
  // Leaders whose boost needs a certain team ("when team includes all five Types"): say when it's missing.
  const needText = (n) => (n.classes ? 'cartas Super y Extreme a la vez' : `los 5 tipos${n.cls ? ` ${n.cls}` : ''} (AGL, TEQ, INT, STR y PHY)`);
  const unmetNotes = [[leader, lc, 'El líder'], [friend, fc, 'El amigo']].flatMap(([c, cl, who], k) => {
    if (!c || (k === 1 && friend === leader && leader)) return [];
    const miss = cl.filter((x) => x.needs && !T.teamMeets(x.needs, team));
    if (!miss.length) return [];
    const lost = miss.reduce((n, x) => n + x.atk, 0);
    return [`${who} pide un equipo con ${[...new Set(miss.map((x) => needText(x.needs)))].join(' y ')}. Con estas cartas no se cumple y pierde ${lost}% de ATK${friend === leader ? ' (y el amigo igual)' : ''}.`];
  });

  // --- leader / friend boxes ---
  const targets = (clauses) => [...new Set(clauses.filter((c) => !c.extra).flatMap((c) => [
    ...c.categories.filter((x) => known.has(x)), ...c.types.map((t) => (c.cls ? c.cls + ' ' : '') + t),
    ...(c.classOnly ? [`Clase ${c.cls}`] : []), ...(c.all ? ['Todos'] : [])]))];
  const leadBox = (c, clauses, stats, slotIdx, label) => `<button class="lead-box2" data-slot="${slotIdx}">
      <span class="lb-label">${label}</span>
      ${c ? `<img alt="" src="${esc(cardImg(c))}"><span class="lb-team">Equipo: +${stats?.total || 0}%</span>
        <span class="lb-targets">${targets(clauses).slice(0, 3).map((t) => `<i>${esc(t)}</i>`).join('')}</span>` : '<span class="plus">+</span>'}
    </button>`;

  // --- formation board ---
  const cell = (pos) => {
    const c = units[pos];
    const slotIdx = order[pos];
    const v = view[pos];
    const lv = c && leader ? T.coverage(leader, c, lc, team) : null;
    const fv = c && friend ? T.coverage(friend, c, fc, team) : null;
    const role = slotIdx === 0 ? '<span class="role l">L</span>' : slotIdx === T.SLOTS - 1 ? '<span class="role f">A</span>' : '';
    if (!c) return `<button class="fcell empty" data-pos="${pos}" style="grid-area:p${pos}"><span class="plus">+</span></button>`;
    return `<button class="fcell tb-${c.type.toLowerCase()}" data-pos="${pos}" style="grid-area:p${pos}">
      <span class="fimg"><img alt="" src="${esc(cardImg(c))}">${role}${rtTag(c)}</span>
      <span class="fbadges">
        <i class="${lv?.covered ? 'b-ok' : 'b-no'}">L ${lv?.covered ? lv.pct + '%' : '—'}</i>
        <i class="${fv?.covered ? 'b-ok' : 'b-no'}">A ${fv?.covered ? fv.pct + '%' : '—'}</i>
      </span>
      <span class="fbadges">${hasFx ? `<i class="b-atk">ATK ${v.atk}%</i><i class="b-def">DEF ${v.def}%</i><i class="b-ki">Ki +${v.ki}</i>` : `<i class="b-lk">${pl(v.names.length, 'link')}</i>`}</span>
    </button>`;
  };

  // --- tabs ---
  const ring = (n) => `<svg class="ring" viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="ring-bg"/>
    <circle cx="40" cy="40" r="34" class="ring-fg ${n >= 85 ? 'hi' : n >= 65 ? 'mid' : 'lo'}" stroke-dasharray="${(n / 100) * 213.6} 213.6" transform="rotate(-90 40 40)"/>
    <text x="40" y="47" text-anchor="middle">${n}</text></svg>`;
  const bar = (label, n) => `<div class="sbar"><span>${label}</span><span class="bar-track"><span class="${n >= 85 ? 'hi' : n >= 65 ? 'mid' : 'lo'}" style="width:${n}%"></span></span><b>${n}</b></div>`;
  const mk = T.teamMakeup(team);
  const sum = T.summary(team);
  const tl = T.teamLinks(team);
  const cats = T.sharedCategories(team);
  const thumbs = (list) => list.map((u) => `<img alt="" loading="lazy" src="${esc(cardImg(u))}">`).join('');
  const summaryTab = !filled ? '<p class="muted">Añade cartas para ver el resumen.</p>' : `
    <div class="box syn">${ring(syn.total)}<div class="syn-bars">
      ${bar('Cobertura del líder', syn.parts.coverage)}${bar('Calidad de links', syn.parts.links)}
      ${bar('Condiciones de pasiva', syn.parts.passive)}${bar('Apoyo', syn.parts.support)}${bar('Valoración (tier list)', syn.parts.rating)}</div></div>
    <p class="muted small">Sinergia calculada con la cobertura de líder y amigo, los links activos en cada turno, las categorías que piden las pasivas, el apoyo entre unidades y la tier list.</p>
    ${leader || friend ? `<h3 class="sec">Habilidades de líder</h3>
      ${[[leader, lStats, 'L'], [friend, fStats, 'A']].filter(([c]) => c).map(([c, s, k]) => `<div class="box lb-row"><span class="role ${k === 'L' ? 'l' : 'f'}">${k}</span>
        <div><b>mín ${s.min}% · media ${s.avg}%</b><div class="small muted">${c.leader.seza || c.leader.eza || c.leader.base}</div></div></div>`).join('')}` : ''}
    <div class="mk-grid">
      <div class="box"><span class="muted small">Coste</span><b>${sum.cost}</b></div>
      <div class="box"><span class="muted small">Tipos</span><span>${Object.entries(sum.types).filter(([, n]) => n).map(([t, n]) => `<i class="type t-${t.toLowerCase()}">${t} ${n}</i>`).join(' ')}</span></div>
      <div class="box"><span class="muted small">Rareza</span><span>${Object.entries(mk.rarity).map(([r, n]) => `<i class="badge ${r.toLowerCase()}">${r} ${n}</i>`).join(' ')}</span></div>
      <div class="box"><span class="muted small">Despertar</span><span>EZA ${mk.eza}/${mk.count} · SEZA ${mk.seza}/${mk.count}</span></div>
    </div>
    <div class="seg sub" id="subtab"><button data-s="links" class="${editing.sub !== 'cats' ? 'on' : ''}">Links (${tl.shared.length})</button><button data-s="cats" class="${editing.sub === 'cats' ? 'on' : ''}">Categorías (${cats.length})</button></div>
    ${editing.sub === 'cats'
      ? `<div class="box bars">${cats.map((c) => `<a class="bar" href="#/cards?category=${enc(c.name)}"><span class="bar-name">${esc(c.name)}</span><span class="bar-track"><span style="width:${Math.round((c.count / T.SLOTS) * 100)}%"></span></span><b>${c.count}/7</b></a>`).join('')}</div>`
      : `<h3 class="sec">Links compartidos (${tl.shared.length})</h3>${tl.shared.map((l) => `<div class="box link-row"><div class="lr-head"><span class="lv">Lv10</span><b>${esc(l.name)}</b><span class="${l.count >= 6 ? 'ok' : l.count >= 4 ? 'warn' : 'muted'}">${l.count}/7</span></div>
          ${store.linkFx[l.name] ? `<div class="small muted">${esc(store.linkFx[l.name])}</div>` : ''}<div class="lr-units">${thumbs(l.units)}</div></div>`).join('')}
        ${tl.unused.length ? `<h3 class="sec">Links sin usar (${tl.unused.length})</h3><div class="tags">${tl.unused.map((l) => `<span title="${esc(store.linkFx[l.name] || '')}">${esc(l.name)}</span>`).join('')}</div>` : ''}`}`;

  const rotTab = filled < 2 ? '<p class="muted">Añade más cartas para ver las rotaciones.</p>' : T.combos(units).map((c) => {
    const chip = (a, b) => { const n = a && b ? T.sharedLinks(a, b).length : 0; return `<span class="lk ${n >= 4 ? 'hi' : n ? 'mid' : ''}">${n}</span>`; };
    const unitBox = (u) => {
      if (!u) return '<span class="rc"><span class="mini-empty"></span></span>';
      const t = T.linkTotals(c.active.get(u) || [], store.linkFx);
      return `<span class="rc"><img alt="" src="${esc(cardImg(u))}">${hasFx ? `<i class="b-atk">ATK ${t.atk}%</i><i class="b-def">DEF ${t.def}%</i><i class="b-ki">Ki +${t.ki}</i>` : `<i class="b-lk">${(c.active.get(u) || []).length}</i>`}</span>`;
    };
    const [a, m, b] = c.line;
    return `<div class="box rot"><div class="rot-head"><b>Rotación ${c.rotation} · Floater ${c.floater}</b><span class="ok">${pl(c.total, 'link')}</span></div>
      <div class="rot-line">${unitBox(a)}${chip(a, m)}${unitBox(m)}${chip(m, b)}${unitBox(b)}</div></div>`;
  }).join('');

  const unitsTab = !filled ? '' : team.map((c, i) => {
    if (!c) return '';
    const l = leader ? T.coverage(leader, c, lc, team) : null;
    const f = friend ? T.coverage(friend, c, fc, team) : null;
    const checks = T.passiveCategoryChecks(team, c, known);
    const support = T.supportLines(c);
    const pctTxt = (v) => (v ? (v.covered ? `<span class="ok">+${v.pct}%${v.ki ? ` Ki +${v.ki}` : ''}</span>` : '<span class="no">no</span>') : '—');
    return `<details class="unit"><summary><img alt="" src="${esc(cardImg(c))}">
        <span class="u-main"><b>${esc(c.name)}</b><span class="small muted">${T.SLOT_NAMES[i]} · ${c.rarity} ${c.cls} ${c.type}</span></span>
        <span class="u-cov small">L ${pctTxt(l)}<br>A ${pctTxt(f)}</span></summary>
      ${checks.length ? `<div class="small"><b>Su pasiva pide aliados de:</b><div class="tags">${checks.map((k) => `<span class="${k.allies ? 'chk-y' : 'chk-n'}">${k.allies ? '✓' : '✗'} ${esc(k.name)}${k.allies ? ` (${k.allies})` : ''}</span>`).join('')}</div></div>` : ''}
      ${support.length ? `<div class="small"><b>Apoyo al equipo:</b><ul>${support.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>` : ''}
      <a class="small" href="#/card/${enc(c.page)}">Ver ficha completa →</a></details>`;
  }).join('');

  // --- assistant panel ---
  let assist = '';
  const emptySlot = team.findIndex((c, k) => !c && k > 0 && k < T.SLOTS - 1);
  if (!leader && members.some(Boolean)) {
    const sug = T.suggestLeaders(members, all, 6);
    const n = members.filter(Boolean).length;
    assist = sug.length ? `<h2>Líderes para estas cartas</h2><div class="reco">${sug.map((s) => `
      <button class="reco-card" data-lead="${esc(s.card.page)}"><img alt="" src="${esc(cardImg(s.card))}">
        <b>${esc(s.card.name)}</b><span class="ok">Cubre ${s.covered}/${n}</span><span class="muted">${leaderStrength(s.card)}%</span></button>`).join('')}</div>` : '';
  } else if (!leader) {
    assist = '<div class="hint">👉 Toca <b>Líder</b> para empezar. Después te recomiendo las cartas que mejor encajan, o pulsa <b>Completar</b> y monto el equipo entero. <b>Aleatorio</b> crea uno al azar.</div>';
  } else if (emptySlot >= 0) {
    const rec = T.recommend(team, all, 10, emptySlot);
    assist = rec.length ? `<h2>Recomendadas para tu equipo <span class="muted small hint">toca para añadir</span></h2><div class="reco">${rec.map((r) => `
      <button class="reco-card" data-add="${esc(r.card.page)}"><img alt="" src="${esc(cardImg(r.card))}">
        <b>${esc(r.card.name)}</b>
        <span class="ok">+${r.lead?.covered ? r.lead.pct : r.friend?.pct || 0}%</span>
        <span class="muted">${pl(r.links, 'link')}${r.helps ? ' · ✓ pasiva' : ''}</span></button>`).join('')}</div>` : '';
  }

  return {
    title: 'Equipo',
    back: true,
    html: `
      <input class="search team-name" id="tname" value="${esc(editing.name)}" maxlength="40" aria-label="Nombre del equipo">
      <div class="toolbar-btns">
        <button class="tbtn" id="undo" ${editing.history?.length ? '' : 'disabled'}>↶<span>Deshacer</span></button>
        <button class="tbtn accent" id="fill" ${filled < T.SLOTS ? '' : 'disabled'}>✨<span>Completar</span></button>
        <button class="tbtn" id="opt" ${filled >= 4 ? '' : 'disabled'}>⚙<span>Optimizar</span></button>
        <button class="tbtn" id="rand">🎲<span>Aleatorio</span></button>
        <button class="tbtn" id="save">💾<span>Guardar</span></button>
        <button class="tbtn" id="share" ${filled ? '' : 'disabled'}>↗<span>Compartir</span></button>
        ${editing.fromList ? '<button class="tbtn danger" id="del">🗑<span>Borrar</span></button>' : ''}
      </div>
      <div class="leads2">${leadBox(leader, lc, lStats, 0, 'LÍDER')}${leadBox(friend, fc, fStats, T.SLOTS - 1, 'AMIGO')}</div>
      <div class="board-wrap">
        <div class="board">
          <span class="blabel" style="grid-area:h1">ROTACIÓN 1</span>
          <span class="blabel" style="grid-area:h2">ROTACIÓN 2</span>
          <span class="blabel fl" style="grid-area:hf">FLOATERS</span>
          ${[0, 1, 2, 3, 4, 5, 6].map(cell).join('')}
        </div>
        <svg class="board-lines" aria-hidden="true"></svg>
      </div>
      <div id="slot-actions"></div>
      ${dupes.length ? `<p class="small warn">⚠ No se pueden llevar dos cartas con el mismo nombre: ${dupes.map(esc).join(', ')}</p>` : ''}
      ${unmetNotes.map((t) => `<p class="small warn">⚠ ${t}</p>`).join('')}
      ${!hasFx && filled ? '<p class="muted small">El ATK/DEF/Ki de los links aparecerá cuando se actualice la base de datos de cartas.</p>' : ''}
      ${assist}
      ${filled ? `<div class="seg tabs" id="tabs">
        <button data-t="summary" class="${tab === 'summary' ? 'on' : ''}">Resumen</button>
        <button data-t="rot" class="${tab === 'rot' ? 'on' : ''}">Rotaciones</button>
        <button data-t="units" class="${tab === 'units' ? 'on' : ''}">Unidades</button></div>
        <div class="tab-body">${tab === 'rot' ? rotTab : tab === 'units' ? `<div class="units">${unitsTab}</div>` : summaryTab}</div>` : ''}`,
    mount(el) {
      let moving = null;
      const actions = $('#slot-actions', el);
      $('#tname', el).addEventListener('input', (e) => { editing.name = e.target.value || 'Equipo'; });

      // Link lines between the cards that attack together.
      const drawLines = () => {
        const svg = el.querySelector('.board-lines');
        const wrap = el.querySelector('.board-wrap');
        if (!svg || !wrap) return;
        const box = wrap.getBoundingClientRect();
        svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
        const at = (pos) => { const r = el.querySelector(`.fcell[data-pos="${pos}"] img`)?.getBoundingClientRect(); return r && { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2, w: r.width / 2 }; };
        const colors = ['#ffcf4a', '#ff9d1f', '#39c27a', '#2f8cff', '#9b5cff', '#ff4d4d', '#5ad1e6'];
        let out = '';
        const pairs = [[0, 1], [2, 3], [1, 4], [1, 5], [1, 6], [3, 4], [3, 5], [3, 6]];
        for (const [a, b] of pairs) {
          const A = at(a), B = at(b);
          if (!A || !B || !units[a] || !units[b]) continue;
          const n = T.sharedLinks(units[a], units[b]).length;
          for (let k = 0; k < n; k++) {
            const off = (k - (n - 1) / 2) * 3;
            const x1 = A.x + A.w * 0.8, x2 = B.x - B.w * 0.8;
            const mx = (x1 + x2) / 2;
            out += `<path d="M${x1},${A.y + off} C${mx},${A.y + off} ${mx},${B.y + off} ${x2},${B.y + off}" stroke="${colors[k % colors.length]}" />`;
          }
        }
        svg.innerHTML = out;
      };
      requestAnimationFrame(drawLines);
      el.querySelectorAll('.board img').forEach((img) => img.addEventListener('load', drawLines, { once: true }));
      addEventListener('resize', drawLines);

      const openSlot = (slotIdx) => { location.hash = `#/team-pick/${slotIdx}`; };
      el.querySelector('.leads2').addEventListener('click', (e) => {
        const b = e.target.closest('[data-slot]');
        if (b) openSlot(+b.dataset.slot);
      });
      el.querySelector('.board').addEventListener('click', (e) => {
        const b = e.target.closest('.fcell');
        if (!b) return;
        const pos = +b.dataset.pos;
        if (moving !== null) { // second tap of "Mover": swap the two positions in the formation
          const from = moving; moving = null;
          if (from === pos) { route(); return; }
          snapshot();
          [editing.order[from], editing.order[pos]] = [editing.order[pos], editing.order[from]];
          route(); return;
        }
        const slotIdx = editing.order[pos];
        if (!editing.ids[slotIdx]) { openSlot(slotIdx); return; }
        el.querySelectorAll('.fcell').forEach((s) => s.classList.toggle('sel', s === b));
        actions.innerHTML = `<div class="slot-menu">
          <button class="btn" data-a="pick">Cambiar</button>
          <button class="btn" data-a="move">Mover</button>
          <a class="btn" href="#/card/${enc(editing.ids[slotIdx])}">Ficha</a>
          <button class="btn" data-a="del">Quitar</button></div>`;
        actions.onclick = (ev) => {
          const a = ev.target.closest('[data-a]')?.dataset.a;
          if (a === 'pick') openSlot(slotIdx);
          if (a === 'del') changeTeam((ids) => { ids[slotIdx] = null; });
          if (a === 'move') { moving = pos; actions.innerHTML = '<p class="small ok">Toca la posición con la que quieres intercambiarla.</p>'; }
        };
      });
      el.addEventListener('click', (e) => {
        const add = e.target.closest('[data-add]');
        const lead = e.target.closest('[data-lead]');
        const t = e.target.closest('#tabs [data-t]');
        const s = e.target.closest('#subtab [data-s]');
        if (add) {
          const k = editing.ids.findIndex((x, n) => !x && n > 0 && n < T.SLOTS - 1);
          if (k >= 0) changeTeam((ids) => { ids[k] = add.dataset.add; });
        }
        if (lead) changeTeam((ids) => { ids[0] = lead.dataset.lead; if (!ids[T.SLOTS - 1]) ids[T.SLOTS - 1] = lead.dataset.lead; });
        if (t) { editing.tab = t.dataset.t; route(); }
        if (s) { editing.sub = s.dataset.s; route(); }
      });
      $('#undo', el).addEventListener('click', undoTeam);
      const optimize = () => {
        const best = T.optimizeFormation(teamCards(), editing.order);
        const before = T.formationScore(T.arrange(teamCards(), editing.order));
        editing.order = best.order;
        return [before, best.score];
      };
      $('#fill', el).addEventListener('click', () => {
        const done = T.autoFill(teamCards(), all);
        snapshot();
        done.forEach((c, k) => { editing.ids[k] = c?.page || null; });
        if (editing.ids.every(Boolean)) optimize();
        toast('Equipo completado y ordenado. Puedes deshacerlo con ↶');
        route();
      });
      $('#opt', el).addEventListener('click', () => {
        snapshot();
        const [before, after] = optimize();
        if (after <= before) editing.history.pop(); // nothing changed: nothing to undo
        toast(after > before ? `Formación mejorada: ${before} → ${pl(after, 'link')}` : 'La formación ya era la mejor');
        route();
      });
      $('#rand', el).addEventListener('click', () => {
        const leaders = all.filter((c) => c.rarity !== 'SSR' && leaderStrength(c) >= 150);
        const pickL = leaders[Math.floor(Math.random() * leaders.length)];
        if (!pickL) return;
        snapshot();
        const done = T.autoFill([pickL, null, null, null, null, null, pickL], all);
        done.forEach((c, k) => { editing.ids[k] = c?.page || null; });
        editing.order = [...T.DEFAULT_ORDER];
        optimize();
        toast(`Equipo aleatorio con ${pickL.name} de líder`);
        route();
      });
      $('#save', el).addEventListener('click', () => {
        const list = T.loadTeams();
        const k = list.findIndex((t) => t.id === editing.id);
        const data = { id: editing.id, name: editing.name, ids: editing.ids, order: editing.order };
        if (k >= 0) list[k] = data; else list.unshift(data);
        toast(T.saveTeams(list) ? 'Equipo guardado' : 'No se pudo guardar en este dispositivo');
        if (!editing.fromList) { editing.fromList = true; route(); }
      });
      $('#share', el).addEventListener('click', () => shareLink(editing.name, shareUrl()));
      $('#del', el)?.addEventListener('click', () => {
        if (!confirm(`¿Borrar el equipo «${editing.name}»? No se puede deshacer.`)) return;
        deleteTeam(editing.id);
        toast('Equipo borrado');
        location.hash = '#/teams';
      });
      return () => removeEventListener('resize', drawLines);
    },
  };
};


// Best boost of a Leader Skill, ignoring ones aimed at names rather than real categories/types.
let knownCats = null;
function leaderStrength(card) {
  if (!knownCats) knownCats = new Set([...store.cards.values()].flatMap((c) => c.categories));
  const usable = T.leaderClauses(card).filter((c) => c.all || c.types.length || c.classOnly || c.categories.some((x) => knownCats.has(x)));
  return usable.length ? Math.max(...usable.map((c) => c.pct)) : 0;
}

// Card picker for one slot of the team.
const pick = { q: '', lead: true, mine: false, rarity: new Set(), type: new Set() };
views['team-pick'] = (params, slotStr) => {
  if (!editing) { location.replace('#/teams'); return { title: '', html: '' }; }
  const i = +slotStr;
  const team = teamCards();
  const hasLeader = !!(team[0] || team[T.SLOTS - 1]);
  const isLeaderSlot = i === 0 || i === T.SLOTS - 1;
  const chip = (g, v, label, extra = '') => `<button class="chip ${extra} ${pick[g].has(v) ? 'on' : ''}" data-g="${g}" data-v="${v}">${label}</button>`;
  return {
    title: `Elegir: ${T.SLOT_NAMES[i]}`,
    back: true,
    html: `<input class="search" type="search" id="pq" placeholder="Buscar carta…" value="${esc(pick.q)}" autocomplete="off">
      <div class="chips">
        ${i !== T.SLOTS - 1 && owned.size ? `<button class="chip mine ${pick.mine ? 'on' : ''}" data-g="mine">★ Solo mis cartas</button>` : ''}
        ${hasLeader && !isLeaderSlot ? `<button class="chip ${pick.lead ? 'on' : ''}" data-g="lead">Bajo el líder</button>` : ''}
        ${['LR', 'UR', 'SSR'].map((r) => chip('rarity', r, r)).join('')}
        ${['AGL', 'TEQ', 'INT', 'STR', 'PHY'].map((t) => chip('type', t, t, 't-' + t.toLowerCase())).join('')}
      </div>
      <p class="muted small" id="pcount"></p>
      <div class="pick-list" id="plist"></div><div class="sentinel" id="pmore"></div>`,
    mount(el) {
      const others = team.map((c, k) => (k === i ? null : c));
      const score = T.candidateScorer(others);
      const leader = others[0], friend = others[T.SLOTS - 1];
      const lc = leader ? T.leaderClauses(leader) : null;
      const fc = friend ? T.leaderClauses(friend) : null;
      let list = [], shown = 0;
      const box = $('#plist', el);
      const rowHtml = (c) => {
        const l = lc && T.coverage(leader, c, lc);
        const links = others.filter(Boolean).reduce((n, o) => n + T.sharedLinks(c, o).length, 0);
        const lead = isLeaderSlot ? { pct: leaderStrength(c) } : null;
        return `<button class="row pick" data-id="${esc(c.page)}">
          <img class="banner-img sq" loading="lazy" alt="" src="${esc(cardImg(c))}">
          <span class="info"><b>${esc(c.name)}</b><span class="muted small">${esc(c.title)}</span>
          <span class="small">${c.rarity} ${c.cls} ${c.type}
            ${l ? (l.covered ? ` · <span class="ok">Líder +${l.pct}%</span>` : ' · <span class="no">fuera del líder</span>') : ''}
            ${others.some(Boolean) ? ` · ${pl(links, 'link')}` : ''}
            ${lead ? ` · <span class="ok">Líder ${lead.pct}%</span>` : ''}${isOwned(c) ? ' · <span class="own">★ tuya</span>' : ''}</span></span></button>`;
      };
      const more = () => { box.insertAdjacentHTML('beforeend', list.slice(shown, shown + 40).map(rowHtml).join('')); shown += 40; };
      const refresh = () => {
        const words = queryTerms(pick.q);
        // Game rule: your own 6 units can't share a name (the friend is the exception).
        const takenNames = new Set(others.slice(0, T.SLOTS - 1).filter(Boolean).map((c) => c.name));
        const isFriend = i === T.SLOTS - 1;
        list = [...store.cards.values()].filter((c) => T.isFighter(c) &&
          (!pick.mine || isFriend || !owned.size || owned.has(c.page)) &&
          (!pick.rarity.size || pick.rarity.has(c.rarity)) &&
          (!pick.type.size || pick.type.has(c.type)) &&
          (isFriend || !takenNames.has(c.name)) &&
          words.every((w) => matchesTerm(c, w, false)) &&
          (!pick.lead || !hasLeader || isLeaderSlot ||
            (lc && T.coverage(leader, c, lc).covered) || (fc && T.coverage(friend, c, fc).covered)));
        if (isLeaderSlot) list.sort((a, b) => leaderStrength(b) - leaderStrength(a) || byRelease(a, b));
        else { const s = new Map(list.map((c) => [c.page, score(c)])); list.sort((a, b) => s.get(b.page) - s.get(a.page) || byRelease(a, b)); }
        $('#pcount', el).textContent = `${pl(list.length, 'carta')}${isLeaderSlot ? ' · ordenadas por fuerza del líder' : hasLeader ? ' · las que más links comparten con tu equipo, primero' : ''}`;
        shown = 0; box.innerHTML = ''; more();
      };
      let t;
      $('#pq', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { pick.q = e.target.value; refresh(); }, 150); });
      el.querySelector('.chips').addEventListener('click', (e) => {
        const b = e.target.closest('.chip');
        if (!b) return;
        const g = b.dataset.g;
        if (g === 'lead' || g === 'mine') pick[g] = !pick[g];
        else pick[g].has(b.dataset.v) ? pick[g].delete(b.dataset.v) : pick[g].add(b.dataset.v);
        b.classList.toggle('on', g === 'lead' || g === 'mine' ? pick[g] : pick[g].has(b.dataset.v));
        refresh();
      });
      box.addEventListener('click', (e) => {
        const b = e.target.closest('.pick');
        if (!b) return;
        snapshot();
        editing.ids[i] = b.dataset.id;
        // A leader is usually also brought as the friend.
        if (i === 0 && !editing.ids[T.SLOTS - 1]) editing.ids[T.SLOTS - 1] = b.dataset.id;
        history.back();
      });
      const io = new IntersectionObserver((en) => { if (en[0].isIntersecting && shown < list.length) more(); }, { rootMargin: '600px' });
      io.observe($('#pmore', el));
      refresh();
      return () => io.disconnect();
    },
  };
};

views.settings = () => ({
  title: 'Ajustes',
  html: `
    <h2>App</h2>
    <div class="box kv">
      <b>Versión</b><span>${APP_VERSION} · <a href="#" id="notes-now">Novedades</a> · <a href="${CHANGELOG_URL}" target="_blank" rel="noopener">Historial</a></span>
      <b>Canal</b><span>${CHANNEL === 'beta' ? 'Beta (pruebas)' : 'Estable'}</span>
    </div>
    <p class="muted small">${CHANNEL === 'beta'
      ? `Estás en la <b>beta</b>: aquí salen primero las funciones nuevas para probarlas. Tus datos y equipos de la beta van aparte. <a href="${STABLE_URL}">Ir a la versión estable</a>`
      : `¿Quieres probar las funciones nuevas antes que nadie? <a href="${BETA_URL}">Abrir la beta</a> (se instala aparte y no toca tus datos).`}</p>
    <h2>Tus datos</h2>
    <div class="box kv">
      <b>Mis cartas</b><span>${owned.size} <a href="#/cards" id="see-mine">Ver</a></span>
      <b>Deseadas</b><span>${wished.size} <a href="#/cards" id="see-wish">Ver</a></span>
      <b>Equipos guardados</b><span>${T.loadTeams().length}</span>
    </div>
    <p class="muted small">Se guardan solo en este móvil${CHANNEL === 'beta' ? ' (y aparte de la versión estable)' : ''}. Haz una copia antes de cambiar de móvil o borrar los datos del navegador.</p>
    <div class="btns">
      <button class="btn" id="backup">Copiar copia de seguridad</button>
      <button class="btn" id="restore">Restaurar copia</button>
    </div>
    <h2>Base de datos</h2>
    <div class="box kv">
      <b>Cartas</b><span>${store.cards.size}</span>
      <b>Banners</b><span>${bannerList().length}</span>
      <b>Última actualización</b><span id="last">${store.lastSync ? `${fmtDate(store.lastSync)} (${ago(store.lastSync)})` : 'nunca'}</span>
    </div>
    <p class="muted small">La app busca novedades cada vez que la abres y cada ${AUTO_SYNC_MIN} minutos mientras está abierta. Solo descarga lo que ha cambiado.</p>
    <div class="btns">
      <button class="btn primary" id="sync-now" ${isSyncing() ? 'disabled' : ''}>Buscar novedades ahora</button>
      <button class="btn" id="sync-full" ${isSyncing() ? 'disabled' : ''}>Volver a descargar todo</button>
    </div>
    <p class="muted small" id="sync-msg"></p>
    <h2>Fuentes</h2>
    <div class="box small">
      <b>Cartas:</b> <a href="https://dokkan.fyi/" target="_blank" rel="noopener">DOKKAN.FYI</a>, con datos sacados directamente del juego. Se recogen cada 3 horas en GitHub${store.cardsVersion ? ` (última versión: ${fmtDate(store.cardsVersion)}, ${ago(store.cardsVersion)})` : ''}.<br>
      <b>Banners, tier list y eventos activos:</b> <a href="https://dokkanstats.com/en/" target="_blank" rel="noopener">DokkanStats</a>, actualizados desde el PC.<br>
      <b>Noticias del juego:</b> <a href="https://dokkan.fyi/news" target="_blank" rel="noopener">DOKKAN.FYI</a>.<br>
      Estos se recogen cada 3 horas en GitHub${store.extra?.generated ? ` (última vez con cambios: ${fmtDate(store.extra.generated)}, ${ago(store.extra.generated)})` : ''}.<br><br>
      Los textos del juego están en inglés. App de fans, sin relación con Bandai Namco ni Akatsuki.</div>`,
  mount(el) {
    $('#see-mine', el).addEventListener('click', () => { filters.mine = true; filters.wish = false; saveFilters(); });
    $('#see-wish', el).addEventListener('click', () => { filters.wish = true; filters.mine = false; saveFilters(); });
    $('#backup', el).addEventListener('click', async () => {
      const text = JSON.stringify({ app: 'DokkanDB', v: 1, date: new Date().toISOString(), owned: [...owned], wish: [...wished], teams: T.loadTeams() });
      try { await navigator.clipboard.writeText(text); toast('Copia copiada: pégala en una nota o mándatela por mensaje.'); }
      catch { prompt('Copia este texto y guárdalo:', text); }
    });
    $('#restore', el).addEventListener('click', () => {
      const text = prompt('Pega aquí tu copia de seguridad:');
      if (!text) return;
      try {
        const data = JSON.parse(text);
        if (data.app !== 'DokkanDB' || !Array.isArray(data.owned) || !Array.isArray(data.teams)) throw new Error('formato');
        const wish = Array.isArray(data.wish) ? data.wish : [];
        if (!confirm(`La copia tiene ${pl(data.owned.length, 'carta tuya', 'cartas tuyas')}, ${pl(wish.length, 'deseada')} y ${pl(data.teams.length, 'equipo')}. Se añadirán a los que ya tienes. ¿Seguir?`)) return;
        data.owned.forEach((p) => setOwned(String(p), true));
        wish.forEach((p) => { if (!owned.has(String(p))) setWished(String(p), true); });
        const have = new Set(T.loadTeams().map((t) => t.id));
        T.saveTeams([...T.loadTeams(), ...data.teams.filter((t) => t && Array.isArray(t.ids) && !have.has(t.id))]);
        toast('Copia restaurada');
        route();
      } catch { alert('Ese texto no es una copia de seguridad de DokkanDB.'); }
    });
    $('#sync-now', el).addEventListener('click', () => runSync({ manual: true }));
    $('#sync-full', el).addEventListener('click', () => { if (confirm('¿Volver a descargar toda la base de datos? Tarda unos minutos.')) runSync({ full: true }); });
  },
});

// ---------- router ----------

const ROUTES = [
  [/^#?\/?$/, 'home', 'home'],
  [/^#\/cards$/, 'cards', 'cards'],
  [/^#\/card\/(.+)$/, 'card', 'cards'],
  [/^#\/compare$/, 'compare', 'cards'],
  [/^#\/banners$/, 'banners', 'banners'],
  [/^#\/banner\/(.+)$/, 'banner', 'banners'],
  [/^#\/teams$/, 'teams', 'teams'],
  [/^#\/team\/(.+)$/, 'team', 'teams'],
  [/^#\/team-pick\/(\d)$/, 'team-pick', 'teams'],
  [/^#\/events$/, 'events', 'events'],
  [/^#\/event\/(\d+)$/, 'event', 'events'],
  [/^#\/stage\/(\d+\/\d+)$/, 'stage', 'events'],
  [/^#\/tierlist$/, 'tierlist', 'cards'],
  [/^#\/settings$/, 'settings', 'settings'],
];

let cleanup = null;
const scrollPos = new Map();

function route() {
  const [path, query = ''] = location.hash.split('?');
  const params = new URLSearchParams(query);
  let view = 'home', tab = 'home', arg;
  for (const [re, v, t] of ROUTES) {
    const m = re.exec(path || '');
    if (m) { view = v; tab = t; arg = m[1] && safeDecode(m[1]); break; }
  }
  try { cleanup?.(); } catch (err) { console.error(err); }
  cleanup = null;
  // A screen that fails must not leave the app blank: show a message and a way out.
  let out;
  try { out = views[view](params, arg); } catch (err) { console.error(err); out = errorView(); }
  // A fresh <main> for every screen, so click handlers from the previous screen don't pile up.
  const old = $('main');
  const main = old.cloneNode(false);
  // Fade in only when moving to another screen, not when the same screen redraws itself.
  main.classList.toggle('enter', location.hash !== shownHash);
  shownHash = location.hash;
  old.replaceWith(main);
  $('#title').innerHTML = out.title;
  document.title = view === 'home' ? 'DokkanDB' : `${$('#title').textContent} · DokkanDB`;
  $('#back').hidden = !out.back;
  main.innerHTML = out.html;
  try { cleanup = out.mount?.(main) || null; } catch (err) { console.error(err); }
  document.querySelectorAll('.nav a').forEach((a) => {
    a.classList.toggle('on', a.dataset.tab === tab);
    a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  window.scrollTo(0, scrollPos.get(location.hash) || 0);
  paintCompareBar();
}
let shownHash = null;
// A screen that learns its name later (after loading an event) updates the header and the tab title.
function setTitle(text) { $('#title').textContent = text; document.title = `${text} · DokkanDB`; }
function safeDecode(s) { try { return decodeURIComponent(s); } catch { return s; } }
const errorView = () => ({ title: 'Error', back: true,
  html: '<div class="empty"><span class="empty-ic">⚠</span>Esta pantalla no se ha podido mostrar.<br><br><a class="btn" href="#/">Volver al inicio</a></div>' });

addEventListener('hashchange', route);
document.addEventListener('click', (e) => {
  const a = e.target.closest('.subtabs a');
  if (!a) return;
  e.preventDefault();
  if (!a.classList.contains('on')) location.replace(a.getAttribute('href'));
});
// Calendar: tapping a campaign's bar scrolls to its details below.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-camp]');
  if (b) document.getElementById(`camp-${b.dataset.camp}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
// Tapping the tab you are already on goes back to the top of the list.
document.querySelector('.nav').addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a && a.getAttribute('href') === (location.hash || '#/')) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});
// Card pictures fade in once they have loaded.
for (const ev of ['load', 'error']) document.addEventListener(ev, (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ld'); }, true);
addEventListener('scroll', () => scrollPos.set(location.hash, scrollY), { passive: true });

// Broken card image -> try the backup copy (data-fallback) once.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.fallback && img.src !== img.dataset.fallback) {
    img.src = img.dataset.fallback;
    img.dataset.fallback = '';
  }
}, true);

// ---------- syncing ----------

function setPill(state, text) {
  const pill = $('#pill');
  pill.className = 'sync-pill ' + state;
  $('#pill-text').textContent = text;
}

async function runSync(opts = {}) {
  setPill('busy', 'Actualizando…');
  const msg = () => $('#sync-msg');
  const job = sync({ ...opts, onProgress: (m) => { if (msg()) msg().textContent = m; } });
  if (location.hash.startsWith('#/settings') || !store.cards.size) route();
  try {
    const r = await job;
    setPill('', 'Al día');
    const parts = [];
    if (r.newCards.length) parts.push(`${r.newCards.length} carta${r.newCards.length > 1 ? 's' : ''} nueva${r.newCards.length > 1 ? 's' : ''}`);
    if (r.newBanners.length) parts.push(`${r.newBanners.length} banner${r.newBanners.length > 1 ? 's' : ''} nuevo${r.newBanners.length > 1 ? 's' : ''}`);
    if (r.newNews?.length) parts.push(`${r.newNews.length} noticia${r.newNews.length > 1 ? 's' : ''}`);
    if (parts.length) toast('Novedades: ' + parts.join(' y '));
    else if (opts.manual || opts.full) toast(r.full ? `Base de datos descargada: ${store.cards.size} cartas` : 'Todo está al día');
    // Refresh the screen unless the user is reading a detail page.
    // ...or typing in a search box (redrawing would close the keyboard) and nothing new arrived.
    const typing = document.activeElement?.matches?.('input, select, textarea') && !parts.length && !r.full;
    if ((!/^#\/(card|banner)\//.test(location.hash) && !typing) || $('main .empty')) route();
  } catch (err) {
    console.error(err);
    setPill('err', 'Sin conexión');
    if (msg()) msg().textContent = 'No se pudo actualizar: ' + err.message;
    if (opts.manual || opts.full) toast(navigator.onLine ? 'No se pudieron descargar las novedades. Inténtalo más tarde.' : 'Sin conexión a internet. Se usan los datos guardados.');
    if (location.hash.startsWith('#/settings') || !store.cards.size) route();
  }
}

// ---------- what's new (from CHANGELOG.md) ----------

// The notes for this version: NEXT.md while it is a beta, else its section of CHANGELOG.md.
async function versionNotes() {
  const isBeta = APP_VERSION.includes('-beta');
  const res = await fetch(isBeta ? 'NEXT.md' : 'CHANGELOG.md', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const md = (await res.text()).replace(/<!--[\s\S]*?-->/g, '');
  if (isBeta) {
    const notes = md.split('\n').filter((l) => !l.startsWith('#')).join('\n').trim();
    if (!notes) throw new Error('no notes');
    return notes;
  }
  const sec = md.split(/^## /m).slice(1).find((s) => s.startsWith(`${APP_VERSION} `));
  if (!sec) throw new Error('no notes');
  return sec.slice(sec.indexOf('\n') + 1).trim();
}

// Just enough Markdown for the changelog: nested "- " lists, **bold** and `code`.
function notesHtml(md) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  let html = '';
  let depth = 0;
  const close = (to) => { while (depth > to) { html += '</li></ul>'; depth--; } };
  for (const line of md.split(/\r?\n/)) {
    const m = /^(\s*)- (.*)$/.exec(line);
    if (!m) { if (line.trim()) { close(0); html += `<p>${inline(line.trim())}</p>`; } continue; }
    const d = Math.min(Math.floor(m[1].length / 2) + 1, depth + 1);
    if (d > depth) { html += '<ul><li>'; depth = d; } else { close(d); html += '</li><li>'; }
    html += inline(m[2]);
  }
  close(0);
  return html;
}

async function showWhatsNew() {
  const notes = notesHtml(await versionNotes());
  const box = document.createElement('div');
  box.className = 'modal-back';
  box.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Novedades">
    <h2>Novedades de la versión ${esc(APP_VERSION)}</h2>
    <div class="notes">${notes}</div>
    <div class="btns"><button class="btn primary" data-close>Vale</button>
      <a class="btn" href="${RELEASES_URL}" target="_blank" rel="noopener">Todas las versiones</a></div></div>`;
  document.querySelector('.modal-back')?.remove(); // never two at once
  const close = () => { box.remove(); removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('[data-close]')) close(); });
  addEventListener('keydown', onKey);
  document.body.append(box);
  box.querySelector('[data-close]').focus({ preventScroll: true });
}

function autoSync() {
  if (isSyncing() || !navigator.onLine) return;
  if (!store.cards.size) return; // first download waits for the user to press the button
  if (store.extra && store.lastSync && Date.now() - Date.parse(store.lastSync) < AUTO_SYNC_MIN * 60000) return;
  runSync();
}

// ---------- start ----------

(async function start() {
  await loadLocal();
  setPill('', store.lastSync ? 'Al día' : 'Sin datos');
  route();
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#notes-now')) return;
    e.preventDefault();
    showWhatsNew().catch(() => toast('No se pudieron cargar las novedades.'));
  });
  if (CHANNEL === 'beta') $('#title').insertAdjacentHTML('afterend', '<span class="chan-badge">BETA</span>');
  // Tell the user when the app itself was updated, with that version's notes.
  try {
    const key = storageName('appVersion');
    const seen = localStorage.getItem(key);
    localStorage.setItem(key, APP_VERSION);
    if (seen && seen !== APP_VERSION) showWhatsNew().catch(() => toast(`App actualizada a la versión ${APP_VERSION}`));
  } catch { /* storage unavailable: skip the notice */ }
  if (!store.cards.size && navigator.onLine) runSync({ full: true });
  else autoSync();
  setInterval(autoSync, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSync(); });
  addEventListener('online', autoSync);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
})();

onChange((ev) => { if (ev.type === 'sync-done' && location.hash.startsWith('#/settings')) { const l = $('#last'); if (l) l.textContent = `${fmtDate(store.lastSync)} (${ago(store.lastSync)})`; } });
