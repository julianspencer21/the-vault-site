// The daily brief: one short pre-market note per user, built from their own stocks. Plain rules by default, written by Vault AI when that is on.
import { cacheGet, cacheSet, q } from './db.js';
import { getQuotes, quoteMap } from './data.js';
import { changes, rows } from './scanner.js';
import { marketHealth } from './market.js';
import { calendar } from './calendar.js';
import { config } from './config.js';
import { aiReady, writeBrief } from './ai.js';

const pct = (n, d = 1) => `${n > 0 ? '+' : ''}${n.toFixed(d)}%`;
const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Due from 8:30 until the close on weekdays, so a computer switched on late still gets it. */
export function briefDue(d = new Date()) { const p = Object.fromEntries(clock.formatToParts(d).map((x) => [x.type, x.value])), m = p.hour * 60 + Number(p.minute); return !['Sat', 'Sun'].includes(p.weekday) && m >= 510 && m < 960; }

/** Pure: turns the day's data into titled lines. */
export function composeBrief({ market, quotes, holdings = [], watch = [], rowOf, cal, fresh = [] }) {
  const out = [], mine = [...new Set([...holdings.map((h) => h.symbol), ...watch])], Q = new Map(quotes.map((x) => [x.s, x]));
  if (market?.score != null) out.push({ h: 'Market', l: [`Health is ${market.score} of 100, ${market.label.toLowerCase()}.`, ...['SPY', 'QQQ'].filter((s) => Q.get(s)?.pct != null).map((s) => `${s} ${pct(Q.get(s).pct, 2)}`)] });
  const today = cal?.days.find((d) => d.d === cal.today), ahead = cal?.days.filter((d) => d.d >= cal.today) || [], major = [...new Set((today?.events || []).filter((e) => e.major).map((e) => `${e.time || 'Today'} ET: ${e.n}`))];
  if (major.length) out.push({ h: 'Today\'s releases', l: major.slice(0, 5) });
  let value = 0, day = 0; for (const h of holdings) { const x = Q.get(h.symbol); if (x?.price) { value += x.price * h.shares; day += (x.chg || 0) * h.shares; } }
  if (value) out.push({ h: 'Your portfolio', l: [`Worth $${Math.round(value).toLocaleString('en-US')}, ${day < 0 ? 'down' : 'up'} $${Math.abs(Math.round(day)).toLocaleString('en-US')} (${pct((day / (value - day)) * 100, 2)}) in the latest session.`] });
  const movers = mine.map((s) => Q.get(s)).filter((x) => x?.pct != null && Math.abs(x.pct) >= 3).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 5);
  if (movers.length) out.push({ h: 'Your biggest movers', l: movers.map((x) => `${x.s} ${pct(x.pct)}`) });
  const earn = ahead.flatMap((d) => d.earnings.filter((e) => mine.includes(e.s)).map((e) => `${e.s} ${d.d === cal.today ? 'today' : new Date(d.d).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}${e.when ? `, ${e.when.toLowerCase()}` : ''}`));
  if (earn.length) out.push({ h: 'Your earnings this week', l: earn.slice(0, 8) });
  const low = mine.map(rowOf).filter((r) => r && r.sw[0] !== 'D' && (r.flag === 'hard' || r.divW)).slice(0, 5);
  if (low.length) out.push({ h: 'Worth a look in your list', l: low.map((r) => `${r.s}: swing grade ${r.sw}, ${[r.flag === 'hard' && 'weekly or monthly RSI under 30', r.divW && 'weekly bullish divergence'].filter(Boolean).join(', ')}`) });
  if (fresh.length) out.push({ h: 'New setups', l: fresh.slice(0, 4).map((x) => `${x.s} ${x.g}, ${x.side === 'short' ? 'short: ' : ''}${x.setup}`) });
  return out;
}
export const briefText = (sections) => sections.map((s) => `${s.h}\n${s.l.map((x) => `- ${x}`).join('\n')}`).join('\n\n');

export async function buildBrief({ holdings, watch }) {
  const H = (Array.isArray(holdings) ? holdings : []).filter((h) => h?.symbol && h.shares > 0).slice(0, 80), W = (Array.isArray(watch) ? watch : []).slice(0, 100).map(String), syms = [...new Set(['SPY', 'QQQ', ...H.map((h) => h.symbol), ...W])];
  const [market, quotes, cal] = await Promise.all([marketHealth().catch(() => null), getQuotes(syms, 60e3).catch(() => syms.map((s) => quoteMap.get(s)).filter(Boolean)), calendar(0).catch(() => null)]);
  return composeBrief({ market, quotes, holdings: H, watch: W, rowOf: (s) => rows.get(s), cal, fresh: changes('d1').fresh });
}
const doc = (id, key) => { const r = q('SELECT json FROM docs WHERE user_id = ? AND key = ?').get(id, key); try { return r && JSON.parse(r.json); } catch { return null; } };
export async function briefFor(userId, { ai = false } = {}) {
  const w = doc(userId, 'watchlists'), list = w?.lists?.find((l) => l.id === w.active) || w?.lists?.[0];
  const sections = await buildBrief({ holdings: doc(userId, 'portfolio')?.holdings, watch: list?.symbols });
  const written = ai && aiReady() && sections.length ? await writeBrief(userId, sections).catch((e) => { console.error('Brief:', e.message); return null; }) : null;
  return { sections, text: written || briefText(sections), ai: Boolean(written) };
}
export async function sendBriefs(notify, now = new Date()) {
  // A half-finished first scan would make an empty, misleading note.
  if (!briefDue(now) || (!config.demo && rows.size < 100)) return;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
  for (const { id } of q("SELECT DISTINCT user_id AS id FROM docs WHERE key = 'alerts'").all()) {
    const a = doc(id, 'alerts');
    if (!a?.brief?.on || cacheGet(`brief:${id}`)?.value === day) continue;
    cacheSet(`brief:${id}`, day); // claimed first, so an error cannot send it every minute
    const b = await briefFor(id, { ai: a.brief.ai !== false });
    if (b.text) await notify(id, { title: 'Your daily brief', body: b.text }, doc(id, 'settings'));
  }
}
