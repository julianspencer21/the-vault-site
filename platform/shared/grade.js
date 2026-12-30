// VaultScope grading models. Every point awarded is explainable: each criterion carries its own detail text.
import { sma, rsi, resample, activeDivergence, supportZones, nearestSupport, macroFib, nearestFib, last, round } from './ta.js';
import { structure, longSetup, gradeShort as shortModel } from './setups.js';

export const SWING_MIN_CAP = 20e9;
export const RSI_RADAR = 35;
export const RSI_WATCH = 30;

const DIV_AGE = { '1d': 15, '1wk': 8, '1mo': 4 };
const TF_NAME = { '1d': 'Daily', '1wk': 'Weekly', '1mo': 'Monthly' };
const usd = (n) => (n == null ? 'n/a' : `$${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`);
const pct = (n, d = 1) => `${n > 0 ? '+' : ''}${n.toFixed(d)}%`;

function timeframe(candles, tf) {
  const closes = candles.map((c) => c.c);
  const r = rsi(closes);
  const m200 = last(sma(closes, 200)), m50 = last(sma(closes, 50));
  const price = last(closes);
  const recent = r.slice(tf === '1d' ? -10 : tf === '1wk' ? -4 : -2).filter((x) => x != null);
  const d = activeDivergence(candles, r, { maxAge: DIV_AGE[tf] });
  return {
    rsi: round(last(r), 1),
    rsiLow: recent.length ? round(Math.min(...recent), 1) : null,
    sma50: round(m50), sma200: round(m200),
    vs200: m200 ? round((price / m200 - 1) * 100, 1) : null,
    divergence: d && { t1: d.t1, t2: d.t2, p1: round(d.p1), p2: round(d.p2), r1: round(d.r1, 1), r2: round(d.r2, 1), age: d.age },
  };
}

/** Full technical snapshot from split-adjusted daily candles covering the whole listing history. */
export function technicals(daily) {
  if (!daily || daily.length < 60) return null;
  const weekly = resample(daily, '1wk'), monthly = resample(daily, '1mo');
  const price = last(daily).c;
  let ath = daily[0];
  for (const b of daily) if (b.h >= ath.h) ath = b;
  const year = daily.slice(-252);
  const hi52 = Math.max(...year.map((b) => b.h)), lo52 = Math.min(...year.map((b) => b.l));
  const zones = supportZones(weekly), zone = nearestSupport(zones, price);
  const fib = macroFib(weekly);
  const back = (n) => (daily.length > n ? round((price / daily[daily.length - 1 - n].c - 1) * 100, 1) : null);
  return {
    price: round(price), asOf: last(daily).t,
    ath: round(ath.h), athT: ath.t, drawdown: round((price / ath.h - 1) * 100, 1),
    hi52: round(hi52), lo52: round(lo52), from52: round((price / hi52 - 1) * 100, 1),
    perf: { m1: back(21), m3: back(63), y1: back(252) },
    tf: { '1d': timeframe(daily, '1d'), '1wk': timeframe(weekly, '1wk'), '1mo': timeframe(monthly, '1mo') },
    support: zone && { low: round(zone.low), high: round(zone.high), touches: zone.touches, years: round(zone.years, 1), dist: round(zone.dist * 100, 1) },
    fib: fib && { high: round(fib.high), low: round(fib.low), highT: fib.highT, lowT: fib.lowT, levels: fib.levels.map((l) => ({ r: l.r, price: round(l.price) })) },
    nearFib: (() => { const f = nearestFib(fib, price); return f && { r: f.r, price: round(f.price), dist: round(f.dist * 100, 1) }; })(),
    spark: weekly.slice(-52).map((b) => round(b.c)),
    x: structure(daily, weekly, zones, DIV_AGE),
  };
}

const swingBands = [[88, 'A+'], [80, 'A'], [72, 'A-'], [65, 'B+'], [58, 'B'], [51, 'B-'], [44, 'C+'], [37, 'C'], [30, 'C-'], [22, 'D+'], [12, 'D'], [0, 'D-']];
export const SWING_GRADES = swingBands.map((b) => b[1]);
export const LONG_GRADES = ['A', 'B', 'C', 'D', 'F'];
export const gradeRank = (g) => { const i = SWING_GRADES.indexOf(g); return i < 0 ? 99 : i; };

/**
 * Swing grade, A+ to D-. 100 points:
 * drawdown 20 · RSI 30 (weekly 15, monthly 10, daily 5) · bullish divergence 25 (weekly 15, daily 10)
 * · macro support 15 · fib confluence 10.
 */
export function gradeSwing(t) {
  if (!t) return null;
  const crit = [];
  const add = (key, label, points, max, detail) => crit.push({ key, label, points: round(points, 1), max, detail });
  const dd = -t.drawdown;

  add('drawdown', 'Down 40-50%+ from all-time high', dd >= 50 ? 20 : dd >= 40 ? 16 : dd >= 30 ? 7 : 0, 20,
    `${pct(t.drawdown)} from ATH of ${usd(t.ath)}`);

  for (const [tf, max] of [['1wk', 15], ['1mo', 10], ['1d', 5]]) {
    const x = t.tf[tf];
    let f = 0, note = 'Not enough history';
    if (x.rsi != null) {
      note = `RSI ${x.rsi}`;
      if (x.rsi < RSI_WATCH) { f = 1; note += ', deeply oversold'; }
      else if (x.rsi < RSI_RADAR) { f = 0.8; note += ', on the radar'; }
      else if (x.rsiLow != null && x.rsiLow < RSI_RADAR) { f = 0.6; note += `, recovering from ${x.rsiLow}`; }
      else if (x.rsi < 40) { f = 0.3; note += ', weak but not oversold'; }
    }
    add(`rsi${tf}`, `${TF_NAME[tf]} RSI under 35`, max * f, max, note);
  }

  for (const [tf, max] of [['1wk', 15], ['1d', 10]]) {
    const d = t.tf[tf].divergence;
    add(`div${tf}`, `${TF_NAME[tf]} bullish divergence`, d ? max : 0, max,
      d ? `Price ${usd(d.p1)} to ${usd(d.p2)} while RSI rose ${d.r1} to ${d.r2}` : 'No active divergence');
  }

  const z = t.support, w200 = t.tf['1wk'].vs200, m200 = t.tf['1mo'].vs200;
  let s = 0; const sup = [];
  if (z) {
    s = (z.touches >= 4 ? 13 : z.touches === 3 ? 11 : 8) * (Math.abs(z.dist) > 5 ? 0.6 : 1);
    sup.push(`${z.touches}-touch zone ${usd(z.low)}-${usd(z.high)}`);
  }
  if (w200 != null && Math.abs(w200) <= 6) { s += 5; sup.push(`at the 200-week MA (${pct(w200)})`); }
  if (m200 != null && Math.abs(m200) <= 6) { s += 5; sup.push(`at the 200-month MA (${pct(m200)})`); }
  add('support', 'Sitting on macro support', Math.min(15, s), 15, sup.join(', ') || 'No tested macro level nearby');

  const f = t.nearFib;
  const near = f && Math.abs(f.dist) <= 5, key = f && [0.5, 0.618, 0.786].includes(f.r);
  add('fib', 'Fibonacci confluence', near ? (key ? 10 : 6) * (Math.abs(f.dist) <= 3 ? 1 : 0.7) : 0, 10,
    f ? `${pct(f.dist)} from the ${f.r} level at ${usd(f.price)}` : t.fib ? 'No level within 15% of price' : 'No clear macro leg');

  let score = crit.reduce((a, c) => a + c.points, 0);
  const caps = [];
  const cap = (n, why) => { if (score > n) { score = n; caps.push(why); } };
  const oversold = ['1d', '1wk', '1mo'].some((k) => t.tf[k].rsi != null && Math.min(t.tf[k].rsi, t.tf[k].rsiLow ?? 100) < RSI_RADAR);
  if (dd < 30) cap(29, 'Less than 30% off highs: capped at D+');
  else if (dd < 40) cap(50, 'Less than 40% off highs: capped at C+');
  if (!oversold) cap(57, 'Not oversold on any timeframe: capped at B-');

  score = Math.round(score);
  const lowW = Math.min(t.tf['1wk'].rsi ?? 100, t.tf['1mo'].rsi ?? 100);
  const low = Math.min(lowW, t.tf['1d'].rsi ?? 100);
  return {
    score, grade: swingBands.find((b) => score >= b[0])[1],
    flag: lowW < RSI_WATCH ? 'hard' : low < RSI_WATCH ? 'watch' : low < RSI_RADAR ? 'radar' : null,
    criteria: crit, caps, setup: longSetup(t),
  };
}

/** Short grade, A+ to D-, on the same bands as the swing grade. */
export const gradeShort = (t) => shortModel(t, swingBands);

/** Quality gate for the swing scanner: large, and a real business making money. */
export function swingEligible(f) {
  if (f?.type && f.type !== 'EQUITY') return { ok: false, why: 'This is not a company' };
  const cap = f?.marketCap;
  if (!cap || cap < SWING_MIN_CAP) return { ok: false, why: 'Market cap under $20B' };
  const pos = [f.netIncome, f.operatingCashflow, f.freeCashflow].filter((x) => x != null);
  if (!pos.length) return { ok: false, why: 'Fundamentals unavailable' };
  if (!pos.some((x) => x > 0)) return { ok: false, why: 'No positive earnings or cash flow' };
  return { ok: true };
}

const THIN_MARGIN = /discount stores|department stores|grocery|food distribution|medical distribution|electronics & computer distribution|industrial distribution|healthcare plans|pharmaceutical retailers|auto & truck dealerships|internet retail|specialty retail|home improvement/i;
const usdBig = (n) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);
const p100 = (x) => (x == null ? null : x * 100);
/**
 * Long-term accumulation grade, A to F with no plus or minus.
 * Unavailable metrics are dropped and the score is rescaled; under 60% coverage the stock is not rated.
 */
export function gradeLong(f, t) {
  if (!f) return null;
  const crit = [];
  const fin = /financ/i.test(f.sector || '');
  // Grocers, distributors and insurers earn thin margins by design, so they get their own targets.
  const thin = THIN_MARGIN.test(f.industry || '');
  // `good` earns full points, `ok` earns half, in whichever direction is better.
  const add = (group, label, v, good, ok, max, fmt) => {
    if (v == null || !Number.isFinite(v)) return crit.push({ group, label, points: null, max, detail: 'Not reported' });
    const up = good > ok;
    const full = up ? v >= good : v <= good, half = up ? v >= ok : v <= ok;
    crit.push({ group, label, points: full ? max : half ? max / 2 : 0, max, detail: `${fmt(v)} (target ${up ? '≥' : '≤'} ${fmt(good)})` });
  };
  const P = (v) => `${v.toFixed(1)}%`, X = (v) => `${v.toFixed(1)}x`;
  const posOnly = (v) => (v != null && v > 0 ? v : v == null ? null : 999);

  add('Growth', 'Revenue growth (YoY)', p100(f.revenueGrowth), 10, 4, 10, P);
  add('Growth', 'Earnings growth (YoY)', p100(f.earningsGrowth), 10, 0, 8, P);
  add('Growth', '3-year revenue CAGR', p100(f.revenueCagr), 8, 3, 7, P);
  add('Profitability', 'Operating margin', p100(f.operatingMargin), thin ? 6 : 20, thin ? 3 : 10, 10, P);
  add('Profitability', 'Return on equity', p100(f.roe), 15, 8, 8, P);
  add('Profitability', 'Net margin', p100(f.profitMargin), thin ? 3 : 12, thin ? 1.5 : 5, 7, P);
  if (!fin) {
    add('Financial health', 'Free cash flow margin', f.freeCashflow != null && f.revenue ? (f.freeCashflow / f.revenue) * 100 : null, thin ? 4 : 12, thin ? 1.5 : 3, 9, P);
    add('Financial health', 'Net debt / EBITDA', f.ebitda > 0 && f.totalDebt != null ? (f.totalDebt - (f.cash || 0)) / f.ebitda : null, 1.5, 3.5, 8, X);
    add('Financial health', 'Current ratio', f.currentRatio, 1.2, 0.8, 3, X);
  }
  add('Valuation', 'Forward P/E', posOnly(f.forwardPE), 22, 35, 8, X);
  add('Valuation', 'PEG ratio', posOnly(f.peg), 1.5, 2.5, 5, X);
  if (!fin) add('Valuation', 'Free cash flow yield', f.freeCashflow != null && f.marketCap && !f.fxMismatch ? (f.freeCashflow / f.marketCap) * 100 : null, 4, 2, 7, P);
  // Insiders sell for many reasons but buy for one, so buying earns points and its absence is not held against a company.
  const ins = f.insider;
  if (ins) crit.push({ group: 'Insiders', label: 'Open-market insider buying', points: ins.buyValue >= 1e6 || ins.buyers >= 3 ? 5 : ins.buyValue > 0 ? 3 : null, max: 5, detail: ins.buyValue > 0 ? `${ins.buyers} ${ins.buyers === 1 ? 'insider' : 'insiders'} bought ${usdBig(ins.buyValue)} in 90 days` : `No open-market buys in 90 days${ins.sellValue ? `, ${usdBig(ins.sellValue)} sold` : ''}` });
  if (t) {
    add('Entry', 'Discount to all-time high', -t.drawdown, 20, 8, 5, P);
    const w = t.tf['1wk'].vs200;
    if (w != null) crit.push({ group: 'Entry', label: 'Price vs 200-week MA', points: w >= -10 && w <= 25 ? 5 : w > 25 && w <= 60 ? 2.5 : 0, max: 5, detail: `${pct(w)} (target -10% to +25%)` });
  }
  const rated = crit.filter((c) => c.points != null);
  const total = crit.filter((c) => c.group !== 'Insiders').reduce((a, c) => a + c.max, 0), max = rated.reduce((a, c) => a + c.max, 0);
  if (max < total * 0.6) return { score: null, grade: 'NR', criteria: crit, coverage: max / total };
  const score = Math.round((rated.reduce((a, c) => a + c.points, 0) / max) * 100);
  return { score, grade: score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 45 ? 'C' : score >= 30 ? 'D' : 'F', criteria: crit, coverage: max / total };
}
