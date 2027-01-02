import { $, $$, api, applyUi, debounce, empty, fmt, html, icon, live, modal, on, set, state, store, symbolSearch, toast } from './core.js';
import * as R from './views/research.js';
import * as T from './views/trade.js';
import * as M from './views/more.js';
import * as A from './views/about.js';
import * as X from './views/explore.js';

const NAV = [
  ['Overview', [['dashboard', 'home', 'Dashboard', M.dashboard], ['market', 'pulse', 'Market health', M.market], ['map', 'grid', 'Market map', X.map], ['calendar', 'cal', 'Calendar', X.calendar], ['news', 'news', 'News and X', M.news]]],
  ['Research', [['scanner', 'target', 'Setup scanner', R.scanner], ['long-term', 'layers', 'Long-term grades', R.longTerm], ['chart', 'chart', 'Charts', R.chartPage], ['watchlists', 'star', 'Watchlists', R.watchlists], ['compare', 'scale', 'Compare', X.compare]]],
  ['Trading', [['portfolio', 'pie', 'Portfolio', T.portfolio], ['journal', 'book', 'Journal', T.journal], ['replay', 'play', 'Trade replay', T.replay], ['backtest', 'flask', 'Backtester', T.backtest], ['props', 'shield', 'Prop firms', T.props]]],
  ['Assist', [['ai', 'spark', 'Vault AI', M.ai], ['alerts', 'bell', 'Alerts and bot', M.alerts]]],
  ['Learn', [['strategies', 'list', 'Playbooks', M.strategies], ['academy', 'cap', 'Academy', M.academy], ['tools', 'calc', 'Trading tools', M.tools], ['community', 'chat', 'Community', M.community]]],
  ['', [['connections', 'link', 'Connections', M.connections], ['settings', 'gear', 'Settings', M.settings]]],
];
const ROUTES = { stock: ['Stock', R.stock], terms: ['Terms', A.terms], privacy: ['Privacy', A.privacy] };
for (const [, items] of NAV) for (const [k, , l, v] of items) ROUTES[k] = [l, v];

set($('#side'), html`<a class="brand" href="#/dashboard"><img src="/logo.svg" alt="" width="46" height="38">VaultScope</a>${NAV.map(([g, items]) => html`<div class="navg">${g ? html`<span>${g}</span>` : ''}${items.map(([k, i, l]) => html`<a href="#/${k}" data-nav="${k}">${icon(i)}${l}</a>`)}</div>`)}`);

let clean = null, seq = 0;
async function route() {
  const [p, qs] = (location.hash.slice(2) || store.get('settings').start || 'dashboard').split('?'), [name, ...rest] = p.split('/'), n = ++seq;
  const [label, view] = ROUTES[name] || ROUTES.dashboard;
  document.body.classList.remove('nav'); $$('dialog').forEach((d) => d.close());
  try { clean?.(); } catch (e) { console.error(e); } clean = null;
  $$('[data-nav]').forEach((a) => (a.dataset.nav === (name === 'stock' ? 'chart' : name) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = `${label} | VaultScope`;
  // Each visit gets a fresh element so late responses and listeners from the previous view cannot touch it.
  const old = $('#view'), root = old.cloneNode(false); set(root, html`<div class="load" aria-label="Loading"></div>`); old.replaceWith(root); scrollTo(0, 0);
  try { const c = await view(root, rest.filter(Boolean), new URLSearchParams(qs || '')); if (n === seq) clean = c; else c?.(); }
  catch (e) { if (n !== seq) return; console.error(e); set(root, html`<div class="card">${empty('This page could not load', e.message, html`<button class="btn pri" data-retry>Try again</button>`)}</div>`); $('[data-retry]', root).onclick = route; }
}
addEventListener('hashchange', route);

function header() {
  const u = state.user;
  set($('#top'), html`<button class="ib menu-btn" data-menu aria-label="Open menu">${icon('menu')}</button><div class="searchbox" id="gs">${icon('search')}<input placeholder="Search any stock" aria-label="Search any stock" autocomplete="off" spellcheck="false"><kbd>/</kbd></div><div class="mstate"><i class="dot"></i><span></span></div>
    <button class="ib" data-theme-t title="Switch theme" aria-label="Switch between light and dark">${icon(document.documentElement.dataset.theme === 'light' ? 'moon' : 'sun')}</button>${u ? html`<div class="rel"><button class="ib" data-bell aria-label="Notifications">${icon('bell')}<span data-badge></span></button></div><div class="rel"><button class="avatar" data-me aria-label="Account menu">${u.picture ? html`<img src="${u.picture}" alt="" referrerpolicy="no-referrer">` : u.name[0].toUpperCase()}</button></div>` : html`<button class="btn pri" data-signin>Sign in</button>`}`);
  symbolSearch($('#gs'), (s) => { location.hash = `#/stock/${encodeURIComponent(s)}`; });
  status(); bell();
}
async function status() {
  const s = await api('/status').catch(() => null), d = $('.mstate .dot'), t = $('.mstate span'); if (!d) return;
  d.className = `dot ${!s || s.health.ok === false ? 'bad' : s.open ? 'on' : ''}`;
  t.textContent = !s ? 'Offline' : s.demo ? 'Simulated' : s.health.ok === false ? 'Data delayed' : s.open ? 'Market open' : 'Market closed';
  set($('#banner'), s?.demo ? 'Simulated data. Prices, grades and headlines here are made up for testing.' : s && s.health.ok === false && Date.now() - s.health.lastOk > 120e3 ? 'Live data source is not responding. Showing the last saved prices.' : '');
}
let notes = [], lastNote = null;
async function bell() {
  if (!state.user) return;
  notes = await api('/notifications').catch(() => notes); const un = notes.filter((n) => !n.read), b = $('[data-badge]'); if (b) b.className = un.length ? 'badge' : '';
  if (lastNote != null) for (const x of un.filter((y) => y.id > lastNote).slice(0, 3)) { toast(x.title); if (store.get('settings').popups && 'Notification' in window && Notification.permission === 'granted') new Notification(x.title, { body: (x.body || '').slice(0, 180), icon: '/logo.png', tag: `v${x.id}` }); } lastNote = notes[0]?.id || 0;
}
const popup = (btn, content, wide) => { const box = btn.parentElement, had = $('.pop', box); $$('#top .pop').forEach((p) => p.remove()); if (had) return null; const p = document.createElement('div'); p.className = `pop ${wide ? 'wide' : ''}`; set(p, content); box.append(p); return p; };
document.addEventListener('click', (e) => { if (!e.target.closest('#top .rel') || e.target.closest('.pop a')) $$('#top .pop').forEach((p) => p.remove()); });
on(document.body, 'click', '[data-bell]', (b) => { popup(b, notes.length ? notes.slice(0, 15).map((n) => html`<a href="${n.symbol ? `#/stock/${n.symbol}` : '#/alerts'}"><b style="font-weight:560">${n.title}</b><br><span class="mut sml">${fmt.ago(n.t / 1000)}</span></a>`) : empty('No notifications', 'Alerts and new setups show up here.', html`<a class="btn sm" href="#/alerts">Create an alert</a>`), true); if (notes.some((n) => !n.read)) api('/notifications/read', { method: 'POST', body: {} }).then(bell).catch(() => {}); });
on(document.body, 'click', '[data-me]', (b) => popup(b, html`<div class="mut sml" style="padding:6px 10px">${state.user.local ? 'Saved on this computer' : state.user.email}</div><a href="#/connections">Connections</a><a href="#/settings">Settings</a>${state.user.local ? html`<button data-signin>Use an account</button>` : html`<button data-signout>Sign out</button>`}`));
on(document.body, 'click', '[data-signout]', async () => { await store.flush(); if (store.dirty.size && !confirm('Some changes have not saved yet. Sign out anyway?')) return; store.dirty.clear(); await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); location.hash = ''; location.reload(); });
on(document.body, 'click', '[data-menu]', () => document.body.classList.toggle('nav')); $('#scrim').onclick = () => document.body.classList.remove('nav');
on(document.body, 'click', '[data-theme-t]', () => store.update('settings', (s) => { s.theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; }));
addEventListener('themechange', () => { const b = $('[data-theme-t]'); if (b) set(b, icon(document.documentElement.dataset.theme === 'light' ? 'moon' : 'sun')); });
addEventListener('keydown', (e) => { if ((e.key === '/' && !e.target.closest?.('input,textarea,select')) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); $('#gs input')?.focus(); } });
on(document.body, 'click', '[data-signin]', () => signIn());
on(document.body, 'click', '[data-feedback]', () => A.feedback());

let gis;
const loadGoogle = () => (gis ??= new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = res; s.onerror = () => { gis = null; rej(new Error('Google sign-in did not load')); }; document.head.append(s); }));
async function finish(user) { state.user = user; await store.load(); lastNote = null; header(); $$('dialog').forEach((d) => d.close()); toast(`Signed in as ${user.email}`); route(); }
function signIn() {
  let mode = 'login';
  modal('Sign in to VaultScope', html`<div class="pad stack"><p class="mut">Your journal, portfolio, watchlists and settings are saved to your account. Anything you saved before signing in comes with you.${state.cfg.local ? ' On this computer an account is optional: everything already works without one.' : ''}</p><div data-g style="display:flex;justify-content:center"></div><form class="form"></form></div>`, (el) => {
    const f = $('form', el), draw = () => set(f, html`${mode === 'new' ? html`<label class="f full">Name<input name="name" autocomplete="name" maxlength="60"></label>` : ''}<label class="f full">Email<input name="email" type="email" required autocomplete="email"></label><label class="f full">Password<input name="password" type="password" required minlength="10" autocomplete="${mode === 'new' ? 'new-password' : 'current-password'}">${mode === 'new' ? html`<small>At least 10 characters</small>` : ''}</label><p class="err full"></p><div class="acts full" style="justify-content:space-between"><button type="button" class="link" data-mode>${mode === 'new' ? 'I already have an account' : 'Create an account'}</button><button class="btn pri">${mode === 'new' ? 'Create account' : 'Sign in'}</button></div>`);
    draw(); on(f, 'click', '[data-mode]', () => { mode = mode === 'new' ? 'login' : 'new'; draw(); });
    f.addEventListener('submit', async (e) => { e.preventDefault(); const b = $('.pri', f); b.disabled = true; try { const r = await api(`/auth/${mode === 'new' ? 'register' : 'login'}`, { method: 'POST', body: Object.fromEntries(new FormData(f)) }); await finish(r.user); } catch (x) { $('.err', f).textContent = x.message; b.disabled = false; } });
    const g = $('[data-g]', el);
    if (!state.cfg.googleClientId) return void g.remove();
    loadGoogle().then(() => { google.accounts.id.initialize({ client_id: state.cfg.googleClientId, callback: async (r) => { try { const x = await api('/auth/google', { method: 'POST', body: { credential: r.credential } }); await finish(x.user); } catch (x) { $('.err', f).textContent = x.message; } } }); google.accounts.id.renderButton(g, { theme: document.documentElement.dataset.theme === 'light' ? 'outline' : 'filled_black', size: 'large', text: 'continue_with', width: 280 }); }).catch((e) => { g.textContent = e.message; });
  });
}

(async () => {
  try { const c = await api('/config'); state.cfg = c; state.user = c.user; if (c.user) await store.load(); } catch (e) { toast(`Could not reach the server. ${e.message}`, true); }
  applyUi(); header(); await route(); if (!/^#\/(terms|privacy)/.test(location.hash)) A.notice();
  setInterval(() => { if (!document.hidden) status(); if (!document.hidden || store.get('settings').popups) bell(); }, 30e3);
})();
