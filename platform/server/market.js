import { getDaily, getQuotes } from './data.js';
import { rows } from './scanner.js';
import { sma, rsi, last, round } from '../shared/ta.js';

export const INDICES = [['^GSPC', 'S&P 500'], ['^IXIC', 'Nasdaq'], ['^DJI', 'Dow'], ['^RUT', 'Russell 2000'], ['^VIX', 'VIX'], ['^TNX', '10Y yield'], ['BTC-USD', 'Bitcoin']];
export const SECTORS = [['XLK', 'Technology'], ['XLC', 'Communication'], ['XLY', 'Discretionary'], ['XLF', 'Financials'], ['XLV', 'Health care'], ['XLI', 'Industrials'], ['XLP', 'Staples'], ['XLE', 'Energy'], ['XLU', 'Utilities'], ['XLRE', 'Real estate'], ['XLB', 'Materials']];

const snap = async (s) => {
  try {
    const b = await getDaily(s), c = b.map((x) => x.c), p = last(c), m50 = last(sma(c, 50)), m200 = last(sma(c, 200)), hi = Math.max(...b.slice(-252).map((x) => x.h));
    return { s, price: p, vs50: (p / m50 - 1) * 100, vs200: (p / m200 - 1) * 100, golden: m50 > m200, rsi: round(last(rsi(c)), 1), from52: (p / hi - 1) * 100, m1: (p / c[c.length - 22] - 1) * 100, y1: (p / c[Math.max(0, c.length - 253)] - 1) * 100 };
  } catch { return null; }
};
let cached = null, at = 0, pending = null;
export function marketHealth() {
  if (cached && Date.now() - at < 60e3) return Promise.resolve(cached);
  return (pending ??= compute().then((r) => { cached = r; at = Date.now(); return r; }).finally(() => { pending = null; }));
}
async function compute() {
  const quotes = await getQuotes([...INDICES, ...SECTORS].map((x) => x[0]).concat(['SPY', 'QQQ', 'IWM', 'HYG', 'TLT', 'RSP']), 20e3).catch(() => []);
  const [spy, qqq, iwm, vix, hyg, tlt] = await Promise.all(['SPY', 'QQQ', 'IWM', '^VIX', 'HYG', 'TLT'].map(snap));
  const sectors = (await Promise.all(SECTORS.map(async ([s, n]) => { const x = await snap(s); return x && { ...x, name: n, pct: quotes.find((q) => q.s === s)?.pct ?? null }; }))).filter(Boolean);
  const all = [...rows.values()], share = (k) => { const a = all.filter((r) => r[k] != null); return a.length >= 50 ? (a.filter((r) => r[k] > 0).length / a.length) * 100 : null; };
  const breadth = { n: all.length, above200: share('vD'), above50: share('v50'), nearHigh: all.length ? (all.filter((r) => r.from52 > -3).length / all.length) * 100 : null, bear: all.length ? (all.filter((r) => r.dd <= -40).length / all.length) * 100 : null, oversold: all.filter((r) => r.rW != null && r.rW < 35).length };
  const clamp = (x) => Math.max(0, Math.min(100, x)), parts = [];
  const add = (key, label, weight, score, detail) => score != null && Number.isFinite(score) && parts.push({ key, label, weight, score: Math.round(clamp(score)), detail });
  const f = (n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
  if (spy) add('spy', 'S&P 500 trend', 25, 50 + spy.vs200 * 4 + (spy.vs50 > 0 ? 10 : -10) + (spy.golden ? 8 : -8), `SPY ${f(spy.vs200)} vs 200-day, ${f(spy.vs50)} vs 50-day`);
  if (qqq) add('qqq', 'Nasdaq 100 trend', 15, 50 + qqq.vs200 * 3 + (qqq.vs50 > 0 ? 10 : -10) + (qqq.golden ? 8 : -8), `QQQ ${f(qqq.vs200)} vs 200-day, ${f(qqq.vs50)} vs 50-day`);
  if (iwm) add('iwm', 'Small-cap participation', 10, 50 + iwm.vs200 * 4, `IWM ${f(iwm.vs200)} vs 200-day`);
  if (breadth.above200 != null) add('breadth', 'Breadth above 200-day', 20, breadth.above200 * 1.25 - 10, `${breadth.above200.toFixed(0)}% of ${breadth.n} large caps`);
  if (vix) add('vix', 'Volatility', 20, 100 - (vix.price - 12) * 4.5, `VIX at ${vix.price.toFixed(1)}`);
  if (hyg && tlt) add('credit', 'Credit risk appetite', 10, 50 + (hyg.m1 - tlt.m1) * 7, `High yield ${f(hyg.m1)} vs Treasuries ${f(tlt.m1)}, 1 month`);
  const w = parts.reduce((a, p) => a + p.weight, 0), score = w ? Math.round(parts.reduce((a, p) => a + p.score * p.weight, 0) / w) : null;
  const label = score == null ? 'Unavailable' : score >= 70 ? 'Risk on' : score >= 55 ? 'Constructive' : score >= 40 ? 'Mixed' : score >= 25 ? 'Defensive' : 'Risk off';
  return { score, label, parts, breadth, sectors, indices: INDICES.map(([s, n]) => ({ ...quotes.find((q) => q.s === s), s, n })), t: Date.now() };
}
