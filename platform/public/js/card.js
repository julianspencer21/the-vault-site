// The share card: a 16:9 picture of one stock's grade, made to be posted. Laid out at 1600 x 900 and saved at 2400 x 1350.
import { $, api, fmt, html, modal, on, onSeg, seg, set, store, toast } from './core.js';
import { loadBars } from './chart.js';
import { sma } from '/shared/ta.js';

const W = 1600, H = 900, SCALE = 1.5;
const C = { bg: '#050b08', panel: '#0b1510', line: '#1d3026', ink: '#f2f8f4', ink2: '#b4c5bb', ink3: '#7f9589' };
const TONE = { A: '#3ddc6a', B: '#6cb8ff', C: '#ffb547', D: '#ff8f63', F: '#ff6f6f' };
const NAMES = { swing: 'Swing grade', short: 'Short grade', long: 'Long-term grade' };
const rgba = (h, a) => `rgba(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join()},${a})`;
let logo;
const loadLogo = () => (logo ??= new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = '/logo.svg'; }));

function text(c, s, x, y, { size = 24, w = 500, color = C.ink, align = 'left', max, mono, wide } = {}) {
  const font = () => { c.font = `${w} ${size}px ${mono ? '"JetBrains Mono"' : 'Archivo'}, sans-serif`; c.fontStretch = wide ? 'semi-expanded' : 'normal'; };
  s = String(s); font();
  while (max && c.measureText(s).width > max && size > 18) { size--; font(); }
  if (max && c.measureText(s).width > max) { while (s.length > 2 && c.measureText(`${s}…`).width > max) s = s.slice(0, -1); s = `${s.trimEnd()}…`; }
  c.fillStyle = color; c.textAlign = align; c.fillText(s, x, y);
  return c.measureText(s).width;
}

function dial(c, cx, cy, R, grade, score) {
  const hue = TONE[grade[0]] || C.ink3;
  c.save(); c.shadowColor = '#000a'; c.shadowBlur = 50; c.shadowOffsetY = 18; c.fillStyle = '#0c1711'; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill(); c.restore();
  c.strokeStyle = '#34503f'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
  const mark = (i, lit) => { const big = i % 10 === 0, a = -Math.PI / 2 + (i / 100) * Math.PI * 2, r1 = R * 0.925, r0 = R * (big ? 0.775 : 0.835); c.strokeStyle = lit ? hue : big ? '#486053' : '#293d31'; c.lineWidth = R * (big ? 0.026 : 0.017); c.beginPath(); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.stroke(); };
  c.save(); c.lineCap = 'round';
  for (let i = score; i < 100; i++) mark(i, false);
  c.shadowColor = rgba(hue, 0.75); c.shadowBlur = R * 0.13; for (let i = 0; i < score; i++) mark(i, true); c.restore();
  c.fillStyle = '#08110c'; c.beginPath(); c.arc(cx, cy, R * 0.7, 0, 7); c.fill(); c.fillStyle = rgba(hue, 0.09); c.fill(); c.strokeStyle = rgba(hue, 0.35); c.lineWidth = 1.5; c.stroke();
  c.save(); c.shadowColor = rgba(hue, 0.55); c.shadowBlur = R * 0.22; text(c, grade.replace('-', '−'), cx, cy + R * 0.2, { size: R * 0.76, w: 800, color: hue, align: 'center', wide: true }); c.restore();
  text(c, `${score} / 100`, cx, cy + R * 0.48, { size: R * 0.15, w: 600, mono: true, color: C.ink2, align: 'center' });
}

function priceChart(c, bars, x, y, w, h, plan) {
  const n = 250, ma = sma(bars.map((b) => b.c), 200).slice(-n), v = bars.slice(-n), all = [...v.map((b) => b.c), ...ma.filter(Boolean)], lo = Math.min(...all), hi = Math.max(...all), k = hi - lo || 1;
  const X = (i) => x + (i / (v.length - 1)) * (w - 92), Y = (p) => y + h - ((p - lo) / k) * h, up = v.at(-1).c >= v[0].c, color = up ? '#2fbf4b' : '#e0504e';
  for (let i = 0; i < 4; i++) { const p = lo + (k * i) / 3; c.strokeStyle = C.line; c.lineWidth = 1; c.beginPath(); c.moveTo(x, Y(p)); c.lineTo(x + w - 92, Y(p)); c.stroke(); text(c, fmt.px(p), x + w, Y(p) + 6, { size: 17, mono: true, color: C.ink3, align: 'right' }); }
  const path = (a) => { c.beginPath(); let on = false; a.forEach((p, i) => { if (p == null) return; c[on ? 'lineTo' : 'moveTo'](X(i), Y(p)); on = true; }); };
  path(v.map((b) => b.c)); c.lineTo(X(v.length - 1), y + h); c.lineTo(X(0), y + h); const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, rgba(color, 0.32)); g.addColorStop(1, rgba(color, 0)); c.fillStyle = g; c.fill();
  path(ma); c.strokeStyle = '#ff9a2e'; c.lineWidth = 2.5; c.stroke();
  path(v.map((b) => b.c)); c.strokeStyle = color; c.lineWidth = 3.5; c.lineJoin = 'round'; c.stroke();
}
function bars5(c, list, x, y, w, h) {
  const v = list.filter((q) => q.revenue != null).slice(-5), hi = Math.max(...v.map((q) => q.revenue)), s = w / v.length;
  v.forEach((q, i) => { const bh = Math.max(3, (q.revenue / hi) * (h - 66)); c.fillStyle = '#338ced'; c.beginPath(); c.roundRect(x + i * s + s * 0.2, y + h - 34 - bh, s * 0.6, bh, [6, 6, 0, 0]); c.fill(); text(c, fmt.big(q.revenue), x + (i + 0.5) * s, y + h - 44 - bh, { size: 20, w: 600, align: 'center' }); text(c, q.y, x + (i + 0.5) * s, y + h - 6, { size: 18, color: C.ink3, align: 'center' }); });
}

export async function drawCard(canvas, d, kind) {
  const g = d[kind], q = d.quote, f = d.fundamentals, sym = d.symbol, hue = TONE[g.grade[0]] || C.ink3;
  const [img, hist] = await Promise.all([loadLogo(), loadBars(sym, '1d'), ...['500 20px Archivo', '800 20px Archivo', '600 20px "JetBrains Mono"'].map((x) => document.fonts.load(x))]);
  canvas.width = W * SCALE; canvas.height = H * SCALE; const c = canvas.getContext('2d'); c.scale(SCALE, SCALE);
  const cx = 292, cy = 420;
  c.fillStyle = C.bg; c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 900); glow.addColorStop(0, rgba(hue, 0.2)); glow.addColorStop(0.35, rgba(hue, 0.07)); glow.addColorStop(1, rgba(hue, 0)); c.fillStyle = glow; c.fillRect(0, 0, W, H);
  for (let r = 260, i = 0; r < 1500; r += 74, i++) { c.strokeStyle = rgba(hue, Math.max(0.012, 0.085 - i * 0.007)); c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke(); }
  if (img) c.drawImage(img, 56, 36, 94, 77);
  text(c, 'VaultScope', 164, 86, { size: 34, w: 780, wide: true });
  text(c, `Prices as of ${new Date((q?.t || hist.at(-1).t) * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })}`, 1540, 80, { size: 21, color: C.ink3, align: 'right' });
  dial(c, cx, cy, 208, g.grade, g.score);
  text(c, NAMES[kind], cx, 690, { size: 30, w: 700, align: 'center' });
  text(c, kind === 'long' ? 'Growth, quality, value, entry' : g.setup.name, cx, 728, { size: 23, color: C.ink2, align: 'center', max: 420 });

  const L = 580, R = 1540, price = q?.price ?? d.t.price;
  const pw = text(c, fmt.usd(price), R, 196, { size: 56, w: 700, mono: true, align: 'right' });
  if (q) text(c, `${fmt.pct(q.pct)} on the day`, R, 236, { size: 23, w: 600, color: q.pct >= 0 ? '#4fdc69' : '#ff8582', align: 'right' });
  text(c, sym, L, 196, { size: 84, w: 800, wide: true, max: R - L - pw - 40 });
  text(c, f?.name || sym, L, 236, { size: 25, color: C.ink2, max: 620 });
  c.fillStyle = C.panel; c.strokeStyle = C.line; c.lineWidth = 1.5; c.beginPath(); c.roundRect(L, 268, R - L, 296, 18); c.fill(); c.stroke();
  const years = kind === 'long' ? (f?.annual || []).filter((a) => a.revenue != null) : [];
  if (years.length > 1) { text(c, 'Revenue by fiscal year', L + 26, 304, { size: 19, color: C.ink3 }); bars5(c, years, L + 20, 318, R - L - 40, 232); }
  else { const a = text(c, 'Price, 1 year', L + 26, 304, { size: 19, color: C.ink3 }); c.fillStyle = '#ff9a2e'; c.fillRect(L + 52 + a, 296, 22, 3); text(c, '200-day average', L + 82 + a, 304, { size: 19, color: C.ink3 }); priceChart(c, hist, L + 26, 326, R - L - 52, 212); }

  const rated = g.criteria.filter((x) => x.points != null), good = rated.filter((x) => x.points / x.max >= 0.6).sort((a, b) => b.points - a.points).slice(0, 3), bad = rated.filter((x) => x.points === 0).sort((a, b) => b.max - a.max).slice(0, 4 - good.length);
  [...good.map((x) => [x, true]), ...bad.map((x) => [x, false])].forEach(([x, yes], i) => {
    const y = 612 + i * 44, w = 34 + L; c.strokeStyle = yes ? '#4fdc69' : '#ff8582'; c.lineWidth = 3.5; c.lineCap = 'round'; c.beginPath();
    if (yes) { c.moveTo(L + 2, y - 8); c.lineTo(L + 8, y - 1); c.lineTo(L + 20, y - 16); } else { c.moveTo(L + 4, y - 15); c.lineTo(L + 17, y - 2); c.moveTo(L + 17, y - 15); c.lineTo(L + 4, y - 2); } c.stroke();
    const lw = text(c, x.label, w, y, { size: 23, w: 650, max: 470 }); text(c, x.detail, w + lw + 16, y, { size: 21, color: C.ink2, max: R - w - lw - 16 });
  });
  c.fillStyle = C.line; c.fillRect(60, 806, W - 120, 1.5);
  text(c, 'A screening grade from preset rules. Not a recommendation to buy or sell.', 60, 852, { size: 21, color: C.ink3 });
  text(c, d.demo ? 'Simulated data' : location.host.startsWith('localhost') ? '' : location.host, R, 852, { size: 21, w: 600, color: C.ink2, align: 'right' });
}
const caption = (d, kind) => `$${d.symbol}: ${NAMES[kind].toLowerCase()} ${d[kind].grade} (${d[kind].score}/100) on VaultScope.${kind === 'long' ? '' : `\n${d[kind].setup.name}.`} ${fmt.usd(d.quote?.price ?? d.t.price)}, ${Math.abs(d.t.drawdown).toFixed(0)}% below its all-time high.\n\nA screening grade from preset rules. Not advice.`;

export function shareDialog(d, kind = 'swing') {
  const kinds = [['swing', 'Swing'], ['short', 'Short'], ['long', 'Long-term']].filter(([k]) => d[k]?.score != null); if (!kinds.some(([k]) => k === kind)) kind = kinds[0][0];
  modal(`Share ${d.symbol}`, html`<div class="pad stack"><div class="acts">${seg('ck', kinds, kind)}</div><canvas data-cv role="img" aria-label="Share card for ${d.symbol}" style="width:100%;aspect-ratio:16/9;border-radius:10px;background:#050b08"></canvas><label class="f">Post text<textarea data-cap rows="5"></textarea></label><div class="acts"><button class="btn pri" data-img>Copy image</button><button class="btn" data-dl>Download</button><button class="btn" data-x>Post on X</button><button class="btn" data-tx>Copy text</button></div><p class="mut sml">X cannot attach the picture for you. Copy or download it, then add it to the post.</p></div>`, (el) => {
    const cv = $('canvas', el), cap = $('[data-cap]', el), draw = () => { cap.value = caption(d, kind); drawCard(cv, d, kind).catch((e) => toast(`Could not draw the card. ${e.message}`, true)); }, blob = () => new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('empty image'))), 'image/png'));
    draw(); onSeg(el, 'ck', (v) => { kind = v; draw(); });
    on(el, 'click', '[data-img]', async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); toast('Image copied'); } catch { toast('This browser cannot copy images. Use Download instead.', true); } });
    on(el, 'click', '[data-dl]', async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(await blob()); a.download = `${d.symbol}-${kind}-vaultscope.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
    on(el, 'click', '[data-x]', () => window.open(`https://x.com/intent/post?text=${encodeURIComponent(cap.value)}`, '_blank', 'noopener'));
    on(el, 'click', '[data-tx]', () => navigator.clipboard.writeText(cap.value).then(() => toast('Text copied'), () => toast('This browser blocked copying', true)));
  }).classList.add('wide');
}
