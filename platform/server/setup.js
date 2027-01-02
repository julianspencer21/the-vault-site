// Lets the person running VaultScope on their own computer add keys from the Connections page. Never available on a hosted server.
import Anthropic from '@anthropic-ai/sdk';
import { applyKeys, config, savedKeys, saveKeys } from './config.js';
import { HttpError } from './auth.js';

const FIELDS = {
  ANTHROPIC_API_KEY: [/^sk-ant-[\w-]{20,300}$/, 'An Anthropic key starts with sk-ant-'],
  GOOGLE_CLIENT_ID: [/^[\w-]+\.apps\.googleusercontent\.com$/, 'A Google client ID ends with .apps.googleusercontent.com'],
  X_BEARER_TOKEN: [/^[\w%+/=-]{40,400}$/, 'That does not look like an X bearer token'],
  X_HANDLES: [/^@?\w{1,15}(\s*,\s*@?\w{1,15}){0,19}$/, 'List X usernames separated by commas'],
  DISCORD_INVITE_URL: [/^https:\/\/(discord\.gg|(www\.)?discord\.com\/invite|whop\.com)\/[\w./-]+$/, 'Use a discord.gg or whop.com link'],
};
const localOnly = () => { if (!config.local) throw new HttpError(403, 'Keys for a hosted site are set in the host\'s variables'); };
export function status() {
  localOnly();
  const k = savedKeys(), on = { ANTHROPIC_API_KEY: config.aiEnabled, GOOGLE_CLIENT_ID: Boolean(config.googleClientId), X_BEARER_TOKEN: Boolean(config.xBearer) };
  // Secret values never go back to the page; the public ones do so they can be edited.
  return { on, X_HANDLES: config.xHandles.join(', '), DISCORD_INVITE_URL: k.DISCORD_INVITE_URL || '' };
}
export async function save(body) {
  localOnly();
  const name = String(body?.name || ''), value = String(body?.value || '').trim();
  if (!Object.hasOwn(FIELDS, name)) throw new HttpError(400, 'Unknown setting');
  const [ok, why] = FIELDS[name];
  if (value && !ok.test(value)) throw new HttpError(400, why);
  let note = '';
  if (value && name === 'ANTHROPIC_API_KEY') {
    try { await new Anthropic({ apiKey: value, maxRetries: 0, timeout: 12000 }).models.list({ limit: 1 }); }
    catch (e) { if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new HttpError(400, 'Anthropic rejected that key. Copy it again from the Console.'); note = 'Saved, but Anthropic could not be reached to check it.'; }
  }
  saveKeys({ ...savedKeys(), [name]: name === 'X_HANDLES' ? value.replaceAll('@', '') : value });
  applyKeys();
  return { ...status(), note };
}
