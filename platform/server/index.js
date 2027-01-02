import express from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { db, q, getSecret } from './db.js';
import { HttpError, attachUser, endSession, googleLogin, limit, login, publicUser, register, requireUser, startSession } from './auth.js';
import { SYMBOL, getDaily, getFundamentals, getIntraday, getNews, getQuarterly, getQuotes, health, marketOpen, quoteMap, searchRemote } from './data.js';
import { analyze, changes, listing, liveRow, rows, scan, searchLocal, startScanner } from './scanner.js';
import { marketHealth } from './market.js';
import { marketNews, xPosts } from './news.js';
import { startAlerts, notify, validWebhook } from './alerts.js';
import * as broker from './broker.js';
import * as ai from './ai.js';
import * as setup from './setup.js';
import { calendar } from './calendar.js';
import { briefFor, buildBrief } from './brief.js';
import { resample } from '../shared/ta.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
if (config.local) app.use((req, res, next) => {
  // Without this, a website could point its own address at this computer and read the page.
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return next();
  res.status(403).type('text').send('Open VaultScope at localhost');
});
app.use((_req, res, next) => {
  res.set({
    'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'SAMEORIGIN',
    'cross-origin-opener-policy': 'same-origin-allow-popups', // required by the Google sign-in popup
    'content-security-policy': "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client https://platform.twitter.com https://cdn.syndication.twimg.com; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style https://platform.twitter.com; img-src 'self' data: https:; font-src 'self'; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/ https://platform.twitter.com https://syndication.twitter.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
  });
  next();
});
const nm = (p) => path.join(ROOT, 'node_modules', p);
const long = { maxAge: '7d' };
app.use('/vendor/lightweight-charts.js', express.static(nm('lightweight-charts/dist/lightweight-charts.standalone.production.mjs'), long));
for (const f of ['archivo', 'jetbrains-mono']) app.use(`/vendor/${f}`, express.static(nm(`@fontsource-variable/${f}/files`), long));
app.use('/shared', express.static(path.join(ROOT, 'shared'), { maxAge: 0 }));
// Link previews need a full address for the picture, so the page is filled in with the site's own.
const page = readFileSync(path.join(ROOT, 'public/index.html'), 'utf8').replaceAll('%ORIGIN%', config.publicUrl);
app.get(['/', '/index.html'], (_req, res) => res.type('html').set('cache-control', 'no-cache').send(page));
app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0, index: false }));

const api = express.Router();
app.use('/api', api);
api.use((req, _res, next) => {
  // Cookies are SameSite=Lax; also refuse cross-origin writes outright.
  const o = req.headers.origin;
  if (!['GET', 'HEAD'].includes(req.method) && o && (() => { try { return new URL(o).host !== req.headers.host; } catch { return true; } })()) return next(new HttpError(403, 'Cross-origin request refused'));
  next();
});
api.use(express.json({ limit: '3mb' }), attachUser, limit('api', 600, 60e3));
const sym = (s) => { const x = String(s || '').toUpperCase().trim(); if (!SYMBOL.test(x)) throw new HttpError(400, 'That is not a valid symbol'); return x; };
const symList = (s, max = 200) => [...new Set(String(s || '').toUpperCase().split(','))].filter((x) => SYMBOL.test(x)).slice(0, max);
const upstream = (p, msg) => p.catch((e) => { if (e instanceof HttpError) throw e; throw new HttpError(502, `${msg} (${String(e.message || e).slice(0, 120)})`); });

// ---- session -------------------------------------------------------------
api.get('/config', (req, res) => res.json({ user: publicUser(req.user), demo: config.demo, googleClientId: config.googleClientId, ai: config.aiEnabled, xHandles: config.xHandles, discord: config.discordUrl, local: config.local }));
const authLimit = limit('auth', 12, 10 * 60e3);
api.post('/auth/register', authLimit, async (req, res) => { const u = await register(req.body); startSession(res, u.id); res.json({ user: publicUser(u) }); });
api.post('/auth/login', authLimit, async (req, res) => { const u = await login(req.body); startSession(res, u.id); res.json({ user: publicUser(u) }); });
api.post('/auth/google', authLimit, async (req, res) => { const u = await googleLogin(req.body?.credential); startSession(res, u.id); res.json({ user: publicUser(u) }); });
api.post('/auth/logout', (req, res) => { endSession(req, res); res.json({ ok: true }); });
api.delete('/account', requireUser, (req, res) => { q('DELETE FROM users WHERE id = ?').run(req.user.id); endSession(req, res); res.json({ ok: true }); });

// ---- saved user data -----------------------------------------------------
const DOCS = new Set(['settings', 'watchlists', 'portfolio', 'journal', 'alerts', 'drawings', 'props', 'learn', 'chart']);
api.get('/docs', requireUser, (req, res) => res.json(Object.fromEntries(q('SELECT key, json FROM docs WHERE user_id = ?').all(req.user.id).map((r) => [r.key, JSON.parse(r.json)]))));
api.put('/docs/:key', requireUser, (req, res) => {
  if (!DOCS.has(req.params.key)) throw new HttpError(404, 'Unknown document');
  if (!req.body || typeof req.body !== 'object') throw new HttpError(400, 'Nothing to save');
  q('INSERT OR REPLACE INTO docs VALUES (?, ?, ?, ?)').run(req.user.id, req.params.key, JSON.stringify(req.body), Date.now());
  res.json({ ok: true });
});

// ---- market data ---------------------------------------------------------
api.get('/status', (_req, res) => res.json({ scan, health, open: marketOpen(), demo: config.demo, rows: rows.size, tempStorage: config.storageAtRisk }));
api.get('/quotes', async (req, res) => res.json(await upstream(getQuotes(symList(req.query.s)), 'Live quotes are unavailable')));
api.get('/search', limit('search', 120, 60e3), async (req, res) => {
  const t = String(req.query.q || '').trim().slice(0, 40);
  if (!t) return res.json([]);
  const local = searchLocal(t), remote = local.length >= 6 ? [] : await searchRemote(t).catch(() => []);
  const seen = new Set();
  res.json([...local, ...remote].filter((x) => !seen.has(x.s) && seen.add(x.s)).slice(0, 10));
});
const pack = (bars) => ({ t: bars.map((b) => b.t), o: bars.map((b) => +b.o.toPrecision(7)), h: bars.map((b) => +b.h.toPrecision(7)), l: bars.map((b) => +b.l.toPrecision(7)), c: bars.map((b) => +b.c.toPrecision(7)), v: bars.map((b) => Math.round(b.v)) });
api.get('/history/:s', async (req, res) => {
  const s = sym(req.params.s), tf = String(req.query.tf || '1d');
  if (['1m', '5m', '15m', '1h'].includes(tf)) return res.json(pack(await upstream(getIntraday(s, tf), 'Intraday data is unavailable')));
  if (!['1d', '1wk', '1mo'].includes(tf)) throw new HttpError(400, 'Unknown timeframe');
  await getQuotes([s], 15e3).catch(() => {});
  res.json(pack(resample(await upstream(getDaily(s), 'Price history is unavailable'), tf)));
});
api.get('/stock/:s', async (req, res) => {
  const s = sym(req.params.s);
  const [quote] = await getQuotes([s]).catch(() => []);
  const [bars, f, quarters] = await Promise.all([upstream(getDaily(s), `No price data found for ${s}`), getFundamentals(s, undefined, listing.get(s)).catch(() => null), getQuarterly(s)]);
  const a = analyze(s, bars, f);
  res.json({ symbol: s, quote, fundamentals: f, quarters, info: listing.get(s) || null, ...(a || { t: null }) });
});
api.get('/news', async (_req, res) => res.json(await marketNews()));
api.get('/news/:s', async (req, res) => res.json({ items: await upstream(getNews(sym(req.params.s)), 'News is unavailable') }));
api.get('/x', async (_req, res) => res.json({ posts: await upstream(xPosts(), 'X posts are unavailable'), handles: config.xHandles }));
api.get('/market', async (_req, res) => res.json(await upstream(marketHealth(), 'Market data is unavailable')));
api.get('/scan', (_req, res) => res.json({ scan, rows: [...rows.values()].map(liveRow) }));
api.get('/calendar', async (req, res) => res.json(await upstream(calendar(Math.max(-4, Math.min(8, Math.trunc(Number(req.query.week)) || 0))), 'The calendar is unavailable')));
api.get('/changes', (req, res) => res.json(changes(req.query.back === 'd5' ? 'd5' : 'd1')));
api.get('/rows', (req, res) => res.json(symList(req.query.s, 500).map((s) => rows.get(s)).filter(Boolean).map(liveRow)));

// ---- live stream ---------------------------------------------------------
const clients = new Set();
api.get('/stream', limit('stream', 60, 60e3), (req, res) => {
  res.set({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
  const c = { res, syms: symList(req.query.s, 150), sent: new Map() };
  clients.add(c); res.write('retry: 4000\n\n'); push(c);
  res.on('close', () => clients.delete(c));
});
function push(c) {
  const out = [];
  for (const s of c.syms) { const x = quoteMap.get(s); if (x && c.sent.get(s) !== x.at) { c.sent.set(s, x.at); const { at, ...rest } = x; out.push(rest); } }
  c.res.write(out.length ? `data: ${JSON.stringify(out)}\n\n` : ': ping\n\n');
}
(async function pump() {
  for (;;) {
    const want = [...new Set([...clients].flatMap((c) => c.syms))];
    if (want.length) { await getQuotes(want, 4000).catch(() => {}); for (const c of clients) push(c); }
    await new Promise((r) => setTimeout(r, config.demo ? 3000 : marketOpen() ? 5000 : 20000));
  }
})();

// ---- alerts, broker, AI --------------------------------------------------
api.get('/notifications', requireUser, (req, res) => res.json(q('SELECT id, t, title, body, symbol, read FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id)));
api.post('/notifications/read', requireUser, (req, res) => { q('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id); res.json({ ok: true }); });
api.post('/alerts/test', requireUser, limit('alert-test', 5, 60e3), async (req, res) => {
  const url = String(req.body?.webhook || '');
  if (url && !validWebhook(url)) throw new HttpError(400, 'That is not a Discord webhook URL');
  await notify(req.user.id, { title: 'Test alert', body: 'The Vault bot is connected.' }, { discordWebhook: url });
  res.json({ ok: true });
});
api.get('/broker/alpaca', requireUser, limit('broker', 20, 60e3), async (req, res) => res.json(await broker.sync(req.user.id)));
api.post('/broker/alpaca', requireUser, limit('broker', 20, 60e3), async (req, res) => { await broker.connect(req.user.id, req.body || {}); res.json(await broker.sync(req.user.id)); });
api.delete('/broker/alpaca', requireUser, (req, res) => { broker.disconnect(req.user.id); res.json({ connected: false }); });
api.get('/broker/status', requireUser, (req, res) => res.json({ alpaca: Boolean(getSecret(req.user.id, 'alpaca')) }));
api.get('/brief', requireUser, limit('brief', 10, 60e3), async (req, res) => res.json(await briefFor(req.user.id, { ai: req.query.ai === '1' })));
api.post('/brief', limit('brief', 10, 60e3), async (req, res) => res.json({ sections: await buildBrief({ holdings: req.body?.holdings, watch: (Array.isArray(req.body?.watch) ? req.body.watch : []).filter((s) => SYMBOL.test(s)) }) }));
api.get('/setup', (_req, res) => res.json(setup.status()));
api.post('/setup', limit('setup', 20, 60e3), async (req, res) => res.json(await setup.save(req.body)));
api.post('/ai/chat', requireUser, limit('ai', 8, 60e3), ai.chat);

api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
app.use((_req, res) => res.status(404).type('html').send(page));
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500 && !(err instanceof HttpError)) console.error(err);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: err instanceof HttpError ? err.message : status < 500 ? 'Bad request' : 'Something went wrong on our side' });
});

const server = app.listen(config.port, config.host, () => console.log(`VaultScope is running at http://localhost:${config.port}${config.demo ? ' (simulated data)' : ''}`));
if (config.storageAtRisk) console.warn('No volume is attached, so accounts and saved data will be erased on the next deploy. Attach one mounted at /data.');
startScanner().catch((e) => console.error('Scanner:', e));
startAlerts();
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { for (const c of clients) c.res.end(); server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); });
process.on('unhandledRejection', (e) => console.error('Unhandled:', e?.message || e));
