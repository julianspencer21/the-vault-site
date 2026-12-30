// Simulated market for development, tests and offline demos (VAULT_DEMO=1).
// Nothing here is real: the UI shows a permanent "Simulated data" banner whenever this provider is active.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

const uni = JSON.parse(readFileSync(path.join(ROOT, 'seed/universe.json')));
const byS = new Map(uni.map((u) => [u.s, u]));
const INDEX = { '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq Composite', '^DJI': 'Dow Jones', '^RUT': 'Russell 2000', '^VIX': 'VIX', '^TNX': '10Y Yield', 'BTC-USD': 'Bitcoin' };
function rng(str) {
  let h = 1779033703;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19);
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(6.283185 * r());
const memo = new Map();
function build(s) {
  if (memo.has(s)) return memo.get(s);
  const r = rng(s), isIdx = s.startsWith('^') || !byS.has(s), n = 3000, days = [];
  let d = Math.floor(Date.now() / 864e5);
  while (days.length < n) { const w = new Date(d * 864e5).getUTCDay(); if (w && w < 6) days.push(d * 86400); d--; }
  days.reverse();
  // Shape: trend, prior base, run to a high, then for roughly a third of names a deep two-leg drawdown.
  const deep = !isIdx && r() < 0.34, fall = deep ? 0.42 + r() * 0.33 : r() * 0.22, topAt = n - Math.floor(deep ? 200 + r() * 420 : 10 + r() * 150);
  const grow = Math.log(2.2 + r() * 6), vol = s === '^VIX' ? 0.045 : isIdx ? 0.008 : 0.012 + r() * 0.013;
  let x = 0, amp = 0; const logs = [];
  for (let i = 0; i < n; i++) {
    const p = i / topAt, tr = i <= topAt ? grow * (p + 0.07 * Math.sin(p * 11 + r() * 0.05)) : (() => { const q = (i - topAt) / (n - 1 - topAt); const shape = q < 0.55 ? q / 0.55 * 0.93 : q < 0.75 ? 0.93 - 0.3 * Math.sin(((q - 0.55) / 0.2) * Math.PI) : 0.93 + 0.07 * ((q - 0.75) / 0.25); return grow + Math.log(1 - fall) * shape; })();
    x = x * 0.975 + gauss(r) * vol; amp = x;
    logs.push(s === '^VIX' ? Math.log(17) + x * 1.4 : s === '^TNX' ? Math.log(4.2) + x * 0.4 : tr + amp);
  }
  const start = s === '^VIX' || s === '^TNX' ? 1 : 12 + r() * 60;
  const bars = logs.map((l, i) => { const c = start * Math.exp(l), o = start * Math.exp(i ? logs[i - 1] : l) * (1 + gauss(r) * vol * 0.25), w = vol * 0.6 * c; return { t: days[i], o, h: Math.max(o, c) + r() * w, l: Math.min(o, c) - r() * w, c, v: Math.round((2e6 + r() * 2e7) * (1 + Math.abs(gauss(r)) * 0.4)) }; });
  memo.set(s, bars);
  return bars;
}
const fund = (s) => {
  const r = rng(`f${s}`), u = byS.get(s), good = r(), rev = (4 + r() ** 3 * 380) * 1e9, g = -0.04 + good * 0.24, om = 0.05 + good * 0.32, bars = build(s), price = bars.at(-1).c;
  const cap = u ? rev * (1.6 + good * 9) : null, ni = rev * om * 0.78, y = new Date().getUTCFullYear() - 1;
  return {
    symbol: s, name: u?.n || INDEX[s] || s, type: u ? 'EQUITY' : s.startsWith('^') ? 'INDEX' : 'ETF', sector: u?.sec || '', industry: u?.ind || '', summary: 'Simulated company profile. Connect live data to see the real business description.', website: '', employees: Math.round(rev / 4e5), country: 'United States',
    marketCap: cap, currency: 'USD', trailingPE: cap / ni, forwardPE: (cap / ni) * 0.88, peg: 0.8 + r() * 2.4, ps: cap / rev, pb: 2 + r() * 9, evEbitda: 8 + r() * 18, revenue: rev, revenueGrowth: g, earningsGrowth: g * 1.4 - 0.02, revenueCagr: g * 0.85,
    grossMargin: om + 0.2 + r() * 0.2, operatingMargin: om, profitMargin: om * 0.78, roe: 0.06 + good * 0.35, roa: 0.03 + good * 0.12, ebitda: rev * om * 1.25, totalDebt: rev * r() * 0.6, cash: rev * r() * 0.25, currentRatio: 0.7 + r() * 1.6, debtToEquity: r() * 180, operatingCashflow: ni * 1.25, freeCashflow: ni * (0.7 + r() * 0.5),
    netIncome: ni, eps: price / (cap / ni), beta: 0.6 + r() * 1.1, dividendYield: r() < 0.6 ? r() * 0.035 : null, payout: r() * 0.6, shortFloat: r() * 0.05, target: price * (0.95 + r() * 0.5), targetHigh: price * 1.7, targetLow: price * 0.8, analysts: 12 + Math.floor(r() * 30), rating: 'buy',
    ratings: { strongBuy: 6, buy: 12, hold: 8, sell: 1, strongSell: 0 }, earningsDate: Math.round(Date.now() / 1000 + r() * 80 * 86400), exDividend: null,
    annual: [4, 3, 2, 1, 0].map((k) => ({ y: y - k, revenue: rev / (1 + g * 0.85) ** k, netIncome: ni / (1 + g) ** k, fcf: (ni * 0.95) / (1 + g) ** k, eps: null, debt: null, equity: null, opIncome: (rev * om) / (1 + g) ** k, shares: null })),
    insider: r() < 0.3 ? { buyValue: 2.4e6, sellValue: 0, buyers: 2, recent: [{ kind: 'buy', t: Math.round(Date.now() / 1000) - 12 * 86400, value: 1.4e6, shares: 9000, name: 'Simulated Insider', role: 'Director' }] } : { buyValue: 0, sellValue: 3e6, buyers: 0, recent: [] },
  };
};
export const limited = () => false;
export const quarterly = async (s) => { const f = fund(s); return [7, 6, 5, 4, 3, 2, 1, 0].map((k) => ({ t: Math.round(Date.now() / 1000) - (30 + k * 91) * 86400, revenue: (f.revenue / 4) * (1 - k * 0.015), netIncome: (f.netIncome / 4) * (1 - k * 0.02), fcf: (f.freeCashflow / 4) * (1 - k * 0.02) })); };
const known = (s) => byS.has(s) || INDEX[s] || /^(SPY|QQQ|IWM|DIA|RSP|HYG|TLT|GLD|XL[A-Z]{1,2})$/.test(s);
export const quotes = async (symbols) => symbols.filter(known).map((s) => {
  const bars = build(s), b = bars.at(-1), prev = bars.at(-2).c, j = 1 + Math.sin(Date.now() / 7000 + s.length * 3 + s.charCodeAt(0)) * 0.0012, price = b.c * j, y = bars.slice(-252), f = fund(s);
  return { s, name: f.name, type: f.type, ex: 'Simulated', cur: 'USD', price, chg: price - prev, pct: (price / prev - 1) * 100, prev, open: b.o, high: Math.max(b.h, price), low: Math.min(b.l, price), vol: b.v, avgVol: 1.2e7, cap: f.marketCap, pe: f.trailingPE, hi52: Math.max(...y.map((x) => x.h)), lo52: Math.min(...y.map((x) => x.l)), state: 'REGULAR', delay: 0, t: Math.round(Date.now() / 1000), ext: null };
});
export const history = async (s) => { if (!known(s)) throw new Error('Unknown symbol'); return build(s).map((b) => ({ ...b })); };
export const intraday = async (s, interval) => {
  const step = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 }[interval], r = rng(s + interval), days = build(s).slice(-12), out = [];
  for (const d of days) { const n = Math.floor(23400 / step); let p = d.o; for (let i = 0; i < n; i++) { const c = i === n - 1 ? d.c : p + (d.c - p) / (n - i) + gauss(r) * d.c * 0.0012 * Math.sqrt(step / 300); out.push({ t: d.t + 52200 + i * step, o: p, h: Math.max(p, c) * 1.0006, l: Math.min(p, c) * 0.9994, c, v: Math.round(d.v / n) }); p = c; } }
  return out;
};
export const search = async (q) => uni.filter((u) => u.s.startsWith(q.toUpperCase()) || u.n.toLowerCase().includes(q.toLowerCase())).slice(0, 8).map((u) => ({ s: u.s, n: u.n, type: 'EQUITY', ex: 'Simulated' }));
export const news = async (s) => [1, 2, 3, 4, 5, 6].map((i) => ({ title: `Simulated headline ${i} for ${s}: sample text shown because live data is off`, url: 'https://example.com/', source: 'Simulated', t: Math.round(Date.now() / 1000) - i * 2700, tickers: [s] }));
export const fundamentals = async (s) => { if (!known(s)) throw new Error('Unknown symbol'); return fund(s); };
export const listings = async () => uni.map((u) => ({ s: u.s, n: u.n, cap: fund(u.s).marketCap, sec: u.sec, ind: u.ind }));
