import { DatabaseSync } from 'node:sqlite';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, config } from './config.js';

export const db = new DatabaseSync(path.join(DATA_DIR, 'vault.db'));
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, picture TEXT, google_sub TEXT UNIQUE, pass TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS docs (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, json TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user_id, key));
CREATE TABLE IF NOT EXISTS secrets (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, enc TEXT NOT NULL, PRIMARY KEY (user_id, key));
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, t INTEGER NOT NULL, title TEXT NOT NULL, body TEXT, symbol TEXT, read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS alert_state (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, alert_id TEXT NOT NULL, active INTEGER NOT NULL, PRIMARY KEY (user_id, alert_id));
CREATE TABLE IF NOT EXISTS ai_usage (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (user_id, day));
CREATE TABLE IF NOT EXISTS bars (symbol TEXT PRIMARY KEY, updated INTEGER NOT NULL, blob BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, updated INTEGER NOT NULL, json TEXT NOT NULL);
`);

const st = {};
export const q = (sql) => (st[sql] ??= db.prepare(sql));

export const cacheGet = (key) => { const r = q('SELECT updated, json FROM cache WHERE key = ?').get(key); return r && { updated: r.updated, value: JSON.parse(r.json) }; };
export const cacheSet = (key, value) => q('INSERT OR REPLACE INTO cache VALUES (?, ?, ?)').run(key, Date.now(), JSON.stringify(value));

// Candles are packed as int32 time + 5 float32 columns, then gzipped: about 10x smaller than JSON.
export function saveBars(symbol, bars) {
  const n = bars.length, buf = Buffer.alloc(n * 24);
  bars.forEach((b, i) => { buf.writeInt32LE(b.t, i * 4); ['o', 'h', 'l', 'c', 'v'].forEach((k, j) => buf.writeFloatLE(b[k], n * 4 * (j + 1) + i * 4)); });
  q('INSERT OR REPLACE INTO bars VALUES (?, ?, ?)').run(symbol, Date.now(), gzipSync(buf, { level: 4 }));
}
const px = (x) => Number(x.toPrecision(7));
export function loadBars(symbol) {
  const r = q('SELECT updated, blob FROM bars WHERE symbol = ?').get(symbol);
  if (!r) return null;
  const buf = gunzipSync(r.blob), n = buf.length / 24, bars = new Array(n);
  const f = (j, i) => px(buf.readFloatLE(n * 4 * j + i * 4));
  for (let i = 0; i < n; i++) bars[i] = { t: buf.readInt32LE(i * 4), o: f(1, i), h: f(2, i), l: f(3, i), c: f(4, i), v: f(5, i) };
  return { updated: r.updated, bars };
}

const key = createHash('sha256').update(`secrets:${config.secret}`).digest();
export function putSecret(userId, name, value) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([iv, c.update(JSON.stringify(value), 'utf8'), c.final()]);
  q('INSERT OR REPLACE INTO secrets VALUES (?, ?, ?)').run(userId, name, Buffer.concat([c.getAuthTag(), enc]).toString('base64'));
}
export function getSecret(userId, name) {
  const r = q('SELECT enc FROM secrets WHERE user_id = ? AND key = ?').get(userId, name);
  if (!r) return null;
  try {
    const b = Buffer.from(r.enc, 'base64'), d = createDecipheriv('aes-256-gcm', key, b.subarray(16, 28));
    d.setAuthTag(b.subarray(0, 16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch { return null; } // APP_SECRET changed: treat as disconnected
}
