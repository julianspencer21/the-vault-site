// Journal analytics and prop-firm rule checks.
export const tradePnl = (t) => (t.exit == null || t.exit === '' ? null : (t.side === 'short' ? t.entry - t.exit : t.exit - t.entry) * t.qty * (t.multiplier || 1) - (t.fees || 0));
export const tradeR = (t) => {
  const p = tradePnl(t), risk = t.stop ? Math.abs(t.entry - t.stop) * t.qty * (t.multiplier || 1) : 0;
  return p == null || !risk ? null : p / risk;
};
export const closedTrades = (trades) => trades.filter((t) => tradePnl(t) != null).sort((a, b) => (a.closed || a.opened).localeCompare(b.closed || b.opened));

export function journalStats(trades) {
  const closed = closedTrades(trades);
  let cum = 0, peak = 0, maxDD = 0, streak = 0, best = 0, worst = 0;
  const curve = [], byDay = {};
  for (const t of closed) {
    const p = tradePnl(t), day = (t.closed || t.opened).slice(0, 10);
    cum += p; peak = Math.max(peak, cum); maxDD = Math.min(maxDD, cum - peak);
    streak = p > 0 ? Math.max(1, streak + 1) : Math.min(-1, streak - 1);
    best = Math.max(best, streak); worst = Math.min(worst, streak);
    curve.push({ t: day, v: cum });
    (byDay[day] ??= { pnl: 0, n: 0 }).pnl += p; byDay[day].n++;
  }
  const pn = closed.map(tradePnl), wins = pn.filter((p) => p > 0), losses = pn.filter((p) => p <= 0), rs = closed.map(tradeR).filter((r) => r != null);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  return {
    n: closed.length, open: trades.length - closed.length, net: cum, winRate: closed.length ? (wins.length / closed.length) * 100 : null,
    profitFactor: sum(losses) ? sum(wins) / -sum(losses) : null, avgWin: wins.length ? sum(wins) / wins.length : null, avgLoss: losses.length ? sum(losses) / losses.length : null,
    expectancy: closed.length ? cum / closed.length : null, avgR: rs.length ? sum(rs) / rs.length : null, maxDD, best, worst, streak, curve, byDay,
  };
}

export function breakdown(trades, keyFn) {
  const m = new Map();
  for (const t of closedTrades(trades)) {
    const k = keyFn(t); if (k == null || k === '') continue;
    const g = m.get(k) || { key: k, n: 0, wins: 0, pnl: 0 };
    const p = tradePnl(t); g.n++; g.pnl += p; if (p > 0) g.wins++; m.set(k, g);
  }
  return [...m.values()].map((g) => ({ ...g, winRate: (g.wins / g.n) * 100 })).sort((a, b) => b.pnl - a.pnl);
}

/** Pattern findings. Each needs a minimum sample so it does not coach on noise. */
export function journalInsights(trades) {
  const out = [], s = journalStats(trades), closed = closedTrades(trades);
  if (closed.length < 5) return [{ tone: 'info', title: 'Log more trades to unlock insights', text: `${closed.length} of 5 closed trades recorded. Patterns need a sample before they mean anything.` }];
  const money = (n) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (s.avgWin && s.avgLoss && s.avgWin < -s.avgLoss) out.push({ tone: 'warn', title: 'Losers are bigger than winners', text: `Average win ${money(s.avgWin)} against average loss ${money(s.avgLoss)}. You need a win rate above ${Math.round((-s.avgLoss / (s.avgWin - s.avgLoss)) * 100)}% to break even at this ratio.` });
  if (s.profitFactor > 1.5) out.push({ tone: 'good', title: `Profit factor of ${s.profitFactor.toFixed(2)}`, text: `Every $1 lost has been covered by $${s.profitFactor.toFixed(2)} of gains across ${s.n} trades.` });
  const noStop = closed.filter((t) => !t.stop).length;
  if (noStop / closed.length > 0.3) out.push({ tone: 'warn', title: 'Trades without a stop', text: `${noStop} of ${closed.length} closed trades had no stop recorded, so their risk cannot be measured in R.` });
  const setups = breakdown(trades, (t) => t.setup).filter((g) => g.n >= 3);
  if (setups[0]?.pnl > 0) out.push({ tone: 'good', title: `${setups[0].key} is your best setup`, text: `${money(setups[0].pnl)} over ${setups[0].n} trades at a ${Math.round(setups[0].winRate)}% win rate.` });
  const bad = setups.at(-1);
  if (bad && bad.pnl < 0) out.push({ tone: 'warn', title: `${bad.key} is costing you`, text: `${money(bad.pnl)} over ${bad.n} trades. Consider cutting size or dropping it.` });
  const mood = breakdown(trades, (t) => t.emotion).filter((g) => g.n >= 3).at(-1);
  if (mood && mood.pnl < 0) out.push({ tone: 'warn', title: `Trades tagged "${mood.key}" lose money`, text: `${money(mood.pnl)} across ${mood.n} trades. Treat that feeling as a signal to stand down.` });
  const after = { n: 0, w: 0 };
  closed.forEach((t, i) => { if (i && tradePnl(closed[i - 1]) <= 0) { after.n++; if (tradePnl(t) > 0) after.w++; } });
  if (after.n >= 5 && (after.w / after.n) * 100 < s.winRate - 12) out.push({ tone: 'warn', title: 'Win rate drops after a loss', text: `${Math.round((after.w / after.n) * 100)}% right after a loss against ${Math.round(s.winRate)}% overall. That is often revenge trading.` });
  return out.length ? out : [{ tone: 'info', title: 'No strong patterns yet', text: 'Nothing stands out in this sample. Keep tagging setups and emotions.' }];
}

/** Evaluate prop-firm style limits on end-of-day balances built from closed trades. */
export function propStatus(acct, trades) {
  const mine = closedTrades(trades).filter((t) => t.account === acct.name);
  const days = {};
  for (const t of mine) { const d = (t.closed || t.opened).slice(0, 10); days[d] = (days[d] || 0) + tradePnl(t); }
  let bal = acct.size, peak = acct.size, minRoom = Infinity, breached = null;
  const floorAt = () => (acct.trailing ? Math.min(peak - acct.maxLoss, acct.lockAtStart ? acct.size : Infinity) : acct.size - acct.maxLoss);
  for (const [d, p] of Object.entries(days).sort()) {
    if (acct.dailyLoss && p <= -acct.dailyLoss && !breached) breached = `Daily loss limit hit on ${d}`;
    bal += p;
    if (bal <= floorAt() && !breached) breached = `Maximum loss limit hit on ${d}`;
    peak = Math.max(peak, bal);
    minRoom = Math.min(minRoom, bal - floorAt());
  }
  const profit = bal - acct.size, best = Math.max(0, ...Object.values(days));
  return {
    balance: bal, profit, floor: floorAt(), room: bal - floorAt(), breached, days: Object.keys(days).length, bestDay: best,
    progress: acct.target ? Math.max(0, Math.min(100, (profit / acct.target) * 100)) : null,
    passed: !breached && acct.target > 0 && profit >= acct.target && Object.keys(days).length >= (acct.minDays || 0),
    consistency: profit > 0 ? (best / profit) * 100 : null,
  };
}

/** Small RFC 4180 CSV reader. */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const ALIASES = {
  symbol: ['symbol', 'ticker', 'instrument', 'contract', 'contractname'], side: ['side', 'direction', 'type', 'b/s', 'action', 'position'],
  qty: ['qty', 'quantity', 'shares', 'size', 'contracts', 'volume', 'filledqty'], entry: ['entry', 'entryprice', 'avgentry', 'buyprice', 'openprice', 'price', 'avgprice', 'averageprice', 'fillprice'],
  exit: ['exit', 'exitprice', 'avgexit', 'sellprice', 'closeprice'], opened: ['opened', 'entrydate', 'entrytime', 'enteredat', 'opentime', 'opendate', 'boughttimestamp', 'date', 'time', 'filltime', 'filledat'],
  closed: ['closed', 'exitdate', 'exittime', 'exitedat', 'closetime', 'closedate', 'soldtimestamp'], fees: ['fees', 'commission', 'commissions', 'fee'],
  stop: ['stop', 'stoploss', 'sl'], target: ['target', 'takeprofit', 'tp'], setup: ['setup', 'strategy', 'tag', 'tags'], notes: ['notes', 'comment'], account: ['account', 'accountname'], emotion: ['emotion'], multiplier: ['multiplier', 'pointvalue'], pnl: ['pnl', 'p&l', 'profit', 'netpnl', 'realizedpnl'],
};
const num = (s) => { const raw = String(s ?? '').trim(); const n = parseFloat(raw.replace(/[$,()\s]/g, '')); return Number.isFinite(n) ? (/^\(.*\)$/.test(raw) ? -n : n) : null; };
const iso = (s) => { const d = new Date(s); return s && !isNaN(d) ? new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : ''; };

/**
 * Import trades. Accepts one-row-per-trade files (entry and exit columns), or raw fills
 * (one price column with buy/sell sides), which are paired first-in first-out.
 */
export function importTrades(text, defaults = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { trades: [], error: 'No rows found' };
  const head = rows[0].map((h) => h.toLowerCase().replace(/[\s_.-]/g, ''));
  const col = {};
  for (const [k, names] of Object.entries(ALIASES)) for (const n of names) { const i = head.indexOf(n); if (i >= 0) { col[k] = i; break; } }
  const missing = ['symbol', 'qty', 'entry'].filter((k) => col[k] == null);
  if (missing.length) return { trades: [], error: `Missing column: ${missing.join(', ')}` };
  const get = (r, k) => (col[k] == null ? undefined : r[col[k]]?.trim());
  const recs = rows.slice(1).map((r) => ({
    symbol: (get(r, 'symbol') || '').toUpperCase(), qty: Math.abs(num(get(r, 'qty')) || 0), entry: num(get(r, 'entry')), exit: num(get(r, 'exit')),
    rawSide: (get(r, 'side') || '').toLowerCase(), side: /^(s$|short|sell)/.test((get(r, 'side') || '').toLowerCase()) || num(get(r, 'qty')) < 0 ? 'short' : 'long',
    opened: iso(get(r, 'opened')), closed: iso(get(r, 'closed')), fees: Math.abs(num(get(r, 'fees')) || 0), stop: num(get(r, 'stop')), target: num(get(r, 'target')),
    setup: get(r, 'setup') || '', notes: get(r, 'notes') || '', emotion: get(r, 'emotion') || '', account: get(r, 'account') || defaults.account || '', multiplier: num(get(r, 'multiplier')) || 1, pnl: num(get(r, 'pnl')),
  })).filter((t) => t.symbol && t.qty && t.entry != null);
  const clean = ({ rawSide, pnl, ...t }) => ({ ...defaults, ...t });
  if (col.exit != null) {
    return { trades: recs.map((t) => {
      // Futures files rarely state the point value; recover it from the reported P&L.
      const gross = t.exit == null ? 0 : (t.side === 'short' ? t.entry - t.exit : t.exit - t.entry) * t.qty;
      if (col.multiplier == null && t.pnl && gross && t.pnl / gross > 1.5) {
        // Reported P&L may be gross or net of fees: take whichever lands closer to a whole point value.
        const off = (m) => Math.abs(m - Math.round(m));
        const [g, n] = [t.pnl / gross, (t.pnl + t.fees) / gross];
        t.multiplier = Math.round((off(g) <= off(n) ? g : n) * 100) / 100;
      }
      return clean({ ...t, closed: t.exit == null ? '' : t.closed || t.opened });
    }), skipped: rows.length - 1 - recs.length };
  }
  return { trades: pairFills(recs).map((t) => ({ ...defaults, ...t })), skipped: rows.length - 1 - recs.length };
}

export function pairFills(fills) {
  const books = {}, out = [];
  for (const f of [...fills].sort((a, b) => a.opened.localeCompare(b.opened))) {
    const book = (books[`${f.account || ''}|${f.symbol}`] ??= []);
    let left = f.qty;
    while (left > 1e-9 && book.length && book[0].side !== f.side) {
      const lot = book[0], q = Math.min(left, lot.qty);
      out.push({ ...lot, qty: q, exit: f.entry, closed: f.opened, fees: (lot.fees * q) / lot.full + (f.fees * q) / f.qty });
      lot.qty -= q; left -= q;
      if (lot.qty <= 1e-9) book.shift();
    }
    if (left > 1e-9) { const { rawSide, pnl, ...r } = f; book.push({ ...r, fees: r.fees * (left / f.qty), qty: left, full: left, exit: null, closed: '' }); }
  }
  for (const b of Object.values(books)) out.push(...b);
  return out.map(({ full, ...t }) => ({ ...t, fees: Math.round((t.fees * (t.exit == null ? t.qty / full : 1)) * 1e4) / 1e4 }));
}
