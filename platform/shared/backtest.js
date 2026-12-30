// Event-driven, long-only backtester. Signals are read at the close and filled at the next open.
import { sma, ema, rsi, macd, bullishDivergences } from './ta.js';

const cross = (a, b, i) => i > 0 && a[i] != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && a[i - 1] <= b[i - 1] && a[i] > b[i];

export const STRATEGIES = {
  vault: {
    name: 'Vault Swing', blurb: 'Deep drawdown from highs, oversold RSI and a confirmed bullish divergence. The same logic the swing scanner grades.',
    params: { drawdown: ['Min drawdown %', 40], rsi: ['RSI under', 35], exitRsi: ['Exit RSI over', 65] }, risk: { stop: 12, target: 40, maxBars: 0 },
    build(x, p) {
      const divAt = new Set(bullishDivergences(x.candles, x.rsi).map((d) => d.confirmed));
      return {
        entry: (i) => divAt.has(i) && x.dd[i] <= -p.drawdown && Math.min(...x.rsi.slice(Math.max(0, i - 20), i + 1).filter((v) => v != null)) < p.rsi,
        exit: (i) => x.rsi[i] > p.exitRsi,
      };
    },
  },
  rsi: {
    name: 'RSI Mean Reversion', blurb: 'Buy when RSI climbs back out of oversold, sell into strength.',
    params: { rsi: ['Oversold level', 30], exitRsi: ['Exit RSI over', 60] }, risk: { stop: 10, target: 0, maxBars: 0 },
    build: (x, p) => ({ entry: (i) => x.rsi[i - 1] != null && x.rsi[i - 1] < p.rsi && x.rsi[i] >= p.rsi, exit: (i) => x.rsi[i] > p.exitRsi }),
  },
  golden: {
    name: 'Golden Cross', blurb: '50 MA crossing over the 200 MA, held until it crosses back under.',
    params: { fast: ['Fast MA', 50], slow: ['Slow MA', 200] }, risk: { stop: 0, target: 0, maxBars: 0 },
    build(x, p) { const f = sma(x.closes, p.fast), s = sma(x.closes, p.slow); return { entry: (i) => cross(f, s, i), exit: (i) => cross(s, f, i) }; },
  },
  reclaim: {
    name: '200 MA Reclaim', blurb: 'Buy the close that takes back the 200 MA, exit on a close below it.',
    params: { slow: ['MA length', 200], buffer: ['Exit buffer %', 3] }, risk: { stop: 0, target: 0, maxBars: 0 },
    build(x, p) { const s = sma(x.closes, p.slow); return { entry: (i) => cross(x.closes, s, i), exit: (i) => s[i] != null && x.closes[i] < s[i] * (1 - p.buffer / 100) }; },
  },
  macd: {
    name: 'MACD Trend', blurb: 'MACD crossing over its signal while price holds above a trend filter.',
    params: { trend: ['Trend EMA', 200] }, risk: { stop: 8, target: 0, maxBars: 0 },
    build(x, p) { const m = macd(x.closes), e = ema(x.closes, p.trend); return { entry: (i) => cross(m.line, m.signal, i) && e[i] != null && x.closes[i] > e[i], exit: (i) => cross(m.signal, m.line, i) }; },
  },
  breakout: {
    name: 'Channel Breakout', blurb: 'Buy a new N-bar closing high, exit on an M-bar closing low.',
    params: { hi: ['Entry lookback', 55], lo: ['Exit lookback', 20] }, risk: { stop: 10, target: 0, maxBars: 0 },
    build(x, p) {
      return {
        entry: (i) => i > p.hi && x.closes[i] > Math.max(...x.closes.slice(i - p.hi, i)),
        exit: (i) => i > p.lo && x.closes[i] < Math.min(...x.closes.slice(i - p.lo, i)),
      };
    },
  },
};

export function runBacktest(candles, key, { params = {}, stop = 0, target = 0, maxBars = 0, costBps = 5, capital = 10000, from = 0 } = {}) {
  const strat = STRATEGIES[key];
  if (!strat) throw new Error('Unknown strategy');
  const p = Object.fromEntries(Object.entries(strat.params).map(([k, d]) => [k, Number(params[k] ?? d[1])]));
  const closes = candles.map((c) => c.c);
  let peak = 0;
  // Indicators see all history; trading starts at `from`.
  const x = { candles, closes, rsi: rsi(closes), dd: candles.map((c) => { peak = Math.max(peak, c.h); return (c.c / peak - 1) * 100; }) };
  const sig = strat.build(x, p);
  const cost = costBps / 1e4;
  const start = Math.max(1, candles.findIndex((c) => c.t >= from));
  let cash = capital, pos = null, held = 0;
  const trades = [], equity = [];
  const close = (i, price, reason) => {
    const fill = price * (1 - cost);
    cash = pos.shares * fill;
    trades.push({ entryT: pos.t, exitT: candles[i].t, entry: pos.entry, exit: fill, ret: (fill / pos.entry - 1) * 100, pnl: pos.shares * (fill - pos.entry), bars: i - pos.i, reason });
    pos = null;
  };
  for (let i = start; i < candles.length; i++) {
    const b = candles[i];
    let justExited = false;
    if (pos && sig.exit(i - 1)) { close(i, b.o, 'Signal'); justExited = true; }
    else if (pos && maxBars && i - pos.i >= maxBars) { close(i, b.o, 'Time'); justExited = true; }
    if (!pos && !justExited && i - 1 >= start && sig.entry(i - 1)) { const e = b.o * (1 + cost); pos = { entry: e, shares: cash / e, t: b.t, i }; }
    if (pos) {
      held++;
      const sl = stop ? pos.entry * (1 - stop / 100) : 0, tp = target ? pos.entry * (1 + target / 100) : Infinity;
      // If one bar spans both levels, assume the stop filled first.
      if (b.l <= sl) close(i, Math.min(b.o, sl), 'Stop');
      else if (b.h >= tp) close(i, Math.max(b.o, tp), 'Target');
    }
    equity.push({ t: b.t, v: pos ? pos.shares * b.c : cash });
  }
  const open = pos && { entryT: pos.t, entry: pos.entry, ret: (closes[closes.length - 1] / pos.entry - 1) * 100 };
  const base = candles[start]?.o;
  const hold = candles.slice(start).map((c) => ({ t: c.t, v: (capital * c.c) / base }));
  return { trades, equity, hold, open, stats: summarize(trades, equity, hold, capital, held) };
}

export function curveStats(curve, capital) {
  if (curve.length < 2) return { total: 0, cagr: null, maxDD: 0, sharpe: null };
  let peak = capital, maxDD = 0;
  const rets = [];
  curve.forEach((e, i) => { peak = Math.max(peak, e.v); maxDD = Math.min(maxDD, e.v / peak - 1); if (i) rets.push(e.v / curve[i - 1].v - 1); });
  const years = (curve[curve.length - 1].t - curve[0].t) / (365.25 * 86400);
  const end = curve[curve.length - 1].v, mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  return { total: (end / capital - 1) * 100, cagr: years >= 0.5 ? ((end / capital) ** (1 / years) - 1) * 100 : null, maxDD: maxDD * 100, sharpe: sd ? (mean / sd) * Math.sqrt(rets.length / years) : null, end };
}

function summarize(trades, equity, hold, capital, held) {
  const wins = trades.filter((t) => t.pnl > 0), losses = trades.filter((t) => t.pnl <= 0);
  const sum = (a, k) => a.reduce((s, t) => s + t[k], 0);
  return {
    ...curveStats(equity, capital), hold: curveStats(hold, capital),
    trades: trades.length, winRate: trades.length ? (wins.length / trades.length) * 100 : null,
    profitFactor: losses.length && sum(losses, 'pnl') ? sum(wins, 'pnl') / -sum(losses, 'pnl') : null,
    avgWin: wins.length ? sum(wins, 'ret') / wins.length : null, avgLoss: losses.length ? sum(losses, 'ret') / losses.length : null,
    expectancy: trades.length ? sum(trades, 'ret') / trades.length : null, exposure: equity.length ? (held / equity.length) * 100 : 0,
  };
}

/** Plain monthly DCA versus DCA that scales with drawdown, RSI and distance to the 200-week MA. Unspent cash carries over. */
export function dcaSim(monthly, weekly200At, { amount = 500, from = 0, maxMult = 3 } = {}) {
  const r = rsi(monthly.map((c) => c.c));
  let peak = 0;
  const run = { plain: { shares: 0, spent: 0 }, smart: { shares: 0, spent: 0, cash: 0 } };
  const rows = [];
  let contributed = 0;
  monthly.forEach((b, i) => {
    peak = Math.max(peak, i ? monthly[i - 1].h : b.o);
    if (b.t < from || i < 1) return;
    // Decide with what was known at the prior month's close, buy at this month's open.
    const px = b.o, dd = (px / peak - 1) * 100, rs = r[i - 1], w = weekly200At(b.t);
    const mult = dcaMultiplier({ drawdown: dd, rsi: rs, vs200: w ? (px / w - 1) * 100 : null }, maxMult);
    contributed += amount;
    run.plain.shares += amount / px; run.plain.spent += amount;
    run.smart.cash += amount;
    const spend = Math.min(run.smart.cash, amount * mult);
    run.smart.cash -= spend; run.smart.spent += spend; run.smart.shares += spend / px;
    rows.push({ t: b.t, contributed, plain: run.plain.shares * b.c, smart: run.smart.shares * b.c + run.smart.cash, mult });
  });
  const out = (x) => ({ shares: x.shares, spent: x.spent, cash: x.cash || 0, avg: x.shares ? x.spent / x.shares : null });
  return { rows, plain: out(run.plain), smart: out(run.smart), contributed };
}

export function dcaMultiplier({ drawdown, rsi: r, vs200 }, max = 3) {
  let m = 0.5;
  if (drawdown <= -10) m += 0.35;
  if (drawdown <= -20) m += 0.45;
  if (drawdown <= -35) m += 0.6;
  if (r != null && r < 45) m += 0.35;
  if (r != null && r < 35) m += 0.45;
  if (vs200 != null && vs200 < 15) m += 0.35;
  if (vs200 != null && vs200 < 0) m += 0.45;
  return Math.min(max, Math.round(m * 20) / 20);
}
