// Keeps a graded snapshot of the whole universe: daily full refresh, plus a rolling re-grade on live prices while the market is open.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { ROOT, config } from './config.js';
import { cacheGet, cacheSet, loadBars } from './db.js';
import { gradeRank } from '../shared/grade.js';
import { getDaily, getFundamentals, getQuotes, marketOpen, mergeLive, provider, quoteMap } from './data.js';
import { technicals, gradeSwing, gradeShort, gradeLong, swingEligible } from '../shared/grade.js';
import { tradePlan } from '../shared/setups.js';

const seed = JSON.parse(readFileSync(path.join(ROOT, 'seed/universe.json')));
export const listing = new Map();   // every searchable US stock
export const rows = new Map();      // graded snapshot
export const scan = { running: false, done: 0, total: 0, failed: 0, finished: 0, listed: 0 };
let universe = seed.map((u) => u.s);

const setListing = (list) => {
  for (const x of list) listing.set(x.s, x);
  for (const u of seed) listing.set(u.s, { ...listing.get(u.s), ...u, sec: u.sec || listing.get(u.s)?.sec || '' });
  const big = list.filter((x) => x.cap >= config.scanMinCap).map((x) => x.s);
  universe = [...new Set([...seed.map((u) => u.s), ...big])];
  scan.listed = listing.size;
};
export const getUniverse = () => universe;

export function analyze(symbol, bars, f) {
  const t = technicals(bars);
  if (!t) return null;
  const swing = gradeSwing(t), long = f && f.type !== 'ETF' && f.type !== 'INDEX' ? gradeLong(f, t) : null;
  const short = gradeShort(t), plan = { long: tradePlan(t, 'long'), short: tradePlan(t, 'short') };
  return { t, swing, short, long, plan, eligible: f ? swingEligible(f) : { ok: false, why: 'Fundamentals unavailable' } };
}

/** Grades as they stood at the last completed session before this one, and five sessions back. */
function before(bars) {
  const at = (n) => { const t = bars.length > n + 60 ? technicals(bars.slice(0, -n)) : null; if (!t) return null; const l = gradeSwing(t), s = gradeShort(t); return { t: t.asOf, sw: l.grade, ls: l.setup.live, sh: s.grade, ss: s.setup.live }; };
  return { d1: at(1), d5: at(5) };
}
function toRow(symbol, bars, f, prev) {
  const a = analyze(symbol, bars, f);
  if (!a) return null;
  const u = listing.get(symbol) || {}, { t } = a;
  return {
    s: symbol, n: u.n || f?.name || symbol, sec: u.sec || f?.sector || '', ind: u.ind || f?.industry || '', sp: u.sp || 0, ndx: u.ndx || 0, cap: f?.marketCap ?? u.cap ?? null,
    price: t.price, dd: t.drawdown, ath: t.ath, athT: t.athT, from52: t.from52, m1: t.perf.m1, m3: t.perf.m3, y1: t.perf.y1,
    rD: t.tf['1d'].rsi, rW: t.tf['1wk'].rsi, rM: t.tf['1mo'].rsi, vD: t.tf['1d'].vs200, vW: t.tf['1wk'].vs200, vM: t.tf['1mo'].vs200, v50: t.tf['1d'].sma50 ? +((t.price / t.tf['1d'].sma50 - 1) * 100).toFixed(1) : null,
    divD: t.tf['1d'].divergence ? 1 : 0, divW: t.tf['1wk'].divergence ? 1 : 0, sup: t.support && { low: t.support.low, high: t.support.high, touches: t.support.touches }, fib: t.nearFib,
    sw: a.swing.grade, swS: a.swing.score, set: a.swing.setup, rr: a.plan.long?.rr ?? null, sh: a.short.grade, shS: a.short.score, sset: a.short.setup, srr: a.plan.short?.rr ?? null, bD: t.x.bear['1d'] ? 1 : 0, bW: t.x.bear['1wk'] ? 1 : 0, res: t.x.resistance[0] || null, asOf: t.asOf, prev, ins: f?.insider?.buyValue || 0, flag: a.swing.flag, ok: a.eligible.ok, why: a.eligible.why, lt: a.long?.grade || 'NR', ltS: a.long?.score ?? null,
    pe: f?.forwardPE ?? null, rg: f?.revenueGrowth ?? null, om: f?.operatingMargin ?? null, roe: f?.roe ?? null, dy: f?.dividendYield ?? null, spark: t.spark, at: Date.now(),
  };
}

async function refreshOne(symbol, { cacheOnly = false } = {}) {
  let f = cacheGet(`f:${symbol}`)?.value ?? null, bars;
  if (cacheOnly) { const r = loadBars(symbol); if (!r) return; bars = mergeLive(r.bars, quoteMap.get(symbol)); }
  else {
    bars = await getDaily(symbol, { maxAge: 12 * 3600e3 });
    // Statements move quarterly; spread refreshes across the week.
    f = await getFundamentals(symbol, 5 * 864e5, listing.get(symbol) || {}).catch(() => f);
  }
  const old = rows.get(symbol), fresh = !old?.prev?.d1 || !cacheOnly || old.asOf !== bars.at(-1).t;
  const row = toRow(symbol, bars, f, fresh ? before(bars) : old.prev);
  if (row) rows.set(symbol, row);
}
const persist = () => cacheSet('scan:2', { finished: scan.finished, rows: [...rows.values()] });

async function fullScan() {
  if (scan.running) return;
  Object.assign(scan, { running: true, done: 0, failed: 0, total: universe.length });
  let streak = 0, next = 0;
  // Index members first so the scanner is useful within a minute of a cold start.
  // Stops after 15 failures in a row: the provider is down and the hourly tick retries.
  const work = async () => {
    while (next < universe.length && streak < 15) {
      const symbol = universe[next++];
      try { await refreshOne(symbol); streak = 0; }
      catch { scan.failed++; streak++; if (streak >= 5) await sleep(Math.min(300e3, 2 ** (streak - 5) * 5000)); }
      scan.done++;
      if (scan.done % 60 === 0) persist();
      await sleep(config.demo ? 0 : config.scanDelayMs);
    }
  };
  await Promise.all(Array.from({ length: config.demo ? 1 : 3 }, work));
  scan.running = false;
  if (scan.failed < scan.total / 2) scan.finished = Date.now();
  persist();
}

async function loadListings() {
  const c = cacheGet('listings');
  if (c) setListing(c.value); else setListing([]);
  if (c && Date.now() - c.updated < 864e5) return;
  try { const l = await provider.listings(); if (l.length > 100) { cacheSet('listings', l); setListing(l); } }
  catch (e) { console.warn('Listing refresh failed:', e.message); }
}

async function rollingRegrade() {
  for (;;) {
    if (!rows.size || (!marketOpen() && !config.demo)) { await sleep(30e3); continue; }
    for (const s of universe) {
      try { await refreshOne(s, { cacheOnly: true }); } catch { /* one bad symbol must not stop the loop */ }
      await sleep(config.demo ? 1500 : 400);
    }
    persist();
  }
}
async function quoteLoop() {
  for (;;) {
    try { await getQuotes(['SPY', ...universe], 30e3); } catch { /* recorded in health */ }
    await sleep(marketOpen() && !provider.limited() ? 60e3 : 180e3);
  }
}

export async function startScanner() {
  const c = cacheGet('scan:2');
  if (c) { scan.finished = c.value.finished; for (const r of c.value.rows) rows.set(r.s, r); }
  await loadListings();
  quoteLoop(); rollingRegrade();
  const tick = async () => { await loadListings(); if (Date.now() - scan.finished > 12 * 3600e3) await fullScan(); };
  tick();
  setInterval(tick, 3600e3).unref();
}

/** What changed since a past session: setups that completed and grades that moved. */
export function changes(back = 'd1') {
  const R = [...rows.values()].filter((r) => r.ok && r.prev?.[back]), good = (g) => gradeRank(g) <= gradeRank('C-'), fresh = [], moved = [];
  for (const r of R) {
    const p = r.prev[back], base = { s: r.s, n: r.n };
    if (r.dd <= -30 && r.set.live && !p.ls && good(r.sw)) fresh.push({ ...base, side: 'long', setup: r.set.name, g: r.sw });
    if (r.sset.live && !p.ss && good(r.sh)) fresh.push({ ...base, side: 'short', setup: r.sset.name, g: r.sh });
    for (const [side, now, was] of [['long', r.sw, p.sw], ['short', r.sh, p.sh]]) if (now !== was && (good(now) || good(was)) && Math.abs(gradeRank(now) - gradeRank(was)) >= 2) moved.push({ ...base, side, from: was, to: now });
  }
  const best = (k) => (a, b) => gradeRank(a[k]) - gradeRank(b[k]) || a.s.localeCompare(b.s), since = R.map((r) => r.prev[back].t).sort((a, b) => a - b);
  // Alternate sides, best first, so one direction cannot crowd out the other.
  const mix = (list, k) => { const [l, s] = ['long', 'short'].map((side) => list.filter((x) => x.side === side).sort(best(k))), out = []; for (let i = 0; i < Math.max(l.length, s.length); i++) out.push(...[l[i], s[i]].filter(Boolean)); return out.slice(0, 30); };
  return { since: since[since.length >> 1] || null, fresh: mix(fresh, 'g'), moved: mix(moved, 'to') };
}

export const liveRow = ({ prev, asOf, ...r }) => { const q = quoteMap.get(r.s); return q ? { ...r, price: q.price, pct: q.pct, cap: r.cap ?? q.cap, dd: +Math.min(0, (q.price / r.ath - 1) * 100).toFixed(1) } : { ...r, pct: null }; };

export function searchLocal(q) {
  const u = q.toUpperCase(), l = q.toLowerCase(), hits = [];
  for (const x of listing.values()) {
    const rank = x.s === u ? 0 : x.s.startsWith(u) ? 1 : x.n?.toLowerCase().startsWith(l) ? 2 : l.length > 2 && x.n?.toLowerCase().includes(l) ? 3 : -1;
    if (rank >= 0) hits.push([rank, -(x.cap || 0), x]);
  }
  return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 10).map(([, , x]) => ({ s: x.s, n: x.n || x.s, type: 'EQUITY', ex: 'US' }));
}
