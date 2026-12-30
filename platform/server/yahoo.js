// Market data provider: Yahoo Finance's unofficial endpoints plus Nasdaq's public listing file.
import YahooFinance from 'yahoo-finance2';

const yf = new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'], validation: { logErrors: false, logOptionsErrors: false } });
const loose = { validateResult: false };
const sec = (d) => { if (d == null) return null; const n = d instanceof Date ? d.getTime() / 1000 : typeof d === 'number' ? (d > 1e11 ? d / 1000 : d) : Date.parse(d) / 1000; return Number.isFinite(n) ? Math.round(n) : null; };
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : x && typeof x.raw === 'number' ? x.raw : null);

// Quotes and company profiles need a token that Yahoo sometimes refuses to hand out (HTTP 429), more often to cloud servers.
// When that happens we leave the token endpoint alone for ten minutes and use the public chart and statement data instead.
let resumeAt = 0;
export const limited = () => Date.now() < resumeAt;
async function tokened(fn) {
  if (limited()) throw new Error('Yahoo is limiting requests');
  try { return await fn(); } catch (e) { if (/crumb|429|too many requests/i.test(String(e?.message))) resumeAt = Date.now() + 600e3; throw e; }
}
async function sparkQuotes(symbols) {
  const parts = [], out = []; for (let i = 0; i < symbols.length; i += 20) parts.push(symbols.slice(i, i + 20));
  let err; const now = Date.now() / 1000;
  const work = async () => {
    for (let p; (p = parts.shift());) {
      try {
        const r = await fetch(`https://query2.finance.yahoo.com/v7/finance/spark?range=1d&interval=1d&symbols=${encodeURIComponent(p.join())}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15e3) });
        if (!r.ok) throw new Error(`Yahoo chart quotes: HTTP ${r.status}`);
        for (const x of (await r.json()).spark?.result || []) {
          const m = x.response?.[0]?.meta, price = num(m?.regularMarketPrice), prev = num(m?.previousClose ?? m?.chartPreviousClose); if (price == null) continue;
          const reg = m.currentTradingPeriod?.regular, state = !reg ? null : now < reg.start ? 'PRE' : now >= reg.end || m.regularMarketTime < reg.start ? 'CLOSED' : 'REGULAR';
          out.push({ s: x.symbol, name: m.longName || m.shortName || x.symbol, type: m.instrumentType, ex: m.fullExchangeName, cur: m.currency, price, chg: prev ? price - prev : null, pct: num(m.regularMarketChangePercent) ?? (prev ? (price / prev - 1) * 100 : null), prev,
            open: null, high: num(m.regularMarketDayHigh), low: num(m.regularMarketDayLow), vol: num(m.regularMarketVolume), avgVol: null, cap: null, pe: null, hi52: num(m.fiftyTwoWeekHigh), lo52: num(m.fiftyTwoWeekLow), state, delay: 15, t: sec(m.regularMarketTime), ext: null });
        }
      } catch (e) { err = e; }
    }
  };
  await Promise.all([1, 2, 3].map(work));
  if (!out.length && err) throw err;
  return out;
}
export async function quotes(symbols) {
  try { return await tokened(() => fullQuotes(symbols)); } catch (e) { if (limited()) return sparkQuotes(symbols); throw e; }
}
async function fullQuotes(symbols) {
  const out = [];
  for (let i = 0; i < symbols.length; i += 150) {
    const res = await yf.quote(symbols.slice(i, i + 150), { return: 'array' }, loose);
    for (const r of res) if (num(r.regularMarketPrice) != null) out.push(toQuote(r));
  }
  return out;
}
function toQuote(r) {
  const ext = r.marketState?.startsWith('PRE') ? ['preMarketPrice', 'preMarketChangePercent', 'Pre-market'] : ['postMarketPrice', 'postMarketChangePercent', 'After hours'];
  return {
    s: r.symbol, name: r.longName || r.shortName || r.symbol, type: r.quoteType, ex: r.fullExchangeName, cur: r.currency,
    price: num(r.regularMarketPrice), chg: num(r.regularMarketChange), pct: num(r.regularMarketChangePercent), prev: num(r.regularMarketPreviousClose),
    open: num(r.regularMarketOpen), high: num(r.regularMarketDayHigh), low: num(r.regularMarketDayLow), vol: num(r.regularMarketVolume), avgVol: num(r.averageDailyVolume3Month),
    cap: num(r.marketCap), pe: num(r.trailingPE), hi52: num(r.fiftyTwoWeekHigh), lo52: num(r.fiftyTwoWeekLow), state: r.marketState, delay: num(r.exchangeDataDelayedBy) || 0,
    t: sec(r.regularMarketTime), ext: r.marketState !== 'REGULAR' && num(r[ext[0]]) != null ? { label: ext[2], price: num(r[ext[0]]), pct: num(r[ext[1]]) } : null,
  };
}

const toBars = (res, daily) => {
  const off = res.meta?.gmtoffset ?? -18000, seen = new Map();
  for (const b of res.quotes) {
    if (b.close == null || b.open == null || b.high == null || b.low == null) continue;
    let t = sec(b.date);
    if (daily) t = Math.floor((t + off) / 86400) * 86400; // session date at 00:00 UTC
    seen.set(t, { t, o: b.open, h: Math.max(b.high, b.open, b.close), l: Math.min(b.low, b.open, b.close), c: b.close, v: b.volume || 0 });
  }
  return [...seen.values()].sort((a, b) => a.t - b.t);
};
export const history = async (symbol) => toBars(await yf.chart(symbol, { period1: '1970-01-02', interval: '1d', events: 'split' }, loose), true);
const SPAN = { '1m': 5, '5m': 30, '15m': 55, '1h': 365 };
export const intraday = async (symbol, interval) => toBars(await yf.chart(symbol, { period1: new Date(Date.now() - SPAN[interval] * 864e5), interval, includePrePost: false }, loose), false);

export async function search(query) {
  const r = await yf.search(query, { quotesCount: 10, newsCount: 0 }, loose);
  return (r.quotes || []).filter((x) => x.symbol && x.isYahooFinance !== false).map((x) => ({ s: x.symbol, n: x.longname || x.shortname || x.symbol, type: x.quoteType, ex: x.exchDisp }));
}
export async function news(symbol) {
  const r = await yf.search(symbol, { quotesCount: 0, newsCount: 20 }, loose);
  return (r.news || []).map((n) => ({ title: n.title, url: n.link, source: n.publisher, t: sec(n.providerPublishTime), tickers: n.relatedTickers || [], img: n.thumbnail?.resolutions?.at(-1)?.url }));
}

/** Open-market trades in the last 90 days. Grants, gifts and option exercises are left out. */
function insiders(list) {
  if (!Array.isArray(list)) return null;
  const from = Date.now() / 1000 - 90 * 86400, out = { buyValue: 0, sellValue: 0, buyers: 0, recent: [] }, who = new Set();
  for (const x of list) {
    const text = String(x.transactionText || ''), kind = /^purchase/i.test(text) ? 'buy' : /^sale/i.test(text) ? 'sell' : null, t = sec(x.startDate), value = num(x.value) || 0;
    if (!kind || !(value > 0)) continue;
    if (out.recent.length < 8) out.recent.push({ kind, t, value, shares: num(x.shares), name: x.filerName || '', role: x.filerRelation || '' });
    if (t < from) continue;
    if (kind === 'buy') { out.buyValue += value; who.add(x.filerName); } else out.sellValue += value;
  }
  out.buyers = who.size;
  return out;
}
const yearly = (ts) => (ts || []).map((r) => ({
    y: new Date(sec(r.date) * 1000).getUTCFullYear(), revenue: num(r.totalRevenue ?? r.operatingRevenue), netIncome: num(r.netIncome ?? r.netIncomeCommonStockholders), fcf: num(r.freeCashFlow),
    eps: num(r.dilutedEPS), debt: num(r.totalDebt), equity: num(r.stockholdersEquity), opIncome: num(r.operatingIncome), shares: num(r.ordinarySharesNumber ?? r.shareIssued),
  })).filter((r) => r.revenue != null || r.netIncome != null).sort((x, y) => x.y - y.y);
/** The last eight reported quarters. */
export async function quarterly(symbol) {
  const r = await yf.fundamentalsTimeSeries(symbol, { period1: new Date(Date.now() - 2.4 * 365 * 864e5), type: 'quarterly', module: 'all' }, loose);
  return r.map((x) => ({ t: sec(x.date), revenue: num(x.totalRevenue ?? x.operatingRevenue), netIncome: num(x.netIncome ?? x.netIncomeCommonStockholders), fcf: num(x.freeCashFlow) })).filter((x) => x.revenue != null || x.netIncome != null).sort((a, b) => a.t - b.t).slice(-8);
}
export async function fundamentals(symbol) {
  const [s, ts] = await Promise.all([
    tokened(() => yf.quoteSummary(symbol, { modules: ['price', 'summaryDetail', 'defaultKeyStatistics', 'financialData', 'assetProfile', 'calendarEvents', 'recommendationTrend', 'insiderTransactions'] }, loose)),
    yf.fundamentalsTimeSeries(symbol, { period1: new Date(Date.now() - 6 * 365 * 864e5), type: 'annual', module: 'all' }, loose).catch(() => []),
  ]);
  const p = s.price || {}, d = s.summaryDetail || {}, k = s.defaultKeyStatistics || {}, f = s.financialData || {}, a = s.assetProfile || {};
  const annual = yearly(ts);
  const base = annual.at(-4)?.revenue, latest = annual.at(-1);
  const trend = s.recommendationTrend?.trend?.[0];
  return {
    symbol, name: p.longName || p.shortName || symbol, type: p.quoteType, sector: a.sector || '', industry: a.industry || '', summary: a.longBusinessSummary || '', website: a.website || '', employees: num(a.fullTimeEmployees), country: a.country || '',
    marketCap: num(p.marketCap ?? d.marketCap), currency: p.currency, fxMismatch: Boolean(f.financialCurrency && p.currency && f.financialCurrency !== p.currency), financialCurrency: f.financialCurrency,
    trailingPE: num(d.trailingPE), forwardPE: num(d.forwardPE ?? k.forwardPE), peg: num(k.pegRatio), ps: num(d.priceToSalesTrailing12Months), pb: num(k.priceToBook), evEbitda: num(k.enterpriseToEbitda),
    revenue: num(f.totalRevenue), revenueGrowth: num(f.revenueGrowth), earningsGrowth: num(f.earningsGrowth), revenueCagr: base > 0 && latest?.revenue > 0 ? (latest.revenue / base) ** (1 / 3) - 1 : null,
    grossMargin: num(f.grossMargins), operatingMargin: num(f.operatingMargins), profitMargin: num(f.profitMargins), roe: num(f.returnOnEquity), roa: num(f.returnOnAssets),
    ebitda: num(f.ebitda), totalDebt: num(f.totalDebt), cash: num(f.totalCash), currentRatio: num(f.currentRatio), debtToEquity: num(f.debtToEquity), operatingCashflow: num(f.operatingCashflow), freeCashflow: num(f.freeCashflow) ?? latest?.fcf ?? null,
    netIncome: num(k.netIncomeToCommon), eps: num(k.trailingEps), beta: num(d.beta ?? k.beta), dividendYield: num(d.dividendYield), payout: num(d.payoutRatio), shortFloat: num(k.shortPercentOfFloat),
    target: num(f.targetMeanPrice), targetHigh: num(f.targetHighPrice), targetLow: num(f.targetLowPrice), analysts: num(f.numberOfAnalystOpinions), rating: f.recommendationKey || null,
    ratings: trend && { strongBuy: trend.strongBuy, buy: trend.buy, hold: trend.hold, sell: trend.sell, strongSell: trend.strongSell },
    earningsDate: sec(s.calendarEvents?.earnings?.earningsDate?.[0]), exDividend: sec(s.calendarEvents?.exDividendDate), annual, insider: insiders(s.insiderTransactions?.transactions),
  };
}

/** Enough to grade a company from its reported statements alone. `hint` is what the listing file knows: name, sector, market cap. */
export async function basicFundamentals(symbol, hint = {}) {
  const get = (type, years) => yf.fundamentalsTimeSeries(symbol, { period1: new Date(Date.now() - years * 365 * 864e5), type, module: 'all' }, loose).catch(() => []);
  const [ts, qs, tr] = await Promise.all([get('annual', 6), get('quarterly', 2.4), get('trailing', 1)]), annual = yearly(ts), q = [...qs].sort((a, b) => sec(a.date) - sec(b.date)), b = q.at(-1) || ts.at(-1) || {}, t = tr.at(-1) || {}, y = [...ts].sort((a, c) => sec(a.date) - sec(c.date)).at(-1) || {};
  if (!annual.length && !q.length) throw new Error('No reported statements');
  const flow = (...k) => { for (const o of [t, y]) for (const x of k) if (num(o[x]) != null) return num(o[x]); return null; }, rev = flow('totalRevenue', 'operatingRevenue'), ni = flow('netIncome'), eq = num(b.stockholdersEquity), cap = hint.cap || null, div = (a, c) => (a != null && c > 0 ? a / c : null);
  const grow = (...k) => { const v = (o) => k.map((x) => num(o?.[x])).find((x) => x != null) ?? null, a = v(q.at(-1)), c = v(q.at(-5)); return a != null && c > 0 ? a / c - 1 : null; }, base = annual.at(-4)?.revenue, latest = annual.at(-1), usd = Boolean(hint.sp || hint.ndx), debt = num(b.totalDebt), cash = num(b.cashCashEquivalentsAndShortTermInvestments ?? b.cashAndCashEquivalents), ebitda = flow('normalizedEBITDA', 'EBITDA');
  return {
    basic: true, symbol, name: hint.n || symbol, type: 'EQUITY', sector: hint.sec || '', industry: hint.ind || '', summary: '', website: '', employees: null, marketCap: cap, currency: 'USD', fxMismatch: !usd, financialCurrency: usd ? 'USD' : undefined,
    trailingPE: usd ? div(cap, ni) : null, forwardPE: null, peg: null, ps: usd ? div(cap, rev) : null, pb: usd ? div(cap, eq) : null, evEbitda: usd && cap ? div(cap + (debt || 0) - (cash || 0), ebitda) : null,
    revenue: rev, revenueGrowth: grow('totalRevenue', 'operatingRevenue'), earningsGrowth: grow('netIncome'), revenueCagr: base > 0 && latest?.revenue > 0 ? (latest.revenue / base) ** (1 / 3) - 1 : null,
    grossMargin: div(flow('grossProfit'), rev), operatingMargin: div(flow('operatingIncome'), rev), profitMargin: div(ni, rev), roe: div(ni, eq), roa: div(ni, num(b.totalAssets)), ebitda, totalDebt: debt, cash,
    currentRatio: div(num(b.currentAssets), num(b.currentLiabilities)), debtToEquity: debt != null && eq > 0 ? (debt / eq) * 100 : null, operatingCashflow: flow('operatingCashFlow'), freeCashflow: flow('freeCashFlow'), netIncome: ni, eps: null, beta: null, dividendYield: null, annual, insider: null,
  };
}

/** Every NYSE, Nasdaq and AMEX common listing with its market cap, in one request. */
export async function listings() {
  const r = await fetch('https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true', { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Nasdaq listings: HTTP ${r.status}`);
  const rows = (await r.json())?.data?.rows;
  if (!rows?.length) throw new Error('Nasdaq listings: empty response');
  return rows.filter((x) => /^[A-Z]{1,5}([/.][A-Z])?$/.test(x.symbol.trim()) && !/preferred|warrant|\bunits?\b|\brights?\b|notes due|debenture|%/i.test(x.name))
    .map((x) => ({ s: x.symbol.trim().replace(/[/.]/, '-'), n: x.name.replace(/\s+(Class [A-Z] )?(Common Stock|Common Shares|Ordinary Shares?|American Depositary Shares?).*$/i, '').trim(), cap: Number(x.marketCap) || 0, sec: x.sector || '', ind: x.industry || '' }));
}
