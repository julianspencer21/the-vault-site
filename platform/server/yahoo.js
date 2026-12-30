// Market data provider: Yahoo Finance's unofficial endpoints plus Nasdaq's public listing file.
import YahooFinance from 'yahoo-finance2';

const yf = new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'], validation: { logErrors: false, logOptionsErrors: false } });
const loose = { validateResult: false };
const sec = (d) => { if (d == null) return null; const n = d instanceof Date ? d.getTime() / 1000 : typeof d === 'number' ? (d > 1e11 ? d / 1000 : d) : Date.parse(d) / 1000; return Number.isFinite(n) ? Math.round(n) : null; };
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : x && typeof x.raw === 'number' ? x.raw : null);

export async function quotes(symbols) {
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

export async function fundamentals(symbol) {
  const [s, ts] = await Promise.all([
    yf.quoteSummary(symbol, { modules: ['price', 'summaryDetail', 'defaultKeyStatistics', 'financialData', 'assetProfile', 'calendarEvents', 'recommendationTrend'] }, loose),
    yf.fundamentalsTimeSeries(symbol, { period1: new Date(Date.now() - 6 * 365 * 864e5), type: 'annual', module: 'all' }, loose).catch(() => []),
  ]);
  const p = s.price || {}, d = s.summaryDetail || {}, k = s.defaultKeyStatistics || {}, f = s.financialData || {}, a = s.assetProfile || {};
  const annual = (ts || []).map((r) => ({
    y: new Date(sec(r.date) * 1000).getUTCFullYear(), revenue: num(r.totalRevenue ?? r.operatingRevenue), netIncome: num(r.netIncome ?? r.netIncomeCommonStockholders), fcf: num(r.freeCashFlow),
    eps: num(r.dilutedEPS), debt: num(r.totalDebt), equity: num(r.stockholdersEquity), opIncome: num(r.operatingIncome), shares: num(r.dilutedAverageShares),
  })).filter((r) => r.revenue != null || r.netIncome != null).sort((x, y) => x.y - y.y);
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
    earningsDate: sec(s.calendarEvents?.earnings?.earningsDate?.[0]), exDividend: sec(s.calendarEvents?.exDividendDate), annual,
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
