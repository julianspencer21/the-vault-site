// Technical analysis primitives. Pure functions, no I/O: used by server and browser.
// Candle: { t: unix seconds, o, h, l, c, v }

export const last = (a) => a[a.length - 1];
export const round = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Number(n.toFixed(d)));

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let prev = 0;
  for (let i = 0; i < period; i++) prev += values[i] / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) out[i] = prev = values[i] * k + prev * (1 - k);
  return out;
}

/** Wilder's RSI, matching the standard charting-platform definition. */
export function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  const calc = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[period] = calc();
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = calc();
  }
  return out;
}

export function macd(values, fast = 12, slow = 26, signal = 9) {
  const f = ema(values, fast), s = ema(values, slow);
  const line = values.map((_, i) => (f[i] == null || s[i] == null ? null : f[i] - s[i]));
  const start = line.findIndex((v) => v != null);
  const sig = new Array(values.length).fill(null);
  if (start >= 0) ema(line.slice(start), signal).forEach((v, i) => { sig[start + i] = v; });
  return { line, signal: sig, hist: line.map((v, i) => (v == null || sig[i] == null ? null : v - sig[i])) };
}

export function bollinger(values, period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper = [], lower = [];
  for (let i = 0; i < values.length; i++) {
    if (mid[i] == null) { upper.push(null); lower.push(null); continue; }
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (values[j] - mid[i]) ** 2;
    const sd = Math.sqrt(v / period);
    upper.push(mid[i] + mult * sd); lower.push(mid[i] - mult * sd);
  }
  return { mid, upper, lower };
}

const DAY = 86400;
/** Bucket daily candles into weekly (Monday-keyed) or monthly candles. */
export function resample(daily, tf) {
  if (tf === '1d') return daily;
  const out = [];
  let key = null, cur = null;
  for (const b of daily) {
    let k;
    if (tf === '1wk') {
      const day = Math.floor(b.t / DAY);
      k = (day - ((day + 3) % 7)) * DAY; // 1970-01-01 was a Thursday
    } else {
      const d = new Date(b.t * 1000);
      k = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
    }
    if (k !== key) { cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; out.push(cur); key = k; }
    else {
      if (b.h > cur.h) cur.h = b.h;
      if (b.l < cur.l) cur.l = b.l;
      cur.c = b.c; cur.v += b.v;
    }
  }
  return out;
}

/** Swing pivots. `right` bars must print after a pivot before it is confirmed. */
export function pivots(candles, kind, left = 3, right = 2) {
  const k = kind === 'low' ? 'l' : 'h', sign = kind === 'low' ? 1 : -1;
  const out = [];
  for (let i = left; i < candles.length - right; i++) {
    const v = candles[i][k] * sign;
    let ok = true;
    for (let j = i - left; j <= i + right && ok; j++) if (j !== i && candles[j][k] * sign < v) ok = false;
    // On exact ties keep only the first bar.
    if (ok && candles[i - 1][k] === candles[i][k]) ok = false;
    if (ok) out.push(i);
  }
  return out;
}

/**
 * Regular bullish divergences: price prints a lower (or equal) low while RSI prints a higher low.
 * Each result carries `confirmed`, the first bar index at which it was knowable, so that
 * backtests never look ahead.
 */
export function bullishDivergences(candles, rsiArr, { left = 3, right = 2, minGap = 5, maxGap = 60 } = {}) {
  const lows = pivots(candles, 'low', left, right);
  const rsiAt = (i, end) => {
    let m = Infinity;
    for (let j = Math.max(0, i - 1); j <= Math.min(end, i + 1); j++) if (rsiArr[j] != null && rsiArr[j] < m) m = rsiArr[j];
    return m;
  };
  const out = [];
  for (let b = 1; b < lows.length; b++) {
    const i2 = lows[b], r2 = rsiAt(i2, i2 + right);
    let best = null;
    for (let a = b - 1; a >= 0; a--) {
      const i1 = lows[a], gap = i2 - i1;
      if (gap > maxGap) break;
      if (gap < minGap) continue;
      const r1 = rsiAt(i1, i1 + right);
      if (!Number.isFinite(r1) || !Number.isFinite(r2)) continue;
      if (r1 > 40 || r2 < r1 + 2 || candles[i2].l > candles[i1].l * 1.005) continue;
      // The connecting line must not be undercut by a lower low in between.
      let clean = true;
      for (let j = i1 + 1; j < i2 && clean; j++) if (candles[j].l < candles[i2].l) clean = false;
      if (clean && (!best || r2 - r1 > best.r2 - best.r1)) best = { i1, i2, r1, r2 };
    }
    if (best) out.push({ ...best, t1: candles[best.i1].t, t2: candles[i2].t, p1: candles[best.i1].l, p2: candles[i2].l, confirmed: i2 + right });
  }
  return out;
}

/** The latest divergence that is recent and has not been invalidated by a break of its low. */
export function activeDivergence(candles, rsiArr, { maxAge, ...opts } = {}) {
  const n = candles.length - 1;
  const d = last(bullishDivergences(candles, rsiArr, opts));
  if (!d || n - d.i2 > (maxAge ?? 12)) return null;
  for (let j = d.i2 + 1; j <= n; j++) if (candles[j].c < d.p2) return null;
  return { ...d, age: n - d.i2 };
}

/**
 * Horizontal macro support/resistance: weekly pivots clustered into price zones.
 * Very recent pivots are excluded so the current low cannot count as its own support.
 */
export function supportZones(weekly, { left = 4, right = 4, width = 0.05, exclude = 8 } = {}) {
  const usable = weekly.slice(0, Math.max(0, weekly.length - exclude));
  const pts = [
    ...pivots(usable, 'low', left, right).map((i) => ({ p: usable[i].l, t: usable[i].t })),
    ...pivots(usable, 'high', left, right).map((i) => ({ p: usable[i].h, t: usable[i].t })),
  ].sort((a, b) => a.p - b.p);
  const zones = [];
  for (const pt of pts) {
    const z = last(zones);
    if (z && pt.p <= z.low * (1 + width)) { z.pts.push(pt); z.high = pt.p; }
    else zones.push({ low: pt.p, high: pt.p, pts: [pt] });
  }
  return zones.filter((z) => z.pts.length >= 2).map((z) => {
    const ts = z.pts.map((p) => p.t);
    const first = Math.min(...ts), lastT = Math.max(...ts);
    return { low: z.low, high: z.high, mid: (z.low + z.high) / 2, touches: z.pts.length, first, last: lastT, years: (lastT - first) / (365.25 * DAY) };
  });
}

/** Zone the price is currently sitting in or just above. */
export function nearestSupport(zones, price) {
  let best = null;
  for (const z of zones) {
    if (price < z.low * 0.99 || price > z.high * 1.1) continue;
    const dist = price > z.high ? price / z.high - 1 : price < z.low ? price / z.low - 1 : 0;
    const score = Math.min(z.touches, 6) - Math.abs(dist) * 40;
    if (!best || score > best.score) best = { ...z, dist, score };
  }
  return best;
}

export const FIB_LEVELS = [0.236, 0.382, 0.5, 0.618, 0.786, 0.886];
/** Retracement of the macro leg: lowest weekly low in the 5 years before the all-time high, up to that high. */
export function macroFib(weekly) {
  if (weekly.length < 30) return null;
  let hi = 0;
  for (let i = 1; i < weekly.length; i++) if (weekly[i].h >= weekly[hi].h) hi = i;
  let lo = Math.max(0, hi - 260);
  for (let i = lo; i <= hi; i++) if (weekly[i].l < weekly[lo].l) lo = i;
  const high = weekly[hi].h, low = weekly[lo].l;
  if (hi === lo || high <= low * 1.2) return null;
  return { high, low, highT: weekly[hi].t, lowT: weekly[lo].t, levels: FIB_LEVELS.map((r) => ({ r, price: high - (high - low) * r })) };
}

export function nearestFib(fib, price) {
  if (!fib) return null;
  let best = null;
  for (const l of fib.levels) {
    const dist = price / l.price - 1;
    if (!best || Math.abs(dist) < Math.abs(best.dist)) best = { ...l, dist };
  }
  return best && Math.abs(best.dist) <= 0.15 ? best : null;
}
