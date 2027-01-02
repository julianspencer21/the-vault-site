import test from 'node:test';
import assert from 'node:assert/strict';
import { rsi, sma, resample, bullishDivergences, supportZones, macroFib } from '../shared/ta.js';
import { technicals, gradeSwing, gradeLong, swingEligible, SWING_GRADES, LONG_GRADES } from '../shared/grade.js';
import { runBacktest, STRATEGIES, dcaSim } from '../shared/backtest.js';
import { journalStats, importTrades, propStatus, tradePnl } from '../shared/journal.js';
import * as demo from '../server/demo.js';
import { parseRss } from '../server/news.js';
import { mergeLive } from '../server/data.js';

const bar = (i, c, w = 0.5) => ({ t: 1.5e9 + i * 86400, o: c, h: c + w, l: c - w, c, v: 1 });

test('Wilder RSI matches the published StockCharts reference series', () => {
  const v = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282, 46.282, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439];
  const r = rsi(v);
  assert.equal(r[13], null);
  assert.ok(Math.abs(r[14] - 70.53) < 0.1, String(r[14]));
  assert.ok(Math.abs(r[19] - 57.97) < 0.15, String(r[19]));
});
test('SMA and weekly/monthly resampling', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  const mon = Date.UTC(2024, 0, 1) / 1000; // a Monday
  const d = Array.from({ length: 10 }, (_, i) => ({ t: mon + (i + (i > 4 ? 2 : 0)) * 86400, o: i, h: i + 1, l: i - 1, c: i, v: 1 }));
  const w = resample(d, '1wk');
  assert.equal(w.length, 2);
  assert.deepEqual([w[0].t, w[0].o, w[0].h, w[0].l, w[0].c, w[0].v], [mon, 0, 5, -1, 4, 5]);
  assert.equal(resample(d, '1mo').length, 1);
});
const divergent = () => {
  // Hard selloff to a low, bounce, then a slow drift to a marginal new low: momentum improves.
  const c = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i) * 0.6);
  for (let i = 1; i <= 8; i++) c.push(100 - i * 4);
  for (let i = 1; i <= 8; i++) c.push(68 + i * 1.6);
  for (let i = 1; i <= 16; i++) c.push(80.8 - i * 0.86);
  for (let i = 1; i <= 6; i++) c.push(67.04 + i * 1.2);
  return c.map((x, i) => bar(i, x));
};
test('bullish divergence is found and only becomes known after confirmation', () => {
  const b = divergent(), r = rsi(b.map((x) => x.c)), d = bullishDivergences(b, r);
  assert.ok(d.length >= 1);
  const x = d.at(-1);
  assert.ok(x.p2 <= x.p1 * 1.005 && x.r2 > x.r1 && x.confirmed === x.i2 + 2);
  const cut = b.slice(0, x.confirmed);
  assert.equal(bullishDivergences(cut, r.slice(0, x.confirmed)).filter((y) => y.i2 === x.i2).length, 0);
});
test('no divergence in a steady decline', () => {
  const b = Array.from({ length: 120 }, (_, i) => bar(i, 200 - i + Math.sin(i / 3) * 2)), r = rsi(b.map((x) => x.c));
  assert.equal(bullishDivergences(b, r).filter((d) => d.r2 <= d.r1).length, 0);
});
test('support zones need two touches; fib spans the macro leg', () => {
  const w = Array.from({ length: 200 }, (_, i) => bar(i * 7, 100 + 20 * Math.sin(i / 8)));
  assert.ok(supportZones(w).every((z) => z.touches >= 2));
  const up = Array.from({ length: 150 }, (_, i) => bar(i * 7, 50 + i)), f = macroFib(up);
  assert.equal(f.high, 199.5); assert.equal(f.low, 49.5);
  assert.equal(f.levels.find((l) => l.r === 0.5).price, 124.5);
});

const tf = (r, div = null, vs200 = 40) => ({ rsi: r, rsiLow: r, vs200, divergence: div });
const D = { p1: 10, p2: 9, r1: 25, r2: 33 };
const snap = (o) => ({ price: 50, ath: 110, drawdown: -55, tf: { '1d': tf(28, D), '1wk': tf(27, D), '1mo': tf(33) }, support: { low: 48, high: 51, touches: 5, dist: 0 }, nearFib: { r: 0.618, price: 50, dist: 0 }, ...o });
test('swing grading: textbook setup is A+, bad setup is D-range, never F', () => {
  const best = gradeSwing(snap({}));
  assert.equal(best.grade, 'A+'); assert.equal(best.flag, 'hard');
  assert.equal(best.criteria.reduce((a, c) => a + c.max, 0), 100);
  const bad = gradeSwing(snap({ drawdown: -3, tf: { '1d': tf(62), '1wk': tf(66), '1mo': tf(70) }, support: null, nearFib: null }));
  assert.equal(bad.grade[0], 'D'); assert.equal(bad.flag, null);
  assert.ok(!SWING_GRADES.some((g) => g.startsWith('F')) && SWING_GRADES.length === 12);
});
test('swing caps: shallow drawdown cannot reach the B range', () => {
  assert.equal(gradeSwing(snap({ drawdown: -35 })).grade, 'C+');
  assert.equal(gradeSwing(snap({ drawdown: -10 })).grade, 'D+');
});
test('$20B and profitability gate', () => {
  assert.equal(swingEligible({ marketCap: 19.9e9, netIncome: 1 }).ok, false);
  assert.equal(swingEligible({ marketCap: 20e9, netIncome: 1 }).ok, true);
  assert.equal(swingEligible({ marketCap: 50e9, netIncome: -1, freeCashflow: -1 }).ok, false);
});
test('long-term grade is a plain letter, NR when data is thin', () => {
  const f = { sector: 'Technology', marketCap: 1e12, revenue: 2e11, revenueGrowth: 0.2, earningsGrowth: 0.25, revenueCagr: 0.15, operatingMargin: 0.35, roe: 0.4, profitMargin: 0.28, freeCashflow: 5e10, ebitda: 8e10, totalDebt: 2e10, cash: 5e10, currentRatio: 2, forwardPE: 20, peg: 1.2 };
  assert.equal(gradeLong(f, snap({})).grade, 'A');
  const poor = { ...f, revenueGrowth: -0.1, earningsGrowth: -0.4, revenueCagr: -0.02, operatingMargin: 0.02, roe: 0.01, profitMargin: 0.01, freeCashflow: -1e9, totalDebt: 5e11, currentRatio: 0.5, forwardPE: -5, peg: null };
  assert.equal(gradeLong(poor, null).grade, 'F');
  assert.equal(gradeLong({ sector: '' }, null).grade, 'NR');
  assert.ok(LONG_GRADES.every((g) => g.length === 1));
});
test('technicals run over a full simulated history', async () => {
  const t = technicals(await demo.history('NKE'));
  assert.ok(t.drawdown <= 0 && t.ath >= t.price && t.tf['1mo'].rsi != null && t.spark.length === 52);
});

test('backtests fill at the next open, never look ahead, and gap stops fill at the open', async () => {
  const bars = await demo.history('AMD');
  for (const k of Object.keys(STRATEGIES)) {
    const full = runBacktest(bars, k), cut = runBacktest(bars.slice(0, 2000), k);
    const end = bars[1999].t, a = full.trades.filter((t) => t.exitT <= end);
    assert.deepEqual(a, cut.trades.filter((t) => t.exitT <= end), `${k} changed when future bars were added`);
    for (const t of full.trades) assert.ok(t.exitT >= t.entryT);
  }
  // Buys at 100 after the breakout; gap down through a 10% stop fills at the open of 80.
  const b = [...Array.from({ length: 60 }, (_, i) => bar(i, 100 + i * 0.01)), bar(60, 101), { t: 1.5e9 + 61 * 86400, o: 80, h: 81, l: 79, c: 80, v: 1 }];
  const r = runBacktest(b, 'breakout', { stop: 10, costBps: 0 });
  assert.equal(r.trades.at(-1).exit, 80); assert.equal(r.trades.at(-1).reason, 'Stop');
});
test('DCA simulation conserves cash', async () => {
  const m = resample(await demo.history('KO'), '1mo'), r = dcaSim(m, () => null, { amount: 100 });
  assert.ok(Math.abs(r.smart.spent + r.smart.cash - r.contributed) < 1e-6);
  assert.equal(r.plain.spent, r.contributed);
});

const T = (o) => ({ symbol: 'A', side: 'long', qty: 10, entry: 10, exit: 12, opened: '2024-01-02T10:00', closed: '2024-01-03T10:00', account: 'P', ...o });
test('journal P&L and stats', () => {
  assert.equal(tradePnl(T({ fees: 1 })), 19);
  assert.equal(tradePnl(T({ side: 'short' })), -20);
  assert.equal(tradePnl(T({ exit: null })), null);
  const s = journalStats([T({}), T({ exit: 9 }), T({ exit: null })]);
  assert.deepEqual([s.net, s.winRate, s.profitFactor, s.open, s.maxDD], [10, 50, 2, 1, -10]);
});
test('CSV import: round trips, futures multiplier, and raw fills paired FIFO', () => {
  const a = importTrades('Symbol,Side,Qty,Entry Price,Exit Price,Entry Date,Exit Date,PnL\nES,Short,2,"5,000",4990,2024-01-02,2024-01-02,1000\n').trades[0];
  assert.equal(a.multiplier, 50); assert.equal(tradePnl(a), 1000);
  const f = importTrades('symbol,side,qty,price,time,fees\nXYZ,buy,100,10,2024-01-02 10:00,1\nXYZ,buy,100,11,2024-01-03 10:00,1\nXYZ,sell,150,12,2024-01-04 10:00,3\n').trades;
  assert.deepEqual(f.map((t) => [t.qty, t.entry, t.exit]), [[100, 10, 12], [50, 11, 12], [50, 11, null]]);
  assert.ok(Math.abs(f.reduce((x, t) => x + t.fees, 0) - 5) < 1e-6);
  assert.match(importTrades('foo,bar\n1,2').error, /Missing column/);
});
test('prop firm rules: trailing drawdown and daily loss', () => {
  const acct = { name: 'P', size: 1000, target: 100, maxLoss: 50, dailyLoss: 40, trailing: true };
  const day = (d, p) => T({ exit: 10 + p / 10, closed: `2024-01-0${d}T10:00` });
  assert.equal(propStatus(acct, [day(1, 60), day(2, 45)]).passed, true);
  assert.match(propStatus(acct, [day(1, 60), day(2, -30), day(3, -30)]).breached, /Maximum loss/);
  assert.match(propStatus(acct, [day(1, -41)]).breached, /Daily loss/);
});
test('RSS parsing decodes entities and drops non-http links', () => {
  const x = parseRss('<item><title><![CDATA[A &amp; B]]></title><link>https://x.com/a</link><pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate></item><item><title>bad</title><link>javascript:alert(1)</link><pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate></item>', 'S', 'Top');
  assert.equal(x.length, 1); assert.equal(x[0].title, 'A & B');
});
test('live price merges into the current session and skips unadjusted splits', () => {
  const d = Date.UTC(2024, 0, 2) / 1000, bars = [{ t: d, o: 10, h: 11, l: 9, c: 10, v: 1 }];
  assert.equal(mergeLive(bars, { price: 12, t: d + 60000, prev: 9 }).at(-1).h, 12);
  assert.equal(mergeLive(bars, { price: 12, t: d + 86400 + 60000, prev: 10 }).length, 2);
  assert.equal(mergeLive(bars, { price: 1.2, t: d + 86400 + 60000, prev: 1 }).length, 1);
});

test('a level price has broken below is not support', async () => {
  const { nearestSupport } = await import('../shared/ta.js');
  const zones = [{ low: 100, high: 104, touches: 5 }];
  assert.ok(nearestSupport(zones, 102));
  assert.ok(nearestSupport(zones, 99.5), 'a small undercut still counts');
  assert.equal(nearestSupport(zones, 97), null);
});

test('a Fibonacci level far from price is not reported as nearby', async () => {
  const { nearestFib } = await import('../shared/ta.js');
  const fib = { levels: [{ r: 0.5, price: 100 }, { r: 0.886, price: 64.5 }] };
  assert.equal(nearestFib(fib, 33.4), null);
  assert.equal(nearestFib(fib, 98).r, 0.5);
});

test('market clock follows New York hours', async () => {
  const { clockOpen } = await import('../server/data.js');
  assert.equal(clockOpen(new Date('2026-12-30T01:20:00Z')), false, '8:20 PM Tuesday');
  assert.equal(clockOpen(new Date('2026-12-30T15:00:00Z')), true, '10 AM Wednesday');
  assert.equal(clockOpen(new Date('2026-07-01T13:35:00Z')), true, 'daylight time');
  assert.equal(clockOpen(new Date('2027-01-02T16:00:00Z')), false, 'Saturday');
});

test('thin-margin industries are not graded against software margins', () => {
  const f = { sector: 'Consumer Defensive', revenue: 100, revenueGrowth: 0.12, earningsGrowth: 0.2, revenueCagr: 0.09, operatingMargin: 0.065, profitMargin: 0.035, roe: 0.3, freeCashflow: 5, ebitda: 8, totalDebt: 2, cash: 5, currentRatio: 1.2, forwardPE: 30, peg: 2, marketCap: 200 };
  const grocer = gradeLong({ ...f, industry: 'Discount Stores' }, null), software = gradeLong({ ...f, industry: 'Software - Application' }, null);
  assert.ok(grocer.score >= software.score + 20);
});

test('short grade rewards a failing rally and refuses oversold stocks', async () => {
  const { gradeShort } = await import('../shared/grade.js');
  const { tradePlan, positionSize, bearishDivergence } = await import('../shared/setups.js');
  // Two years down, then a bounce back towards the falling average.
  const bars = []; let p = 200;
  const push = (k) => { const o = p; p *= k; bars.push({ t: 1.6e9 + bars.length * 86400, o, h: Math.max(o, p) * 1.004, l: Math.min(o, p) * 0.996, c: p, v: 1e6 }); };
  for (let i = 0; i < 480; i++) push(i % 9 < 4 ? 1.006 : 0.992);
  const washed = gradeShort(technicals([...bars, ...Array.from({ length: 12 }, (_, i) => ({ ...bars.at(-1), t: bars.at(-1).t + (i + 1) * 86400, o: p * 0.97 ** i, h: p * 0.97 ** i, l: p * 0.97 ** (i + 1), c: p * 0.97 ** (i + 1) }))]));
  for (let i = 0; i < 9; i++) push(1.011);
  const t = technicals(bars), s = gradeShort(t);
  assert.ok(s.score > washed.score, 'a bounce is a better short than a washed-out low');
  assert.ok(washed.grade.startsWith('D') && washed.caps.length);
  const up = gradeShort(technicals(Array.from({ length: 500 }, (_, i) => { const c = 50 * 1.002 ** i * (1 + Math.sin(i / 6) * 0.02); return { t: 1.6e9 + i * 86400, o: c, h: c * 1.01, l: c * 0.99, c, v: 1e6 }; })));
  assert.ok(up.score <= 50);
  for (const side of ['long', 'short']) {
    const plan = tradePlan(t, side), k = side === 'long' ? 1 : -1;
    assert.ok((plan.entry - plan.stop) * k > 0 && plan.riskPct <= 15.1);
    for (const x of plan.targets) assert.ok((x.price - plan.entry) * k > 0 && x.rr > 0);
  }
  assert.deepEqual(positionSize({ account: 25000, risk: 1, entry: 100, stop: 95 }), { shares: 50, cost: 5000, loss: 250, capped: false });
  assert.equal(positionSize({ account: 25000, risk: 1, entry: 100, stop: 99 }).capped, true);
  assert.equal(positionSize({ account: 25000, risk: 1, entry: 100, stop: 100 }), null);
  // An inverted bullish divergence must read as a bearish one.
  const mk = (cs) => cs.map((c, i) => ({ t: i * 86400, o: c, h: c * 1.002, l: c * 0.998, c, v: 1 }));
  const path = []; let q = 100; const go = (n, r) => { for (let i = 0; i < n; i++) path.push((q *= r)); };
  go(20, 1.001); go(12, 1.03); go(8, 0.985); go(14, 1.0125); go(3, 0.985);
  const c = mk(path), d = bearishDivergence(c, rsi(path), 15);
  assert.ok(d && d.p2 > d.p1 && d.r2 < d.r1);
});

test('calendar parsing fixes the source\'s date and number quirks', async () => {
  const { parseEarnings, parseEvents, dayShift } = await import('../server/calendar.js');
  const e = parseEarnings([{ symbol: 'BRK/B', name: 'Berkshire', marketCap: '$900,000,000,000', time: 'time-pre-market', epsForecast: '$5.17', lastYearEPS: '($0.22)' }, { symbol: 'TINY', marketCap: '$6,137,122' }, { symbol: 'NOCAP', marketCap: 'N/A' }]);
  assert.deepEqual(e, [{ s: 'BRK-B', n: 'Berkshire', cap: 9e11, when: 'Before open', eps: 5.17, last: -0.22 }]);
  const ev = parseEvents([{ country: 'United States', gmt: '08:30', eventName: 'Nonfarm Payrolls', actual: '&nbsp;', consensus: '75K', previous: '-6K' }, { country: 'United States', gmt: '08:30', eventName: 'Private Nonfarm Payrolls' }, { country: 'Japan', gmt: '18:30', eventName: 'CPI' }, { country: 'United States', gmt: '08:30', eventName: 'Nonfarm Payrolls', previous: '-6K' }]);
  assert.equal(ev.length, 1); assert.ok(ev[0].major); assert.equal(ev[0].actual, null);
  const claims = [{ n: 'Initial Jobless Claims' }];
  assert.equal(dayShift({ '2027-01-07': [], '2027-01-08': claims }), 1); // filed under Friday: one day late
  assert.equal(dayShift({ '2027-01-07': claims, '2027-01-08': [] }), 0); // filed under Thursday: already right
});

test('daily brief only states what the data supports', async () => {
  const { composeBrief, briefDue, briefText } = await import('../server/brief.js');
  const cal = { today: '2027-01-05', days: [{ d: '2027-01-04', earnings: [{ s: 'AAA' }], events: [] }, { d: '2027-01-05', earnings: [], events: [{ time: '08:30', n: 'CPI', major: true }, { time: '08:30', n: 'CPI', major: true }] }, { d: '2027-01-07', earnings: [{ s: 'AAA', when: 'After close' }, { s: 'ZZZ' }], events: [] }] };
  const b = composeBrief({ market: { score: 61, label: 'Constructive' }, quotes: [{ s: 'AAA', price: 110, chg: 10, pct: 10 }], holdings: [{ symbol: 'AAA', shares: 10 }], watch: [], rowOf: () => null, cal }), by = Object.fromEntries(b.map((x) => [x.h, x.l]));
  assert.deepEqual(by['Your earnings this week'], ['AAA Thursday, after close']);
  assert.equal(by["Today's releases"].length, 1);
  assert.match(by['Your portfolio'][0], /\$1,100, up \$100 \(\+10\.00%\)/);
  assert.ok(briefText(b).includes('AAA +10.0%'));
  assert.deepEqual(composeBrief({ market: null, quotes: [], rowOf: () => null, cal: null }), []);
  assert.equal(briefDue(new Date('2027-01-05T13:31:00Z')), true); // 8:31 in New York
  assert.equal(briefDue(new Date('2027-01-05T13:00:00Z')), false);
  assert.equal(briefDue(new Date('2027-01-09T15:00:00Z')), false); // Saturday
});

test('treemap fills the box in proportion, without overlaps', async () => {
  const { squarify } = await import('../shared/treemap.js');
  const v = [40, 25, 15, 10, 5, 3, 2], b = squarify(v.map((x) => ({ v: x })), 5, 5, 300, 200);
  assert.equal(b.length, 7);
  b.forEach((x, i) => assert.ok(Math.abs(x.w * x.h - (v[i] / 100) * 60000) < 0.01 && x.x >= 4.99 && x.y >= 4.99 && x.x + x.w <= 305.01 && x.y + x.h <= 205.01));
  for (const a of b) for (const c of b) if (a !== c) assert.ok(a.x + a.w <= c.x + 0.01 || c.x + c.w <= a.x + 0.01 || a.y + a.h <= c.y + 0.01 || c.y + c.h <= a.y + 0.01);
  assert.deepEqual(squarify([], 0, 0, 10, 10), []);
});
