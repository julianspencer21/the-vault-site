import { config } from './config.js';
import { getNews } from './data.js';

const FEEDS = [
  ['MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories', 'Top'], ['MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_bulletins', 'Top'],
  ['Seeking Alpha', 'https://seekingalpha.com/market_currents.xml', 'Markets'], ['Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml', 'Economy'],
];
const INDEX_NEWS = ['SPY', 'QQQ', 'DIA'];
/** MarketWatch mixes personal-advice letters ("My brother...", "I'm 62...") into its top stories. */
const ADVICE = /^["'‘“]?(my|i|we|our|i['’]\w+|we['’]\w+)\s/i;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, parseInt(e.slice(e[1] === 'x' ? 2 : 1), e[1] === 'x' ? 16 : 10) || 32)) : ENT[e] ?? m)).trim();
export function parseRss(xml, source, topic) {
  return [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)].map(([b]) => {
    const tag = (n) => decode(b.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`))?.[1] || '');
    const url = tag('link') || b.match(/<link[^>]+href="([^"]+)"/)?.[1] || '';
    const t = Date.parse(tag('pubDate') || tag('updated') || tag('published')) / 1000;
    return { title: tag('title').replace(/<[^>]+>/g, ''), url: decode(url), source, topic, t: Number.isFinite(t) ? Math.round(t) : null, tickers: [] };
  }).filter((x) => x.title && /^https?:\/\//.test(x.url) && x.t);
}
let cache = { at: 0, items: [], failed: [] }, pending = null;
export function marketNews() {
  if (Date.now() - cache.at < 60e3) return Promise.resolve(cache);
  return (pending ??= load().finally(() => { pending = null; }));
}
async function load() {
  if (config.demo) { const n = await getNews('SPY'); cache = { at: Date.now(), items: n.map((x, i) => ({ ...x, topic: ['Top', 'Markets', 'Economy'][i % 3] })), failed: [] }; return cache; }
  const failed = [];
  const res = await Promise.all(FEEDS.map(async ([source, url, topic]) => {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; feed reader)' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(r.status);
      return parseRss(await r.text(), source, topic).filter((x) => !ADVICE.test(x.title));
    } catch { failed.push(source); return []; }
  }).concat(INDEX_NEWS.map((s) => getNews(s).then((n) => n.map((x) => ({ ...x, topic: 'Markets' })), () => { failed.push('Yahoo Finance'); return []; }))));
  const seen = new Set(), items = res.flat().filter((x) => { const k = x.title.toLowerCase().slice(0, 80); return !seen.has(k) && seen.add(k); }).sort((a, b) => b.t - a.t).slice(0, 150);
  cache = { at: Date.now(), items: items.length ? items : cache.items, failed: [...new Set(failed)] };
  return cache;
}

let xCache = { at: 0, posts: [] };
/** Recent posts through the paid X API. Without a token the page falls back to X's own embedded timelines. */
export async function xPosts() {
  if (!config.xBearer) return null;
  if (Date.now() - xCache.at < 5 * 60e3) return xCache.posts;
  const u = new URL('https://api.x.com/2/tweets/search/recent');
  u.search = new URLSearchParams({ query: `(${config.xHandles.map((h) => `from:${h}`).join(' OR ')}) -is:reply -is:retweet`, max_results: '50', 'tweet.fields': 'created_at,author_id', expansions: 'author_id', 'user.fields': 'username,name' });
  const r = await fetch(u, { headers: { authorization: `Bearer ${config.xBearer}` }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`X API returned ${r.status}`);
  const j = await r.json(), users = new Map((j.includes?.users || []).map((x) => [x.id, x]));
  xCache = { at: Date.now(), posts: (j.data || []).map((p) => ({ id: p.id, text: p.text, t: Date.parse(p.created_at) / 1000, handle: users.get(p.author_id)?.username, name: users.get(p.author_id)?.name })) };
  return xCache.posts;
}
