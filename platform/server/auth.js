import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { OAuth2Client } from 'google-auth-library';
import { config } from './config.js';
import { q } from './db.js';

const scrypt = promisify(_scrypt), TTL = 30 * 864e5, COOKIE = 'vault_session';
const hash = (t) => createHash('sha256').update(t).digest('hex');
let google = null, googleFor;
const googleClient = () => { if (!config.googleClientId) return null; if (googleFor !== config.googleClientId) { google = new OAuth2Client(config.googleClientId); googleFor = config.googleClientId; } return google; };
const LOCAL = 'local@this.computer';
/** On a personal download there is nobody to keep out, so everything works without signing in. */
function localUser() {
  const find = () => q('SELECT * FROM users WHERE email = ?').get(LOCAL);
  return find() || (q('INSERT INTO users (email, name, created) VALUES (?, ?, ?)').run(LOCAL, 'You', Date.now()), find());
}
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function hashPass(p) { const salt = randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(p, salt, 64)).toString('hex')}`; }
async function checkPass(p, stored) {
  const [salt, h] = (stored || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':'); // same work whether or not the account exists
  return timingSafeEqual(await scrypt(p, Buffer.from(salt, 'hex'), 64), Buffer.from(h, 'hex')) && Boolean(stored);
}
export const publicUser = (u) => u && { id: u.id, email: u.email, name: u.name, picture: u.picture, google: Boolean(u.google_sub), local: u.email === LOCAL };

export function startSession(res, userId) {
  // Signing in from the built-in profile brings its data along, without replacing anything the account already has.
  if (config.local) q('INSERT OR IGNORE INTO docs SELECT ?, key, json, updated FROM docs WHERE user_id = ?').run(userId, localUser().id);
  const token = randomBytes(32).toString('base64url');
  q('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(token), userId, Date.now() + TTL);
  q('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: TTL, path: '/' });
}
const tokenOf = (req) => (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
export function attachUser(req, _res, next) {
  const t = tokenOf(req);
  req.user = t ? q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?').get(hash(t), Date.now()) : null;
  if (!req.user && config.local) req.user = localUser();
  next();
}
export const requireUser = (req, _res, next) => next(req.user ? undefined : new HttpError(401, 'Sign in to use this'));
export function endSession(req, res) { const t = tokenOf(req); if (t) q('DELETE FROM sessions WHERE hash = ?').run(hash(t)); res.clearCookie(COOKIE, { path: '/' }); }

const creds = ({ email, password } = {}) => {
  email = String(email || '').trim().toLowerCase(); password = String(password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200 || email === LOCAL) throw new HttpError(400, 'Enter a valid email address');
  if (password.length < 10 || password.length > 200) throw new HttpError(400, 'Use a password of at least 10 characters');
  return { email, password };
};
export async function register(body) {
  const { email, password } = creds(body);
  if (q('SELECT id FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'That email already has an account. Sign in instead.');
  const pass = await hashPass(password);
  const r = q('INSERT INTO users (email, name, pass, created) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').run(email, String(body.name || '').trim().slice(0, 60) || email.split('@')[0], pass, Date.now());
  if (!r.changes) throw new HttpError(409, 'That email already has an account. Sign in instead.');
  return q('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
}
export async function login(body) {
  const { email, password } = creds(body);
  const u = q('SELECT * FROM users WHERE email = ?').get(email);
  if (!(await checkPass(password, u?.pass))) throw new HttpError(401, 'Email or password is incorrect');
  return u;
}
export async function googleLogin(credential) {
  const google = googleClient();
  if (!google) throw new HttpError(501, 'Google sign-in is not configured');
  let p;
  try { p = (await google.verifyIdToken({ idToken: String(credential || ''), audience: config.googleClientId })).getPayload(); }
  catch { throw new HttpError(401, 'Google sign-in could not be verified'); }
  if (!p.email_verified) throw new HttpError(401, 'That Google email is not verified');
  const email = p.email.toLowerCase();
  let u = q('SELECT * FROM users WHERE google_sub = ?').get(p.sub);
  if (u) return u;
  u = q('SELECT * FROM users WHERE email = ?').get(email);
  if (u) {
    // Password sign-ups never proved they own the address. Google just did, so any earlier password and sessions are revoked.
    q('UPDATE users SET google_sub = ?, picture = ?, pass = NULL WHERE id = ?').run(p.sub, p.picture || null, u.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  } else q('INSERT INTO users (email, name, picture, google_sub, created) VALUES (?, ?, ?, ?, ?)').run(email, p.name || email, p.picture || null, p.sub, Date.now());
  return q('SELECT * FROM users WHERE email = ?').get(email);
}

const buckets = new Map();
export const limit = (name, max, windowMs) => (req, res, next) => {
  const k = `${name}:${req.user?.id || req.ip}`, now = Date.now();
  let b = buckets.get(k);
  if (!b || b.until < now) buckets.set(k, (b = { n: 0, until: now + windowMs }));
  if (++b.n > max) { res.set('Retry-After', Math.ceil((b.until - now) / 1000)); return next(new HttpError(429, 'Too many requests. Wait a moment and try again.')); }
  next();
};
setInterval(() => { const n = Date.now(); for (const [k, b] of buckets) if (b.until < n) buckets.delete(k); }, 60e3).unref();
