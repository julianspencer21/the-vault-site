// Rendering, formatting, storage, API and live quotes shared by every view.
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = (v) => (v == null || v === false || v === true ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v));
/** Tagged template that escapes every interpolated value unless it came from html`` or raw(). */
export const html = (st, ...vals) => new Raw(st.reduce((a, s, i) => a + s + (i < vals.length ? part(vals[i]) : ''), ''));
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export function set(el, h) { el.innerHTML = part(h); live.scan(); return el; }
export const on = (el, type, sel, fn) => el.addEventListener(type, (e) => { const t = e.target.closest?.(sel); if (t && el.contains(t)) fn(t, e); });
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---- formatting ----
const nf = (d) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const N = [0, 1, 2, 3, 4].map(nf);
const ok = (n) => typeof n === 'number' && Number.isFinite(n);
export const fmt = {
  num: (n, d = 2) => (ok(n) ? N[d].format(n) : '–'),
  px: (n) => (ok(n) ? N[Math.abs(n) < 1 ? 4 : 2].format(n) : '–'),
  usd: (n, d = 2) => (ok(n) ? `${n < 0 ? '-' : ''}$${N[d].format(Math.abs(n))}` : '–'),
  sgn: (n, d = 0) => (ok(n) ? `${n > 0 ? '+' : n < 0 ? '-' : ''}$${N[d].format(Math.abs(n))}` : '–'),
  pct: (n, d = 2) => (ok(n) ? `${n > 0 ? '+' : ''}${N[d].format(n)}%` : '–'),
  p: (n, d = 1) => (ok(n) ? `${N[d].format(n)}%` : '–'),
  big: (n) => { if (!ok(n)) return '–'; const a = Math.abs(n), s = n < 0 ? '-' : ''; for (const [v, u] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (a >= v) return `${s}${(a / v).toFixed(a / v >= 100 ? 0 : a / v >= 10 ? 1 : 2)}${u}`; return s + N[0].format(a); },
  date: (t, o) => (t ? new Date(typeof t === 'number' ? t * 1000 : t).toLocaleDateString('en-US', o || { month: 'short', day: 'numeric', year: 'numeric', timeZone: typeof t === 'number' ? 'UTC' : undefined }) : '–'),
  ago: (t) => { const s = Date.now() / 1000 - t; return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; },
};
export const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
export const chg = (n, d) => html`<span class="${tone(n)}">${fmt.pct(n, d)}</span>`;
export const grade = (g, cls = '') => html`<span class="g ${cls}" data-g="${(g || 'N')[0]}">${g || 'NR'}</span>`;
const TICKS = Array.from({ length: 50 }, (_, i) => { const a = (i / 25) * Math.PI, s = Math.sin(a), c = -Math.cos(a), r = i % 5 ? 41 : 38.5; return `M${(50 + s * r).toFixed(1)} ${(50 + c * r).toFixed(1)}L${(50 + s * 45.5).toFixed(1)} ${(50 + c * 45.5).toFixed(1)}`; });
/** The vault dial: 50 marks lit up to the score, with the letter in the middle. */
export const dial = (g, score, label = '') => { const lit = score == null ? 0 : Math.round(score / 2); return raw(`<svg class="dial" data-g="${score == null ? 'N' : g[0]}" viewBox="0 0 100 100" role="img" aria-label="${esc(label)} grade: ${score == null ? 'not rated' : `${esc(g)}, ${score} of 100`}"><circle class="rim" cx="50" cy="50" r="49"/><circle class="face" cx="50" cy="50" r="34"/><path d="${TICKS.slice(lit).join('')}"/>${lit ? `<path class="on" d="${TICKS.slice(0, lit).join('')}"/>` : ''}${score == null ? '<text class="n" x="50" y="54">NR</text>' : `<text class="l" x="50" y="57">${esc(g).replace('-', '−')}</text><text class="n" x="50" y="71">${score}</text>`}</svg>`); };
export const flagTag = (f) => (f === 'hard' ? html`<span class="tag hard" title="Weekly or monthly RSI under 30">Watch hard</span>` : f === 'watch' ? html`<span class="tag hard" title="Daily RSI under 30">Oversold</span>` : f === 'radar' ? html`<span class="tag radar" title="RSI under 35">On radar</span>` : '');

const P = {
  home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', pulse: 'M3 12h4l3-8 4 16 3-8h4', news: 'M4 5h13v14H4zM17 9h3v8a2 2 0 01-2 2M7 9h7M7 13h7M7 16h4', target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 12h.01', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', chart: 'M4 4v16h16M8 15l4-5 3 3 5-7', star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z',
  pie: 'M12 3a9 9 0 109 9h-9zM15 3.5A9 9 0 0120.5 9H15z', book: 'M5 4h12a2 2 0 012 2v14H7a2 2 0 01-2-2zM5 18a2 2 0 012-2h12M9 8h6', play: 'M7 4l13 8-13 8z', flask: 'M9 3h6M10 3v6l-6 10a1.4 1.4 0 001.2 2h13.6A1.4 1.4 0 0020 19L14 9V3M7.5 15h9', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', spark: 'M12 3l2 6.5L21 12l-7 2.5L12 21l-2-6.5L3 12l7-2.5z', bell: 'M6 10a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7M10 21h4',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', cap: 'M2 9l10-5 10 5-10 5zM6 11.5V17c3 2.5 9 2.5 12 0v-5.5', calc: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01', chat: 'M4 5h16v11H9l-5 4z', gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100', link: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  grid: 'M4 4h10v9H4zM14 4h6v5h-6zM14 9h6v11h-6zM4 13h10v7H4z', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01', scale: 'M12 4v16M8 20h8M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4.5 4.5', menu: 'M4 7h16M4 12h16M4 17h16', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5', half: 'M5 12h14', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', edit: 'M4 20h4L19 9l-4-4L4 16z', cursor: 'M5 4l14 6-6 2.5L10.5 19z', trend: 'M5 19L19 5M5 19h.01M19 5h.01', hline: 'M3 12h18', ray: 'M4 17l16-8M4 17h.01', rect: 'M4 7h16v10H4z', fib: 'M4 5h16M4 10h16M4 14h16M4 19h16', eraser: 'M8 20h12M5 14l8-9 6 5-8 10H8z', sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5', moon: 'M20 14A8 8 0 0110 4a8 8 0 1010 10z', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8h.01', out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', max: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', cam: 'M4 7h4l2-3h4l2 3h4v12H4zM12 10a3 3 0 100 6 3 3 0 000-6z',
};
export const icon = (n) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || P.info}"/></svg>`);
export const toneIcon = (t) => html`<span class="${{ good: 'up', warn: 'warnc', bad: 'down' }[t] || 'mut'}">${icon({ good: 'check', warn: 'warn', bad: 'x' }[t] || 'info')}</span>`;
export const insights = (list) => html`<div class="ins">${list.map((i) => html`<div>${toneIcon(i.tone)}<h3>${i.title}</h3><p>${i.text}${i.href ? html` <a class="link" href="${i.href}">${i.cta || 'Open'}</a>` : ''}</p></div>`)}</div>`;

export function spark(vals, w = 92, h = 28) {
  if (!vals || vals.length < 2) return '';
  const lo = Math.min(...vals), hi = Math.max(...vals), k = hi - lo || 1;
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${((i / (vals.length - 1)) * w).toFixed(1)} ${(h - 2 - ((v - lo) / k) * (h - 4)).toFixed(1)}`).join('');
  return raw(`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--${vals.at(-1) >= vals[0] ? 'up' : 'down'})" stroke-width="1.5" stroke-linejoin="round"/></svg>`);
}

// ---- feedback ----
export function toast(msg, bad = false) {
  const t = document.createElement('div'); t.className = `toast${bad ? ' bad' : ''}`; t.textContent = msg;
  $('#toasts').append(t); setTimeout(() => t.remove(), bad ? 6000 : 3200);
}
/** Modal built on <dialog>. `body` receives the element and may return a cleanup function. */
export function modal(title, content, body, { drawer = false } = {}) {
  const d = document.createElement('dialog'); if (drawer) d.className = 'drawer';
  d.setAttribute('aria-label', title);
  d.innerHTML = part(html`<div class="ch"><h2>${title}</h2><button class="ib" data-close aria-label="Close">${icon('x')}</button></div><div class="mb">${content}</div>`);
  document.body.append(d); d.showModal(); live.scan();
  let clean;
  d.addEventListener('close', () => { clean?.(); d.remove(); live.scan(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  clean = body?.($('.mb', d), () => d.close());
  return d;
}
export const confirmBox = (title, text, action) => new Promise((res) => {
  let v = false;
  modal(title, html`<div class="pad"><p class="mut">${text}</p><div class="acts mt" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn bad" data-yes>${action}</button></div></div>`, (el, close) => { on(el, 'click', '[data-yes]', () => { v = true; close(); }); return () => res(v); });
});
export const empty = (t, p, a = '') => html`<div class="empty"><h2>${t}</h2><p>${p}</p>${a}</div>`;

// ---- API ----
export async function api(path, opts = {}) {
  const r = await fetch(`/api${path}`, { ...opts, headers: opts.body ? { 'content-type': 'application/json' } : undefined, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Request failed (${r.status})`), { status: r.status });
  return j;
}

// ---- saved data: the account when signed in, this browser otherwise ----
export const state = { user: null, cfg: {} };
const DEFAULTS = {
  settings: { theme: 'dark', density: 'comfortable', updown: 'green', tf: '1d', start: 'dashboard', account: 25000, risk: 1, maxPos: 20, minDD: 40, discordWebhook: '', popups: false },
  watchlists: { active: 'main', lists: [{ id: 'main', name: 'Main', symbols: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META'] }] },
  portfolio: { holdings: [], cash: 0 }, journal: { trades: [] }, alerts: { rules: [], bot: { on: true, min: 'B' }, brief: { on: false, ai: true } }, drawings: {}, props: { accounts: [] }, learn: { done: [] },
  chart: { ma20: false, ma50: true, ma200: true, bb: false, vol: true, rsi: true, macd: false, fib: true, zones: true, div: true, log: false },
};
const docs = {}, dirty = new Set();
const guest = { get(k) { try { return JSON.parse(localStorage.getItem(`vault:${k}`)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(`vault:${k}`, JSON.stringify(v)); return true; } catch { return false; } }, del(k) { try { localStorage.removeItem(`vault:${k}`); } catch { /* storage blocked */ } } };
let timer;
export const store = {
  get(k) {
    if (!docs[k]) { const d = structuredClone(DEFAULTS[k]), g = state.user ? null : guest.get(k); docs[k] = g ? { ...d, ...g } : d; }
    return docs[k];
  },
  set(k, v) {
    docs[k] = v;
    if (k === 'settings') applyUi();
    if (!state.user) { if (!guest.set(k, v)) toast('This browser is blocking storage, so changes will not be kept.', true); return; }
    dirty.add(k); clearTimeout(timer); timer = setTimeout(() => store.flush(), 500);
  },
  update(k, fn) { const v = structuredClone(store.get(k)); store.set(k, fn(v) || v); },
  async flush(keepalive = false) {
    for (const k of [...dirty]) {
      dirty.delete(k);
      try { await api(`/docs/${k}`, { method: 'PUT', body: docs[k], keepalive }); }
      catch (e) { dirty.add(k); clearTimeout(timer); timer = setTimeout(() => store.flush(), 8000); toast(`Could not save ${k}. Retrying. ${e.message}`, true); break; }
    }
  },
  /** Load the account's data. Anything saved as a guest moves up if the account has nothing under that key. */
  async load() {
    const remote = await api('/docs');
    for (const k of Object.keys(DEFAULTS)) {
      const g = guest.get(k);
      if (remote[k]) docs[k] = { ...structuredClone(DEFAULTS[k]), ...remote[k] };
      else if (g) { docs[k] = { ...structuredClone(DEFAULTS[k]), ...g }; dirty.add(k); } else delete docs[k];
    }
    await store.flush();
    if (!dirty.size) for (const k of Object.keys(DEFAULTS)) guest.del(k);
    applyUi();
  },
  keys: () => Object.keys(DEFAULTS), dirty,
};
addEventListener('pagehide', () => { if (dirty.size) store.flush(true); });
export function applyUi() {
  const s = store.get('settings'), r = document.documentElement;
  const t = s.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : s.theme;
  const changed = r.dataset.theme !== t || r.dataset.updown !== s.updown;
  r.dataset.theme = t; r.dataset.density = s.density; r.dataset.updown = s.updown;
  $('meta[name=theme-color]').content = t === 'light' ? '#f1f6f2' : '#07100b';
  guest.set('ui', { theme: s.theme, density: s.density, updown: s.updown });
  if (changed) dispatchEvent(new Event('themechange'));
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyUi());
export const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

// ---- live quotes: any element with data-q="SYM" data-f="price|pct|chg|ext" stays current ----
export const live = {
  q: new Map(), subs: new Set(), es: null, key: '',
  scan: debounce(() => {
    const want = [...new Set([...$$('[data-q]').map((e) => e.dataset.q), ...[...live.subs].flatMap((s) => s.syms)])].filter(Boolean).slice(0, 150).sort();
    const key = want.join();
    if (key === live.key) { live.paint([...live.q.values()], false); return; }
    live.key = key; live.es?.close(); live.es = null;
    if (!want.length) return;
    live.es = new EventSource(`/api/stream?s=${encodeURIComponent(key)}`);
    live.es.onmessage = (e) => { const list = JSON.parse(e.data); live.paint(list, true); for (const q of list) live.q.set(q.s, q); for (const s of live.subs) { const m = list.filter((q) => s.syms.includes(q.s)); if (m.length) s.fn(m); } };
  }, 60),
  paint(list, flash) {
    const m = new Map(list.map((q) => [q.s, q]));
    for (const el of $$('[data-q]')) {
      const q = m.get(el.dataset.q); if (!q) continue;
      const f = el.dataset.f || 'price', old = live.q.get(q.s);
      const txt = f === 'pct' ? fmt.pct(q.pct) : f === 'chg' ? `${q.chg > 0 ? '+' : ''}${fmt.num(q.chg)}` : f === 'ext' ? (q.ext ? `${q.ext.label} ${fmt.px(q.ext.price)} (${fmt.pct(q.ext.pct)})` : '') : fmt.px(q.price);
      if (el.textContent !== txt) {
        el.textContent = txt;
        if (f === 'pct' || f === 'chg') { el.classList.toggle('up', q.pct > 0); el.classList.toggle('down', q.pct < 0); }
        if (flash && f === 'price' && old && old.price !== q.price) { const c = q.price > old.price ? 'flash-u' : 'flash-d'; el.classList.remove('flash-u', 'flash-d'); void el.offsetWidth; el.classList.add(c); }
      }
    }
  },
  sub(syms, fn) { const s = { syms, fn }; live.subs.add(s); live.scan(); return () => { live.subs.delete(s); live.scan(); }; },
};
export const lp = (s, v) => html`<span data-q="${s}" data-f="price">${fmt.px(live.q.get(s)?.price ?? v)}</span>`;
export const lc = (s, v) => { const x = live.q.get(s)?.pct ?? v; return html`<span data-q="${s}" data-f="pct" class="${tone(x)}">${fmt.pct(x)}</span>`; };

// ---- sortable, paged table ----
/** cols: { k, label, r (right align), v(row) sort value, h(row) cell, title } */
export function table(el, cols, data, { sort, dir = -1, size = 50, onRow, emptyHtml } = {}) {
  const st = { sort, dir, page: 0, data };
  const draw = () => {
    const c = cols.find((x) => x.k === st.sort), val = c && (c.v || ((r) => r[c.k]));
    const d = c ? [...st.data].sort((a, b) => { const x = val(a), y = val(b); if (x == null) return y == null ? 0 : 1; if (y == null) return -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * st.dir; }) : st.data;
    const pages = Math.max(1, Math.ceil(d.length / size)); st.page = Math.min(st.page, pages - 1);
    const view = d.slice(st.page * size, (st.page + 1) * size); st.view = view;
    if (!d.length) return set(el, emptyHtml || empty('Nothing matches', 'Loosen a filter to see more.'));
    set(el, html`<div class="tw"><table><thead><tr>${cols.map((x) => html`<th class="${x.r ? 'r' : ''}" ${raw(x.k === st.sort ? `aria-sort="${st.dir > 0 ? 'ascending' : 'descending'}"` : '')} title="${x.title || ''}">${x.nosort ? x.label : html`<button data-sort="${x.k}">${x.label}${x.k === st.sort ? (st.dir > 0 ? ' ↑' : ' ↓') : ''}</button>`}</th>`)}</tr></thead>
    <tbody>${view.map((r, i) => html`<tr ${raw(onRow ? `data-row="${i}" tabindex="0"` : '')}>${cols.map((x) => html`<td class="${x.r ? 'r' : ''}">${x.h ? x.h(r) : r[x.k] ?? '–'}</td>`)}</tr>`)}</tbody></table></div>
    ${pages > 1 ? html`<div class="pager"><span>${st.page * size + 1}-${Math.min(d.length, (st.page + 1) * size)} of ${d.length}</span><span class="acts"><button class="btn sm" data-pg="-1" ${raw(st.page ? '' : 'disabled')}>Previous</button><button class="btn sm" data-pg="1" ${raw(st.page < pages - 1 ? '' : 'disabled')}>Next</button></span></div>` : ''}`);
  };
  el.onclick = (e) => {
    const s = e.target.closest('[data-sort]'), p = e.target.closest('[data-pg]'), r = e.target.closest('[data-row]');
    if (s) { if (st.sort === s.dataset.sort) st.dir *= -1; else { st.sort = s.dataset.sort; st.dir = typeof (cols.find((x) => x.k === st.sort).v || ((o) => o[st.sort]))(st.data[0] || {}) === 'string' ? 1 : -1; } draw(); }
    else if (p) { st.page += Number(p.dataset.pg); draw(); }
    else if (r && onRow && !e.target.closest('a,button,input')) onRow(st.view[r.dataset.row]);
  };
  el.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('[data-row]')) onRow?.(st.view[e.target.dataset.row]); };
  draw();
  return { update(d) { st.data = d; st.page = 0; draw(); }, refresh(d) { st.data = d; draw(); }, get view() { return st.view; } };
}

// ---- symbol picker ----
export function symbolSearch(box, pick, { clear = true } = {}) {
  const input = $('input', box); let list = [], sel = 0, seq = 0, pop;
  const close = () => { pop?.remove(); pop = null; };
  const draw = () => { close(); if (!list.length) return; pop = document.createElement('div'); pop.className = 'results'; pop.innerHTML = part(list.map((x, i) => html`<button type="button" data-i="${i}" class="${i === sel ? 'sel' : ''}"><b>${x.s}</b><span>${x.n}</span><small>${x.type === 'EQUITY' ? x.ex : x.type}</small></button>`)); box.append(pop); };
  const go = (x) => { if (!x) return; close(); list = []; input.value = clear ? '' : x.s; if (clear) input.blur(); pick(x.s, x); };
  const run = debounce(async () => { const v = input.value.trim(), n = ++seq; if (!v) { list = []; return close(); } try { const r = await api(`/search?q=${encodeURIComponent(v)}`); if (n === seq && document.activeElement === input) { list = r; sel = 0; draw(); } } catch { /* typing continues; next keystroke retries */ } }, 140);
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (list.length) { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; draw(); } }
    else if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); const v = input.value.trim().toUpperCase(); go(list.find((x) => x.s === v) || list[sel] || { s: v, n: v }); }
    else if (e.key === 'Escape' && list.length) { e.stopPropagation(); list = []; close(); }
  });
  box.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); go(list[b.dataset.i]); } });
  input.addEventListener('blur', () => setTimeout(close, 120));
  return input;
}
export const symbolBox = (ph = 'Add a symbol', val = '') => html`<div class="searchbox" style="min-width:190px">${icon('search')}<input placeholder="${ph}" value="${val}" aria-label="${ph}" autocomplete="off" spellcheck="false"></div>`;
export const seg = (name, opts, cur) => html`<div class="seg" role="group" data-seg="${name}">${opts.map(([v, l]) => html`<button type="button" data-v="${v}" aria-pressed="${String(v === cur)}">${l}</button>`)}</div>`;
export const onSeg = (el, name, fn) => on(el, 'click', `[data-seg="${name}"] button`, (b) => { $$('button', b.parentElement).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); fn(b.dataset.v); });
export const formData = (f) => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
export const download = (name, text, type = 'text/csv') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
export const stat = (label, value, sub = '', cls = '') => html`<div class="stat"><span>${label}</span><b class="${cls}">${value}</b>${sub ? html`<small>${sub}</small>` : ''}</div>`;
export const legal = html`<footer class="legal"><p>Research and education only, not investment advice. Grades are rule-based scores, not predictions. Quotes come from free sources and can be delayed or wrong: confirm with your broker before trading.</p><p><a class="link" href="#/terms">Terms</a> <a class="link" href="#/privacy">Privacy</a> <button class="link" data-feedback>Send feedback</button></p></footer>`;
export const lastWatchlist = () => { const w = store.get('watchlists'); return w.lists.find((l) => l.id === w.active) || w.lists[0]; };
export function toggleWatch(sym) {
  let added;
  store.update('watchlists', (w) => { const l = w.lists.find((x) => x.id === w.active) || w.lists[0]; const i = l.symbols.indexOf(sym); added = i < 0; if (added) l.symbols.push(sym); else l.symbols.splice(i, 1); toast(added ? `${sym} added to ${l.name}` : `${sym} removed from ${l.name}`); });
  return added;
}
