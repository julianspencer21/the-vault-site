import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const E = process.env;

export const DATA_DIR = path.resolve(ROOT, E.DATA_DIR || './data');
mkdirSync(DATA_DIR, { recursive: true });

function appSecret() {
  if (E.APP_SECRET) return E.APP_SECRET;
  const f = path.join(DATA_DIR, '.secret');
  if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
  return readFileSync(f, 'utf8').trim();
}

export const config = {
  port: Number(E.PORT || 3000),
  demo: E.VAULT_DEMO === '1',
  secret: appSecret(),
  secureCookies: E.PUBLIC_URL?.startsWith('https://') || false,
  publicUrl: E.PUBLIC_URL || '',
  trustProxy: Number(E.TRUST_PROXY || 0),
  googleClientId: E.GOOGLE_CLIENT_ID || '',
  aiEnabled: Boolean(E.ANTHROPIC_API_KEY || E.ANTHROPIC_AUTH_TOKEN),
  aiModel: E.AI_MODEL || 'claude-opus-5-6',
  aiDailyLimit: Number(E.AI_DAILY_LIMIT || 25),
  xBearer: E.X_BEARER_TOKEN || '',
  xHandles: (E.X_HANDLES || 'Julian_Trades1,unusual_whales,DeItaone,charliebilello,RyanDetrick').split(',').map((s) => s.trim()).filter((s) => /^\w{1,15}$/.test(s)),
  discordUrl: /^https:\/\//.test(E.DISCORD_INVITE_URL || '') ? E.DISCORD_INVITE_URL : 'https://whop.com/the-trading-vault-35/',
  scanDelayMs: Number(E.SCAN_DELAY_MS || 350),
  scanMinCap: Number(E.SCAN_MIN_CAP || 20e9),
};
