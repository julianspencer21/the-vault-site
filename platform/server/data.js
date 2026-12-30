// Cached, de-duplicated access to the active provider.
import * as yahoo from './yahoo.js';
import * as demo from './demo.js';
import { config } from './config.js';
import { cacheGet, cacheSet, loadBars, saveBars } from './db.js';

export const provider = config.demo ? demo : yahoo;
export const SYMBOL = /^[A-Z0-9^][A-Z0-9.\-=^]{0,14}$/;
const inflight = new Map();
const once = (key, fn) => { if (!inflight.has(key)) inflight.set(key, fn().finally(() => inflight.delete(key))); return inflight.get(key); };

export const health = { ok: null, lastOk: 0, lastError: '', errorAt: 0 };
async function track(p) {
  try { const r = await p; health.ok = true; health.lastOk = Date.now(); return r; }
  catch (e) { health.ok = false; health.lastError = String(e?.message || e).slice(0, 200); health.errorAt = Date.now(); throw e; }
}

const mem = new Map();
async function memo(key, ttl, fn) {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  return once(key, async () => {
    const v = await track(fn());
    mem.set(key, { at: Date.now(), v });
    if (mem.size > 800) mem.delete(mem.keys().next().value);
    return v;
  });
}

export const quoteMap = new Map(); // symbol -> { ...quote, at }
export async function getQuotes(symbols, maxAge = 5000) {
  const now = Date.now(), need = [...new Set(symbols)].filter((s) => SYMBOL.test(s) && !(now - (quoteMap.get(s)?.at || 0) < maxAge));
  if (need.length) await once(`q:${need.join()}`, async () => { for (const q of await track(provider.quotes(need))) {
    // The fallback source leaves some fields empty; keep what an earlier full quote told us.
    const old = quoteMap.get(q.s); if (old) for (const k of ['name', 'avgVol', 'cap', 'pe']) q[k] ??= old[k];
    quoteMap.set(q.s, { ...q, at: Date.now() });
  } });
  return symbols.map((s) => quoteMap.get(s)).filter(Boolean);
}
/** The market is trading, judged from the exchange's own state on SPY. */
const nyClock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Regular-session hours by the clock. Only used until SPY's quote reports the real state, which also knows holidays. */
export function clockOpen(d = new Date()) {
  const p = Object.fromEntries(nyClock.formatToParts(d).map((x) => [x.type, x.value])), m = p.hour * 60 + Number(p.minute);
  return !['Sat', 'Sun'].includes(p.weekday) && m >= 570 && m < 960;
}
export const marketOpen = () => { const spy = quoteMap.get('SPY'), s = Date.now() - (spy?.at || 0) < 15 * 60e3 && spy.state; return s ? s === 'REGULAR' : clockOpen(); };

/** Full daily history, refreshed when the stored copy predates the latest session, with the live price merged into the last bar. */
export async function getDaily(symbol, { maxAge = 6 * 3600e3 } = {}) {
  let row = loadBars(symbol);
  if (!row || Date.now() - row.updated > maxAge) {
    try {
      const bars = await once(`h:${symbol}`, () => track(provider.history(symbol)));
      if (bars.length) { saveBars(symbol, bars); row = { updated: Date.now(), bars }; }
    } catch (e) { if (!row) throw e; }
  }
  if (!row) throw new Error('No price history');
  return mergeLive(row.bars, quoteMap.get(symbol));
}
export function mergeLive(bars, q) {
  if (!q?.price || !q.t || !bars.length) return bars;
  // Convert the exchange timestamp to its New York session date.
  const [m, d, y] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' }).format(q.t * 1000).split('/').map(Number);
  const day = Date.UTC(y, m - 1, d) / 1000, last = bars[bars.length - 1];
  if (day < last.t) return bars;
  // A live price far from the stored close means a split landed since the history was saved.
  if (q.prev && day > last.t && Math.abs(q.prev / last.c - 1) > 0.25) return bars;
  const bar = { t: day, o: q.open || (day === last.t ? last.o : q.price), h: Math.max(q.high || 0, q.price, day === last.t ? last.h : 0), l: Math.min(q.low || Infinity, q.price, day === last.t ? last.l : Infinity), c: q.price, v: q.vol || last.v };
  return day === last.t ? [...bars.slice(0, -1), bar] : [...bars, bar];
}
export const getIntraday = (symbol, interval) => memo(`i:${symbol}:${interval}`, interval === '1m' ? 20e3 : 60e3, () => provider.intraday(symbol, interval));

export async function getFundamentals(symbol, maxAge = 3 * 864e5, hint) {
  const c = cacheGet(`f:${symbol}`);
  if (c && Date.now() - c.updated < (c.value.basic ? 6 * 3600e3 : maxAge)) return c.value;
  try {
    const f = await once(`f:${symbol}`, () => provider.fundamentals(symbol));
    cacheSet(`f:${symbol}`, f);
    return f;
  } catch (e) {
    if (c && !c.value.basic) return c.value;
    if (!hint || !provider.basicFundamentals) { if (c) return c.value; throw e; }
    const f = await once(`fb:${symbol}`, () => provider.basicFundamentals(symbol, hint));
    cacheSet(`f:${symbol}`, f);
    return f;
  }
}
/** Quarterly results change every three months, so one fetch a day is plenty. */
export async function getQuarterly(symbol) {
  const c = cacheGet(`qr:${symbol}`);
  if (c && Date.now() - c.updated < 864e5) return c.value;
  const v = await once(`qr:${symbol}`, () => provider.quarterly(symbol)).catch(() => null);
  if (v) cacheSet(`qr:${symbol}`, v);
  return v || c?.value || [];
}
export const getNews = (symbol) => memo(`n:${symbol}`, 120e3, () => provider.news(symbol));
export const searchRemote = (q) => memo(`s:${q.toLowerCase()}`, 3600e3, () => provider.search(q));
