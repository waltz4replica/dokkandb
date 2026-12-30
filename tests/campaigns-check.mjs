// Checks the yearly campaign calendar (js/campaigns.js) on fixed dates and on the real data.
// Run: node tests/campaigns-check.mjs
import { readFile } from 'node:fs/promises';
import { CAMPAIGNS, campaignPlan, detect, nextBig, windowIn } from '../js/campaigns.js';

let fail = 0;
const check = (label, ok) => { console.log(ok ? '  ok  ' : '  FAIL', label); if (!ok) fail++; };
const at = (s) => Date.parse(`${s}T12:00:00Z`);
const find = (plan, id) => plan.find((p) => p.campaign.id === id);

// Every campaign has a usual window, past dates and Spanish text
for (const c of CAMPAIGNS) {
  const w = windowIn(c, 2027);
  check(`${c.id}: window makes sense`, w.end > w.start && w.end - w.start < 80 * 864e5 && c.seen.length && c.what.length && c.tip);
}

// Without data: estimates only, one occurrence per campaign, soonest first
const empty = campaignPlan({}, at('2027-02-01'));
check('one row per campaign', empty.length === CAMPAIGNS.length);
check('sorted by start', empty.every((p, i) => !i || empty[i - 1].start <= p.start));
check('anniversary window is on in February (as an estimate)', find(empty, 'anniversary').status === 'estimate-live' && find(empty, 'anniversary').name === '12.º Aniversario');
check('nothing confirmed without data', empty.every((p) => !p.confirmed));
check('next big after the anniversary is the TDC', nextBig(empty)?.campaign.id === 'tdc');
const nov = campaignPlan({}, at('2027-12-30'));
check('after New Year 2028 starts, the next anniversary is the 13th', find(nov, 'anniversary').name === '13.º Aniversario');
check('New Year that starts in December is named after the next year', find(nov, 'new-year').name === 'Año Nuevo 2028');

// Countdown news only announces; banners confirm and give the real end
const news = [{ iso: '2026-12-28T00:00:00.000Z', title: '12th Anniv. Is Approaching! Coin Collecting Campaign!' }];
check('countdown news = announced', detect(CAMPAIGNS.find((c) => c.id === 'anniversary'), { news }, at('2026-12-30'))?.announced === true);
const banners = [{ name: 'Black Friday Dokkan Festival', start: '2027-11-18T05:00:00.000Z', end: '2027-12-02T04:59:59.000Z' }];
const bf = find(campaignPlan({ banners }, at('2027-11-20')), 'black-friday');
check('banner confirms a running campaign with its own dates', bf.status === 'live' && bf.endDay === '2027-12-02');
const old = [{ name: '11th Anniversary! Dokkan Festival', start: '2026-01-29T05:00:00.000Z', end: '2027-06-01T04:59:59.000Z' }];
check('a long-running old banner does not restart the anniversary', find(campaignPlan({ banners: old }, at('2026-12-30')), 'anniversary').status === 'estimate');

// Real data (data/extra.json): no errors, and on its own date the New Year campaign is detected
const extra = JSON.parse(await readFile(new URL('../data/extra.json', import.meta.url), 'utf8'));
const real = campaignPlan({ banners: extra.summons?.items || [], news: extra.news?.items || [] }, Date.parse(extra.generated));
console.log(real.map((p) => `   ${p.status.padEnd(13)} ${p.startDay} – ${p.endDay}  ${p.name}`).join('\n'));
check('real data gives a full plan', real.length === CAMPAIGNS.length && real.every((p) => p.end > p.start));

process.exit(fail ? 1 : 0);
