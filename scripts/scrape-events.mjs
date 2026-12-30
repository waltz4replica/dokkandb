// Reads the stages, bosses and missions of the active Challenge events (Red Zone, Supreme Magnificent
// Battle, Super Battle Road…) from DokkanStats and saves them to data/events/<event id>.json,
// plus a small data/events/index.json that says which events have details.
// Runs from the PC (scripts/update-from-pc.sh / .ps1) after scripts/scrape.mjs, because DokkanStats
// blocks GitHub's servers. You can also run it by hand: node scripts/scrape-events.mjs
//
// Boss pages don't change, so each one is read once. To keep every run short it reads at most
// MAX_PAGES pages (default 80, 1 per ~second); what's left is read in the next runs.
// Event pages are read again once a week, in case new stages or missions were added.
//   MAX_PAGES=1000 node scripts/scrape-events.mjs   -> read everything now (~10 min)
// index.json says, for each event, how many stages it has, how many have boss data and how many
// are Super 2 or harder ("hard"): the app's guide only shows those.

import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseDokkanStatsEventPage, parseDokkanStatsStage } from './scrapers.mjs';

const DIR = fileURLToPath(new URL('../data/events/', import.meta.url));
const EXTRA = fileURLToPath(new URL('../data/extra.json', import.meta.url));
const UA = 'DokkanDB-fan-app/1.0 (+https://github.com/waltz4replica/dokkandb)';
const MAX_PAGES = process.env.MAX_PAGES ? Number(process.env.MAX_PAGES) : 80; // MAX_PAGES=0 only rebuilds index.json
// Difficulties the app's guide shows: Super 2 and up (same rule as isHard in js/events.js).
const HARD = /^Super ([2-9]|\d{2,})\b/i;
const WEEK = 7 * 864e5;
const GROUPS = new Set(['Challenge']);

let pages = 0;
async function fetchHtml(url) {
  if (pages++) await new Promise((r) => setTimeout(r, 1100));
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
const readJson = async (file) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };
const save = (file, data) => writeFile(file, JSON.stringify(data) + '\n');

const extra = await readJson(EXTRA);
const events = (extra?.events?.items || [])
  .filter((e) => e.active && GROUPS.has(e.group))
  .map((e) => ({ ...e, id: /\/events\/[^/]+\/(\d+)/.exec(e.url)?.[1] }))
  .filter((e) => e.id)
  .sort((a, b) => +b.id - +a.id); // newest first
if (!events.length) { console.error('events: no active Challenge events in data/extra.json'); process.exit(1); }

await mkdir(DIR, { recursive: true });
let changed = 0, failed = 0;
const index = {};

for (const e of events) {
  const file = `${DIR}${e.id}.json`;
  let ev = await readJson(file);
  const before = JSON.stringify(ev);
  // Event page: stage list and missions.
  if ((!ev || !(Date.now() - Date.parse(ev.read) < WEEK)) && pages < MAX_PAGES) {
    try {
      const page = parseDokkanStatsEventPage(await fetchHtml(e.url));
      if (!page.stages.length) throw new Error('no stages found');
      const known = new Map((ev?.stages || []).flatMap((s) => s.diffs).map((d) => [d.id, d]));
      for (const s of page.stages) for (const d of s.diffs) {
        const old = known.get(d.id);
        if (old?.battles) Object.assign(d, { battles: old.battles, read: old.read });
      }
      ev = { id: e.id, read: new Date().toISOString(), ...page };
    } catch (err) {
      failed++;
      console.error(`  event ${e.id} (${e.title}): ${err.message}`);
    }
  }
  if (!ev) continue;
  ev.title = e.title; ev.url = e.url; ev.image = e.image; ev.group = e.group;
  // Boss pages not read yet (or that came out empty more than a week ago).
  for (const d of ev.stages.flatMap((s) => s.diffs)) {
    if (pages >= MAX_PAGES) break;
    if (d.battles?.length || (d.battles && Date.now() - Date.parse(d.read) < WEEK)) continue;
    try {
      d.battles = parseDokkanStatsStage(await fetchHtml(d.url));
      d.read = new Date().toISOString();
    } catch (err) {
      failed++;
      console.error(`  stage ${d.id}: ${err.message}`);
    }
  }
  if (JSON.stringify(ev) !== before) { await save(file, ev); changed++; }
  const diffs = ev.stages.flatMap((s) => s.diffs);
  index[e.id] = { title: e.title, stages: diffs.length, ready: diffs.filter((d) => d.battles?.length).length,
    hard: ev.stages.filter((s) => s.diffs.some((d) => HARD.test(d.diff))).length };
}

// Events that ended: remove their files.
const keep = new Set(Object.keys(index).map((id) => `${id}.json`));
for (const f of await readdir(DIR)) {
  if (f !== 'index.json' && f.endsWith('.json') && !keep.has(f)) { await unlink(`${DIR}${f}`); changed++; }
}
const oldIndex = await readJson(`${DIR}index.json`);
if (JSON.stringify(oldIndex?.events) !== JSON.stringify(index)) {
  await save(`${DIR}index.json`, { generated: new Date().toISOString(), source: 'DokkanStats', events: index });
}

const total = Object.values(index).reduce((n, x) => n + x.stages, 0);
const ready = Object.values(index).reduce((n, x) => n + x.ready, 0);
console.log(`event details: ${Object.keys(index).length} events, stages ${ready}/${total} read, ${pages} pages this run${failed ? `, ${failed} failed` : ''}${changed ? '' : ', no changes'}`);
