// The Vault bot: evaluates every signed-in user's alert rules once a minute and announces new scanner setups.
import { q, cacheGet, cacheSet } from './db.js';
import { getQuotes, quoteMap } from './data.js';
import { rows } from './scanner.js';
import { sendBriefs } from './brief.js';
import { gradeRank } from '../shared/grade.js';

const WEBHOOK = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
export const validWebhook = (u) => WEBHOOK.test(u || '');

export const RULES = {
  price_above: (r, p, a) => p != null && p >= a.value, price_below: (r, p, a) => p != null && p <= a.value,
  rsi_d_below: (r, p, a) => r?.rD != null && r.rD <= a.value, rsi_w_below: (r, p, a) => r?.rW != null && r.rW <= a.value, rsi_m_below: (r, p, a) => r?.rM != null && r.rM <= a.value,
  drawdown: (r, p, a) => r?.ath && p != null && (1 - p / r.ath) * 100 >= a.value, divergence: (r) => Boolean(r && (r.divD || r.divW)),
  swing_grade: (r, p, a) => Boolean(r?.ok) && gradeRank(r.sw) <= gradeRank(a.value),
};
const TEXT = {
  price_above: (a, p) => `is trading at $${p.toFixed(2)}, above $${a.value}`, price_below: (a, p) => `is trading at $${p.toFixed(2)}, below $${a.value}`,
  rsi_d_below: (a, p, r) => `daily RSI is ${r.rD}, under ${a.value}`, rsi_w_below: (a, p, r) => `weekly RSI is ${r.rW}, under ${a.value}`, rsi_m_below: (a, p, r) => `monthly RSI is ${r.rM}, under ${a.value}`,
  drawdown: (a, p, r) => `is ${Math.round((1 - p / r.ath) * 100)}% below its all-time high`, divergence: (a, p, r) => `has a bullish divergence on the ${r.divW ? 'weekly' : 'daily'} chart`, swing_grade: (a, p, r) => `swing grade is now ${r.sw}`,
};
export async function notify(userId, { title, body = '', symbol = null }, settings) {
  q('INSERT INTO notifications (user_id, t, title, body, symbol) VALUES (?, ?, ?, ?, ?)').run(userId, Date.now(), title, body, symbol);
  if (validWebhook(settings?.discordWebhook)) {
    await fetch(settings.discordWebhook, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'VaultScope', content: `**${title}**\n${body}`.slice(0, 1900), allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(8000) }).catch(() => {});
  }
}
const doc = (id, key) => { const r = q('SELECT json FROM docs WHERE user_id = ? AND key = ?').get(id, key); try { return r && JSON.parse(r.json); } catch { return null; } };

export async function evaluate() {
  const users = q("SELECT DISTINCT user_id AS id FROM docs WHERE key = 'alerts'").all().map((u) => ({ ...u, alerts: doc(u.id, 'alerts'), settings: doc(u.id, 'settings') }));
  const need = new Set(users.flatMap((u) => (Array.isArray(u.alerts?.rules) ? u.alerts.rules : []).filter((r) => r?.on).map((r) => r.symbol)));
  if (need.size) await getQuotes([...need].slice(0, 1500), 45e3).catch(() => {});

  const eligible = [...rows.values()].filter((r) => r.ok && r.dd <= -40), prev = cacheGet('bot:grades')?.value;
  const fresh = prev ? eligible.filter((r) => gradeRank(r.sw) <= gradeRank('B-') && gradeRank(r.sw) < gradeRank(prev[r.s])) : [];
  cacheSet('bot:grades', Object.fromEntries(eligible.map((r) => [r.s, r.sw])));

  for (const u of users) {
    for (const a of (Array.isArray(u.alerts?.rules) ? u.alerts.rules : []).slice(0, 200)) {
      if (!a?.on || !Object.hasOwn(RULES, a.type)) continue;
      const price = quoteMap.get(a.symbol)?.price, r = rows.get(a.symbol);
      if (price == null && !r) continue;
      const hit = RULES[a.type](r, price ?? r.price, a);
      const was = q('SELECT active FROM alert_state WHERE user_id = ? AND alert_id = ?').get(u.id, String(a.id))?.active;
      if (hit !== Boolean(was)) q('INSERT OR REPLACE INTO alert_state VALUES (?, ?, ?)').run(u.id, String(a.id), hit ? 1 : 0);
      // Fire on the transition only; the rule re-arms once the condition clears.
      if (hit && !was) await notify(u.id, { title: `${a.symbol} ${TEXT[a.type](a, price ?? r.price, r)}`, body: a.note || '', symbol: a.symbol }, u.settings);
    }
    if (u.alerts?.bot?.on) for (const r of fresh.filter((x) => gradeRank(x.sw) <= gradeRank(u.alerts.bot.min || 'B')).slice(0, 5)) {
      await notify(u.id, { title: `New ${r.sw} swing setup: ${r.s}`, body: `${r.n} is ${r.dd}% from its all-time high. RSI daily ${r.rD}, weekly ${r.rW}, monthly ${r.rM}.${r.divW || r.divD ? ' Bullish divergence active.' : ''}`, symbol: r.s }, u.settings);
    }
  }
}
export function startAlerts() {
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { await evaluate(); } catch (e) { console.error('Alerts:', e.message); } try { await sendBriefs(notify); } catch (e) { console.error('Brief:', e.message); } busy = false; }, 60e3).unref();
}
