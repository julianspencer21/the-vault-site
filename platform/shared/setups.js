// Short grades, named setups and trade plans. Pure functions, shared by server and browser.
import { activeDivergence, last, pivots, round, rsi, sma } from './ta.js';

const usd = (n) => (n == null ? 'n/a' : `$${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`);
const pct = (n, d = 1) => `${n > 0 ? '+' : ''}${n.toFixed(d)}%`;

/** Bearish divergence is bullish divergence on the inverted chart: price makes a higher high while RSI makes a lower one. */
export function bearishDivergence(candles, r, maxAge) {
  const d = activeDivergence(candles.map((c) => ({ t: c.t, o: 1 / c.o, h: 1 / c.l, l: 1 / c.h, c: 1 / c.c })), r.map((x) => (x == null ? null : 100 - x)), { maxAge });
  return d && { t1: d.t1, t2: d.t2, p1: round(1 / d.p1), p2: round(1 / d.p2), r1: round(100 - d.r1, 1), r2: round(100 - d.r2, 1), age: d.age };
}

/** Average true range: the size of a normal day. */
export function atr(daily, n = 14) {
  if (daily.length <= n) return null;
  let s = 0;
  for (let i = daily.length - n; i < daily.length; i++) s += Math.max(daily[i].h - daily[i].l, Math.abs(daily[i].h - daily[i - 1].c), Math.abs(daily[i].l - daily[i - 1].c));
  return s / n;
}

/** The extra readings setups, plans and the short grade need on top of the main snapshot. */
export function structure(daily, weekly, zones, maxAge) {
  const closes = daily.map((b) => b.c), price = last(closes), m20 = sma(closes, 20), m50 = sma(closes, 50), m200 = sma(closes, 200);
  const slope = (m, n) => { const a = last(m), b = m[m.length - 1 - n]; return a && b ? round((a / b - 1) * 100, 1) : null; };
  const recent = daily.slice(-20), highs = pivots(daily.slice(-90), 'high', 4, 3).map((i) => daily.slice(-90)[i].h);
  // A breakout or breakdown: the level that held for about three months before the last 20 bars.
  const base = daily.slice(-85, -20), top = base.length > 40 ? Math.max(...base.map((b) => b.h)) : null, floor = base.length > 40 ? Math.min(...base.map((b) => b.l)) : null;
  const w = weekly.map((b) => b.c);
  return {
    atr: round(atr(daily), 4), sma20: round(last(m20)), slope50: slope(m50, 10), slope200: slope(m200, 21),
    low20: round(Math.min(...recent.map((b) => b.l))), high20: round(Math.max(...recent.map((b) => b.h))), chg5: closes.length > 5 ? round((price / closes[closes.length - 6] - 1) * 100, 1) : null,
    lowerHighs: highs.length >= 2 && highs.at(-1) < highs.at(-2),
    broke: { up: top && recent.some((b) => b.c > top * 1.005) ? round(top) : null, down: floor && recent.some((b) => b.c < floor * 0.995) ? round(floor) : null },
    // Zones price has fallen through are now resistance.
    resistance: zones.filter((z) => z.low > price * 1.005).map((z) => ({ low: round(z.low), high: round(z.high), touches: z.touches })).slice(0, 4),
    supports: zones.filter((z) => z.high < price * 0.995).map((z) => ({ low: round(z.low), high: round(z.high), touches: z.touches })).slice(-4),
    bear: { '1d': bearishDivergence(daily, rsi(closes), maxAge['1d']), '1wk': bearishDivergence(weekly, rsi(w), maxAge['1wk']) },
  };
}

/** The long setup that best describes the chart right now. `live` means every condition is in place. */
export function longSetup(t) {
  if (!t.x) return { name: 'No setup yet', live: false };
  const { x } = t, d = t.tf['1d'], w = t.tf['1wk'], dd = -t.drawdown, p = t.price, near = (a, b, k) => a && b && Math.abs(a / b - 1) * 100 <= k;
  const div = d.divergence || w.divergence, low = Math.min(...['1d', '1wk', '1mo'].map((k) => Math.min(t.tf[k].rsi ?? 100, t.tf[k].rsiLow ?? 100)));
  if (div && dd >= 40 && t.support) return { name: 'Deep value reversal', live: true };
  if (div) return { name: 'Bullish divergence', live: true };
  if (low < 35 && dd >= 20) return x.chg5 > 0 ? { name: 'Oversold reversal', live: true } : { name: 'Oversold, still falling', live: false };
  if (x.broke.up && near(p, x.broke.up, 3)) return { name: 'Break and retest', live: true };
  if (d.vs200 > 0 && x.slope200 > 0 && (near(p, d.sma50, 3) || near(p, x.sma20, 2)) && d.rsi < 60) return { name: 'Pullback in an uptrend', live: true };
  if (dd >= 40 && t.support) return { name: 'At support, no trigger yet', live: false };
  return { name: 'No setup yet', live: false };
}

export function shortSetup(t) {
  const { x } = t, d = t.tf['1d'], w = t.tf['1wk'], p = t.price, near = (m) => m && p <= m * 1.01 && p >= m * 0.96;
  if (x.bear['1wk'] || x.bear['1d']) return { name: 'Bearish divergence', live: true };
  if (x.broke.down && p <= x.broke.down * 1.01 && p >= x.broke.down * 0.95 && x.chg5 > -8) return { name: 'Breakdown and retest', live: true };
  if (d.vs200 < 0 && x.slope50 < 0 && (near(d.sma50) || near(d.sma200))) return { name: 'Rally to falling average', live: true };
  if (d.vs200 > 40 && w.rsi > 70) return { name: 'Stretched above 200 MA', live: x.chg5 < 0 };
  if (d.vs200 < 0) return { name: 'Downtrend, wait for a bounce', live: false };
  return { name: 'No setup', live: false };
}

/**
 * Short grade, 100 points, the swing model turned upside down:
 * trend 35 · bearish divergence 25 · rally into resistance 20 · room to fall 10 · lagging 10.
 */
export function gradeShort(t, bands) {
  if (!t?.x) return null;
  const { x } = t, d = t.tf['1d'], w = t.tf['1wk'], crit = [], p = t.price;
  const add = (key, label, points, max, detail) => crit.push({ key, label, points: round(points, 1), max, detail });
  const below = d.vs200 != null && d.vs200 < 0;
  add('trend', 'Below a falling 200-day MA', below ? (x.slope200 < 0 ? 15 : 8) : 0, 15, d.vs200 == null ? 'Not enough history' : `${pct(d.vs200)} from the 200-day, which is ${x.slope200 < 0 ? 'falling' : 'rising'}`);
  add('cross', '50-day under the 200-day', d.sma50 && d.sma200 && d.sma50 < d.sma200 ? 10 : 0, 10, d.sma200 ? `50-day ${usd(d.sma50)}, 200-day ${usd(d.sma200)}` : 'Not enough history');
  add('highs', 'Making lower highs', x.lowerHighs ? 10 : 0, 10, x.lowerHighs ? 'The latest swing high is lower than the one before' : 'No lower high yet');
  for (const [tf, max, label] of [['1wk', 15, 'Weekly'], ['1d', 10, 'Daily']]) { const b = x.bear[tf]; add(`bear${tf}`, `${label} bearish divergence`, b ? max : 0, max, b ? `Price ${usd(b.p1)} to ${usd(b.p2)} while RSI fell ${b.r1} to ${b.r2}` : 'No active divergence'); }
  const over = [[d.sma50, '50-day MA'], [d.sma200, '200-day MA'], [x.broke.down, 'broken support'], [x.resistance[0]?.low, 'resistance zone']].filter(([v]) => v && v >= p * 0.99).map(([v, n]) => [(v / p - 1) * 100, n, v]).sort((a, b) => a[0] - b[0])[0];
  add('level', 'Rallied into resistance', over ? (over[0] <= 2 ? 20 : over[0] <= 4 ? 13 : over[0] <= 7 ? 6 : 0) : 0, 20, over ? `${over[0].toFixed(1)}% under the ${over[1]} at ${usd(over[2])}` : 'Nothing overhead');
  const lowest = Math.min(d.rsi ?? 50, w.rsi ?? 50);
  add('room', 'Room to fall', lowest >= 45 ? 10 : lowest >= 38 ? 5 : 0, 10, `RSI daily ${d.rsi ?? 'n/a'}, weekly ${w.rsi ?? 'n/a'}`);
  add('lag', 'Falling over 3 months', t.perf.m3 < -10 ? 10 : t.perf.m3 < 0 ? 5 : 0, 10, t.perf.m3 == null ? 'Not enough history' : `${pct(t.perf.m3)} over 3 months`);
  let score = crit.reduce((a, c) => a + c.points, 0);
  const caps = [], cap = (n, why) => { if (score > n) { score = n; caps.push(why); } }, setup = shortSetup(t);
  if (lowest < 32) cap(29, 'Already oversold, where shorts get squeezed: capped at D+');
  if (!below && !x.bear['1wk'] && !x.bear['1d']) cap(29, 'Still in an uptrend: capped at D+');
  if (!setup.live) cap(50, 'The setup is not complete: capped at C+');
  score = Math.round(score);
  return { score, grade: bands.find((b) => score >= b[0])[1], setup, criteria: crit, caps };
}

/**
 * Entry, stop and two targets from real levels on the chart. The stop sits half an average day beyond the nearest level that
 * would prove the idea wrong, and never closer than one average day or further than 15%.
 */
export function tradePlan(t, side = 'long') {
  const { x, price: p } = t, d = t.tf['1d'], a = x?.atr;
  if (!a || !p) return null;
  const up = side === 'long', s = up ? 1 : -1;
  const anchor = up ? Math.min(x.low20, t.support && t.support.low < p ? t.support.low : Infinity) : Math.max(x.high20, 0);
  const why = up ? (t.support && t.support.low < x.low20 && t.support.low < p ? 'below the support zone' : 'below the 20-day low') : 'above the 20-day high';
  const raw = (p - anchor) * s + a * 0.5, risk = Math.min(Math.max(raw, a), p * 0.15), stop = p - s * risk;
  const at = (v, n) => ({ price: round(v), why: n });
  const levels = [[d.sma50, '50-day MA'], [d.sma200, '200-day MA'], [t.tf['1wk'].sma50, '50-week MA'], [t.tf['1wk'].sma200, '200-week MA'],
    ...(up ? x.resistance.map((z) => [z.low, `${z.touches}-touch resistance`]) : x.supports.map((z) => [z.high, `${z.touches}-touch support`])), ...(t.fib?.levels || []).map((l) => [l.price, `Fib ${l.r}`]), up ? [t.ath, 'all-time high'] : [t.lo52, '52-week low']]
    .filter(([v]) => v && (v - p) * s > a * 1.2).sort((m, n) => (m[0] - n[0]) * s);
  if (!levels.length) return { side, entry: round(p), stop: round(stop), stopWhy: raw > p * 0.15 ? 'at a 15% maximum loss' : why, riskPct: round((risk / p) * 100, 1), targets: [], rr: null };
  const first = levels[0], second = levels.find(([v]) => (v - first[0]) * s > a * 1.5), targets = [at(...first), ...(second ? [at(...second)] : [])].map((l) => ({ ...l, rr: round(((l.price - p) * s) / risk, 1) }));
  return { side, entry: round(p), stop: round(stop), stopWhy: raw > p * 0.15 ? 'at a 15% maximum loss' : raw < a ? 'one average day away' : why, riskPct: round((risk / p) * 100, 1), targets, rr: targets.at(-1).rr };
}

/** Shares that keep a stop-out inside the chosen risk without the position passing its own size limit. */
export function positionSize({ account, risk, maxPos = 20, entry, stop }) {
  const per = Math.abs(entry - stop);
  if (!(account > 0) || !(risk > 0) || !(per > 0) || !(entry > 0) || !(maxPos > 0)) return null;
  const byRisk = Math.floor((account * risk) / 100 / per), byCap = Math.floor((account * maxPos) / 100 / entry), shares = Math.max(0, Math.min(byRisk, byCap));
  return { shares, cost: shares * entry, loss: shares * per, capped: byCap < byRisk };
}
