// Earnings and US economic releases, one week at a time, from Nasdaq's public calendars.
import { config } from './config.js';
import { cacheGet, cacheSet } from './db.js';
import { rows } from './scanner.js';

const DAY = 864e5, iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const nyDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const money = (s) => { const m = String(s ?? '').match(/^(\()?-?\$?([\d,.]+)\)?$/); return m ? Number(m[2].replaceAll(',', '')) * (m[1] || String(s).includes('-') ? -1 : 1) : null; };
const clean = (s) => { const x = String(s ?? '').replace(/&nbsp;/g, ' ').trim(); return x || null; };
/** Releases that regularly move the whole market. */
const MAJOR = /^(core )?(cpi|ppi|pce price index)$|nonfarm payrolls$|^unemployment rate$|interest rate decision|^fomc (statement|press|economic|meeting)|fed chair|^(core )?retail sales$|^gdp$|^ism (non-)?manufacturing pmi$|^initial jobless claims$|^jolts job openings$|^michigan consumer sentiment$|^cb consumer confidence$/i;
const SKIP = /private nonfarm|auction|^mba |cushing|refinery|distillate|heating oil|gasoline|crude oil imports|index, (n\.)?s/i;

export const parseEarnings = (list) => (list || []).map((x) => ({ s: String(x.symbol || '').replace(/[./]/g, '-'), n: clean(x.name), cap: money(x.marketCap), when: { 'time-pre-market': 'Before open', 'time-after-hours': 'After close' }[x.time] || null, eps: money(x.epsForecast), last: money(x.lastYearEPS) })).filter((x) => x.s && x.cap >= 2e9).sort((a, b) => b.cap - a.cap);
export function parseEvents(list) {
  const seen = new Set();
  return (list || []).filter((x) => x.country === 'United States' && !SKIP.test(x.eventName)).map((x) => ({ time: /^\d\d:\d\d$/.test(x.gmt) ? x.gmt : null, n: clean(x.eventName), actual: clean(x.actual), est: clean(x.consensus), prev: clean(x.previous), major: MAJOR.test(clean(x.eventName) || '') }))
    .filter((x) => { const k = JSON.stringify([x.time, x.n, x.prev]); return x.n && !seen.has(k) && seen.add(k); });
}
/** Nasdaq files releases one day late (Friday's payrolls appear under Saturday). Jobless claims always land midweek, so they show the current shift. */
export function dayShift(byDate) {
  const d = Object.keys(byDate).find((k) => byDate[k].some((x) => x.n === 'Initial Jobless Claims'));
  return d && new Date(d).getUTCDay() === 4 ? 0 : 1;
}

const pending = new Map();
async function load(kind, date) {
  const key = `cal:${kind}:${date}`, c = cacheGet(key), gap = (Date.parse(date) - Date.parse(nyDate())) / DAY;
  const ttl = gap < -3 ? 30 * DAY : gap <= 1 && kind === 'economicevents' ? 15 * 60e3 : 6 * 3600e3;
  if (c && Date.now() - c.updated < ttl) return c.value;
  if (!pending.has(key)) pending.set(key, (async () => {
    const r = await fetch(`https://api.nasdaq.com/api/calendar/${kind}?date=${date}`, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`Calendar returned ${r.status}`);
    const j = await r.json(), v = (kind === 'earnings' ? parseEarnings : parseEvents)(j.data?.rows);
    cacheSet(key, v); return v;
  })().finally(() => pending.delete(key)));
  try { return await pending.get(key); } catch (e) { if (c) return c.value; throw e; }
}
const simulated = (kind, i) => (kind === 'earnings' ? [...rows.values()].filter((_, k) => k % 45 === i).slice(0, 8).map((r, k) => ({ s: r.s, n: r.n, cap: r.cap, when: k % 2 ? 'After close' : 'Before open', eps: 1.2 + k / 10, last: 1.1 })) : [{ time: '08:30', n: 'Simulated release', actual: null, est: '0.2%', prev: '0.3%', major: i === 2 }]);

/** week 0 is the current trading week; on weekends it is the one about to start. */
export async function calendar(week = 0) {
  const today = nyDate(), t = Date.parse(today), dow = new Date(t).getUTCDay(), mon = t + (dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow) * DAY + week * 7 * DAY;
  const dates = [0, 1, 2, 3, 4].map((i) => iso(mon + i * DAY)), grade = (x) => { const r = rows.get(x.s); return { ...x, lt: r?.lt || null, sw: r?.sw || null }; };
  if (config.demo) return { today, days: dates.map((d, i) => ({ d, earnings: simulated('earnings', i).map(grade), events: simulated('events', i) })) };
  const failed = new Set(), safe = (k, d) => load(k, d).catch(() => { failed.add(k); return []; });
  const evDates = [...dates, iso(mon + 5 * DAY)];
  const [earn, ev] = await Promise.all([Promise.all(dates.map((d) => safe('earnings', d))), Promise.all(evDates.map((d) => safe('economicevents', d)))]);
  if (failed.size === 2 && !earn.flat().length && !ev.flat().length) throw new Error('The calendar source is not responding');
  const by = Object.fromEntries(evDates.map((d, i) => [d, ev[i]])), shift = dayShift(by);
  return { today, failed: [...failed], days: dates.map((d, i) => ({ d, earnings: earn[i].map(grade), events: ev[i + shift] || [] })) };
}
