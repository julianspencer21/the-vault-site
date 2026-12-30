// Read-only Alpaca connection. VaultScope never places orders.
import { HttpError } from './auth.js';
import { getSecret, putSecret, q } from './db.js';
import { pairFills } from '../shared/journal.js';

async function call(c, p) {
  const r = await fetch(`https://${c.paper ? 'paper-api' : 'api'}.alpaca.markets/v2/${p}`, { headers: { 'APCA-API-KEY-ID': c.key, 'APCA-API-SECRET-KEY': c.secret }, signal: AbortSignal.timeout(12000) }).catch(() => { throw new HttpError(502, 'Could not reach Alpaca'); });
  if (r.status === 401 || r.status === 403) throw new HttpError(400, 'Alpaca rejected those keys. Check that they match the account type.');
  if (!r.ok) throw new HttpError(502, `Alpaca returned an error (${r.status})`);
  return r.json();
}
export async function connect(userId, body) {
  const c = { key: String(body.key || '').trim(), secret: String(body.secret || '').trim(), paper: body.paper !== false };
  if (!/^\w{10,60}$/.test(c.key) || !/^[\w/+=-]{20,100}$/.test(c.secret)) throw new HttpError(400, 'Enter both the API key ID and secret key');
  await call(c, 'account');
  putSecret(userId, 'alpaca', c);
}
export const disconnect = (userId) => q("DELETE FROM secrets WHERE user_id = ? AND key = 'alpaca'").run(userId);
export async function sync(userId) {
  const c = getSecret(userId, 'alpaca');
  if (!c) return { connected: false };
  const fills = [];
  const [a, pos] = await Promise.all([call(c, 'account'), call(c, 'positions')]);
  for (let page = '', i = 0; i < 20; i++) {
    const r = await call(c, `account/activities/FILL?page_size=100&direction=asc${page && `&page_token=${encodeURIComponent(page)}`}`);
    fills.push(...r);
    if (r.length < 100) break;
    page = r.at(-1).id;
  }
  const mapped = fills.map((f) => ({ symbol: f.symbol, qty: Number(f.qty), entry: Number(f.price), side: f.side === 'buy' ? 'long' : 'short', opened: f.transaction_time.slice(0, 16), closed: '', fees: 0, account: c.paper ? 'Alpaca paper' : 'Alpaca', setup: '', notes: '', emotion: '', multiplier: 1, stop: null, target: null }));
  return {
    connected: true, paper: c.paper, equity: Number(a.equity), cash: Number(a.cash), buyingPower: Number(a.buying_power),
    positions: pos.map((p) => ({ symbol: p.symbol, shares: Number(p.qty), cost: Number(p.avg_entry_price), value: Number(p.market_value), pl: Number(p.unrealized_pl) })),
    trades: pairFills(mapped).map((t) => ({ ...t, ext: `alpaca:${t.symbol}:${t.opened}:${t.closed}:${t.qty}:${t.entry}` })),
  };
}
