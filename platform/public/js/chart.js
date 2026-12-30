import { createChart, CandlestickSeries, LineSeries, AreaSeries, HistogramSeries, createSeriesMarkers, CrosshairMode, LineStyle } from '/vendor/lightweight-charts.js';
import { sma, rsi, macd, bollinger, bullishDivergences, supportZones, macroFib, resample } from '/shared/ta.js';
import { $, $$, api, css, fmt, html, icon, live, on, onSeg, seg, set, store, uid } from './core.js';

const cache = new Map();
/** Candles for a symbol and timeframe; shared by every chart on the page for a minute. */
export function loadBars(symbol, tf) {
  const k = `${symbol}|${tf}`, hit = cache.get(k);
  if (hit && Date.now() - hit.at < 60e3) return hit.p;
  const p = api(`/history/${encodeURIComponent(symbol)}?tf=${tf}`).then((d) => d.t.map((t, i) => ({ t, o: d.o[i], h: d.h[i], l: d.l[i], c: d.c[i], v: d.v[i] })));
  p.catch(() => cache.delete(k));
  cache.set(k, { at: Date.now(), p });
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return p;
}
export const TFS = [['5m', '5m'], ['15m', '15m'], ['1h', '1H'], ['1d', 'D'], ['1wk', 'W'], ['1mo', 'M']];
export const TF_NAME = { '1m': '1 minute', '5m': '5 minute', '15m': '15 minute', '1h': 'Hourly', '1d': 'Daily', '1wk': 'Weekly', '1mo': 'Monthly' };
const INTRADAY = new Set(['1m', '5m', '15m', '1h']);
const theme = () => ({
  layout: { background: { type: 'solid', color: css('--surface') }, textColor: css('--muted'), fontFamily: 'Archivo, system-ui, sans-serif', fontSize: 11.5, panes: { separatorColor: css('--line'), separatorHoverColor: css('--hover') }, attributionLogo: true },
  grid: { vertLines: { color: css('--line') + '80' }, horzLines: { color: css('--line') + '80' } }, rightPriceScale: { borderColor: css('--line') }, timeScale: { borderColor: css('--line'), minBarSpacing: 0.05 },
  crosshair: { mode: CrosshairMode.Normal, vertLine: { color: css('--faint'), labelBackgroundColor: css('--line2') }, horzLine: { color: css('--faint'), labelBackgroundColor: css('--line2') } },
});
const TOOLS = [['cursor', 'cursor', 'Move'], ['trend', 'trend', 'Trend line'], ['ray', 'ray', 'Ray'], ['hline', 'hline', 'Horizontal line'], ['rect', 'rect', 'Zone'], ['fib', 'fib', 'Fib retracement'], ['erase', 'eraser', 'Erase a drawing'], ['clear', 'trash', 'Clear all drawings']];
const LAYERS = [['ma20', 'MA 20'], ['ma50', 'MA 50'], ['ma200', 'MA 200'], ['bb', 'Bollinger Bands'], ['vol', 'Volume'], ['rsi', 'RSI 14'], ['macd', 'MACD'], ['fib', 'Macro Fibonacci'], ['zones', 'Macro support zones'], ['div', 'Bullish divergences'], ['log', 'Log scale']];
const FIBS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 0.886, 1];
const esc2 = (s) => String(s).replace(/[<&]/g, '');

export class VaultChart {
  /**
   * opts.compact    no toolbar or drawings (small multiples)
   * opts.layers     fixed layer settings instead of the user's saved ones
   * opts.markers    [{ t, side: 'buy'|'sell', text }]
   * opts.manual     data supplied through setData() (replay)
   */
  constructor(el, { symbol, tf = '1d', compact = false, layers = null, markers = [], manual = false, range = null, onSymbol } = {}) {
    Object.assign(this, { el, symbol, tf, compact, fixed: layers, markers, manual, range, onSymbol, tool: 'cursor', bars: [], weekly: null, dead: false, draft: null });
    el.classList.add('vc');
    set(el, html`${compact ? '' : html`<div class="vc-bar">${manual ? '' : seg('tf', TFS, tf)}<div class="rel"><button class="btn sm" data-ind aria-expanded="false">${icon('layers')}Indicators</button></div><span style="flex:1"></span><button class="ib sm" data-shot title="Save chart image" aria-label="Save chart image">${icon('cam')}</button><button class="ib sm" data-full title="Full screen" aria-label="Full screen">${icon('max')}</button></div>`}
      <div class="vc-body">${compact ? '' : html`<div class="vc-tools">${TOOLS.map(([k, i, t]) => html`<button class="ib sm ${k === 'cursor' ? 'on' : ''}" data-tool="${k}" title="${t}" aria-label="${t}">${icon(i)}</button>`)}</div>`}<div class="vc-wrap"><div class="vc-c"></div><svg class="ov"></svg><div class="vc-leg"></div></div></div>`);
    this.wrap = $('.vc-wrap', el); this.ov = $('svg.ov', el); this.leg = $('.vc-leg', el);
    this.chart = createChart($('.vc-c', el), { autoSize: true, ...theme(), handleScroll: !compact, handleScale: !compact });
    this.chart.subscribeCrosshairMove((p) => this.legend(p));
    if (!compact) this.bindUi();
    this.onTheme = () => { this.chart.applyOptions(theme()); this.draw(); };
    addEventListener('themechange', this.onTheme);
    const loop = () => { if (this.dead) return; this.overlay(); this.raf = requestAnimationFrame(loop); };
    loop();
    if (!manual) this.load();
  }
  get layers() { return this.fixed || store.get('chart'); }

  bindUi() {
    onSeg(this.el, 'tf', (v) => this.setTf(v));
    on(this.el, 'click', '[data-ind]', (b, e) => {
      e.stopPropagation(); const box = b.parentElement, old = $('.pop', box);
      if (old) return this.closePop();
      const p = document.createElement('div'); p.className = 'pop'; p.style.cssText = 'left:0;right:auto';
      set(p, LAYERS.map(([k, l]) => html`<label class="chk"><input type="checkbox" data-l="${k}">${l}</label>`));
      $$('input', p).forEach((i) => { i.checked = this.layers[i.dataset.l]; });
      p.addEventListener('change', (ev) => { const k = ev.target.dataset.l; if (this.fixed) this.fixed[k] = ev.target.checked; else store.update('chart', (c) => { c[k] = ev.target.checked; }); this.draw(); });
      box.append(p); b.setAttribute('aria-expanded', 'true');
    });
    this.outside = (e) => { if (!e.target.closest?.('.vc-bar .rel')) this.closePop(); };
    document.addEventListener('click', this.outside);
    on(this.el, 'click', '[data-full]', () => (document.fullscreenElement ? document.exitFullscreen() : this.el.requestFullscreen?.()));
    on(this.el, 'click', '[data-shot]', () => { const a = document.createElement('a'); a.href = this.chart.takeScreenshot().toDataURL('image/png'); a.download = `${this.symbol || 'chart'}-${this.tf}.png`; a.click(); });
    on(this.el, 'click', '[data-tool]', (b) => { if (b.dataset.tool === 'clear') { this.saveDrawings([]); return this.setTool('cursor'); } this.setTool(b.dataset.tool); });
    // Two clicks place a drawing (one for a horizontal line).
    this.ov.addEventListener('pointerdown', (e) => {
      const p = this.at(e);
      if (this.tool === 'erase') { const id = e.target.closest?.('[data-d]')?.dataset.d; if (id) this.saveDrawings(this.drawings().filter((d) => d.id !== id)); return; }
      if (!p) return;
      if (this.tool === 'hline') { this.saveDrawings([...this.drawings(), { id: uid(), k: 'hline', a: p }]); return this.setTool('cursor'); }
      if (!this.draft) this.draft = { id: 'draft', k: this.tool, a: p, b: p };
      else { const d = { ...this.draft, id: uid(), b: p }; this.draft = null; this.saveDrawings([...this.drawings(), d]); this.setTool('cursor'); }
    });
    this.ov.addEventListener('pointermove', (e) => { if (this.draft) { const p = this.at(e); if (p) { this.draft.b = p; this.sig = ''; } } });
    this.esc = (e) => { if (e.key === 'Escape' && (this.draft || this.tool !== 'cursor')) { this.draft = null; this.setTool('cursor'); } };
    addEventListener('keydown', this.esc);
  }
  closePop() { $('.vc-bar .pop', this.el)?.remove(); $('[data-ind]', this.el)?.setAttribute('aria-expanded', 'false'); }
  setTool(t) { this.tool = t; if (t === 'cursor') this.draft = null; $$('[data-tool]', this.el).forEach((b) => b.classList.toggle('on', b.dataset.tool === t)); this.ov.classList.toggle('act', t !== 'cursor'); this.ov.classList.toggle('del', t === 'erase'); this.sig = ''; }
  drawings() { return (!this.compact && this.symbol && store.get('drawings')[this.symbol]) || []; }
  saveDrawings(list) { if (!this.symbol) return; store.update('drawings', (d) => { if (list.length) d[this.symbol] = list; else delete d[this.symbol]; }); this.sig = ''; }
  at(e) {
    const r = this.wrap.getBoundingClientRect(), l = this.chart.timeScale().coordinateToLogical(e.clientX - r.left), p = this.main?.coordinateToPrice(e.clientY - r.top);
    if (l == null || p == null) return null;
    return { t: this.tAt(l), p };
  }
  step() { const b = this.bars; return b.length > 1 ? (b.at(-1).t - b[0].t) / (b.length - 1) : 86400; }
  tAt(l) { const b = this.bars, i = Math.round(l); return i < 0 ? b[0].t + i * this.step() : i >= b.length ? b.at(-1).t + (i - b.length + 1) * this.step() : b[i].t; }
  /** Time to x. Works for times between bars, so drawings survive a timeframe change. */
  x(t) {
    const b = this.bars; let lo = 0, hi = b.length - 1;
    if (t <= b[0].t) return this.chart.timeScale().logicalToCoordinate((t - b[0].t) / this.step());
    if (t >= b[hi].t) return this.chart.timeScale().logicalToCoordinate(hi + (t - b[hi].t) / this.step());
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].t <= t) lo = m; else hi = m; }
    return this.chart.timeScale().logicalToCoordinate(t === b[lo].t ? lo : t === b[hi].t ? hi : lo + (t - b[lo].t) / (b[hi].t - b[lo].t));
  }

  message(m) { $('.vc-msg', this.wrap)?.remove(); if (m) { const d = document.createElement('div'); d.className = 'vc-msg'; d.textContent = m; this.wrap.append(d); } }
  async load() {
    const n = (this.seq = (this.seq || 0) + 1);
    this.message('Loading chart…');
    try {
      const [bars, weekly] = await Promise.all([loadBars(this.symbol, this.tf), this.tf === '1wk' ? null : loadBars(this.symbol, '1wk').catch(() => null)]);
      if (this.dead || n !== this.seq) return;
      if (!bars.length) return this.message(`No ${TF_NAME[this.tf].toLowerCase()} data for ${this.symbol}`);
      this.message(''); this.bars = bars.map((b) => ({ ...b })); this.weekly = weekly || bars;
      this.draw(true);
      this.unsub?.();
      this.unsub = live.sub([this.symbol], ([q]) => this.tick(q));
    } catch (e) { if (!this.dead && n === this.seq) this.message(e.message); }
  }
  setTf(tf) { this.tf = tf; $$('[data-seg=tf] button', this.el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === tf))); return this.load(); }
  setSymbol(s) { this.symbol = s; this.sig = ''; return this.load(); }
  setData(bars, { fit = false, symbol } = {}) { if (symbol) this.symbol = symbol; this.bars = bars; this.weekly = resample(bars, '1wk'); this.draw(fit); }
  tick(q) {
    const b = this.bars.at(-1); if (!b || !q?.price || this.dead) return;
    // Daily and longer bars absorb the live price; intraday bars roll when their interval elapses.
    if (INTRADAY.has(this.tf)) { const s = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 }[this.tf]; if (q.state !== 'REGULAR') return; if (q.t >= b.t + s) { this.bars.push({ t: b.t + Math.floor((q.t - b.t) / s) * s, o: q.price, h: q.price, l: q.price, c: q.price, v: 0 }); return this.draw(); } }
    b.c = q.price; b.h = Math.max(b.h, q.price); b.l = Math.min(b.l, q.price);
    this.main?.update({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c });
    const cl = this.bars.map((x) => x.c), L = this.lines || {};
    for (const [k, n] of [['ma20', 20], ['ma50', 50], ['ma200', 200]]) if (L[k] && cl.length >= n) L[k].update({ time: b.t, value: cl.slice(-n).reduce((a, x) => a + x, 0) / n });
    if (L.rsi) { const r = rsi(cl.slice(-400)).at(-1); if (r != null) L.rsi.update({ time: b.t, value: r }); }
    this.legend();
  }

  draw(fit = false) {
    if (this.dead || !this.bars.length) return;
    const { chart, bars } = this, o = this.layers, cl = bars.map((b) => b.c), up = css('--up'), down = css('--down');
    const keep = fit ? null : chart.timeScale().getVisibleLogicalRange();
    for (const s of this.series || []) chart.removeSeries(s);
    while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);
    this.series = []; this.lines = {}; this.vals = {};
    const add = (type, opts, pane = 0) => { const s = chart.addSeries(type, { priceLineVisible: false, lastValueVisible: false, ...opts }, pane); this.series.push(s); return s; };
    const line = (key, vals, color, pane = 0, opts = {}) => { const s = add(LineSeries, { color, lineWidth: 2, crosshairMarkerVisible: false, ...opts }, pane); s.setData(bars.flatMap((b, i) => (vals[i] == null ? [] : [{ time: b.t, value: vals[i] }]))); this.lines[key] = s; this.vals[key] = { v: vals, color }; return s; };
    const dp = cl.at(-1) < 1 ? 4 : 2;
    this.main = add(CandlestickSeries, { upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down, lastValueVisible: true, priceLineVisible: true, priceFormat: { type: 'price', precision: dp, minMove: 10 ** -dp } });
    this.main.setData(bars.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c })));
    if (o.vol) { const v = add(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' } }); v.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } }); v.setData(bars.map((b) => ({ time: b.t, value: b.v, color: (b.c >= b.o ? up : down) + '55' }))); }
    if (o.ma20) line('ma20', sma(cl, 20), css('--s3'));
    if (o.ma50) line('ma50', sma(cl, 50), css('--s1'));
    if (o.ma200) line('ma200', sma(cl, 200), css('--s2'));
    if (o.bb) { const b = bollinger(cl); line('bbU', b.upper, css('--s7'), 0, { lineWidth: 1 }); line('bbL', b.lower, css('--s7'), 0, { lineWidth: 1 }); }
    let pane = 0; const R = rsi(cl); this.rsiArr = R;
    if (o.rsi) { pane++; const s = line('rsi', R, css('--s1'), pane, { lastValueVisible: true, priceFormat: { type: 'custom', formatter: (v) => v.toFixed(0) }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 10, maxValue: 90 } }) }); for (const [p, c] of [[70, css('--faint')], [35, css('--warn')], [30, css('--down')]]) s.createPriceLine({ price: p, color: c, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' }); this.rsiSeries = s; } else this.rsiSeries = null;
    if (o.macd) { pane++; const m = macd(cl), hs = add(HistogramSeries, {}, pane); hs.setData(bars.flatMap((b, i) => (m.hist[i] == null ? [] : [{ time: b.t, value: m.hist[i], color: (m.hist[i] >= 0 ? up : down) + '88' }]))); line('macd', m.line, css('--s1'), pane); line('signal', m.signal, css('--s2'), pane); }
    chart.panes().forEach((p, i) => p.setStretchFactor(i ? (this.compact ? 0.42 : 0.26) : 1));
    chart.priceScale('right').applyOptions({ mode: o.log ? 1 : 0, scaleMargins: { top: this.compact ? 0.2 : 0.09, bottom: o.vol ? 0.18 : 0.06 } });
    chart.timeScale().applyOptions({ timeVisible: INTRADAY.has(this.tf), rightOffset: this.compact ? 3 : 8 });
    if (this.markers.length) {
      const near = (t) => { let k = 0; for (let i = 0; i < bars.length && bars[i].t <= t; i++) k = i; return bars[k].t; };
      createSeriesMarkers(this.main, this.markers.filter((m) => m.t >= bars[0].t && m.t <= bars.at(-1).t + this.step()).map((m) => ({ time: near(m.t), position: m.side === 'buy' ? 'belowBar' : 'aboveBar', color: m.side === 'buy' ? up : down, shape: m.side === 'buy' ? 'arrowUp' : 'arrowDown', text: m.text || '' })).sort((a, b) => a.time - b.time));
    }
    const n = bars.length;
    this.macro = !INTRADAY.has(this.tf) && this.weekly?.length > 60 ? { fib: o.fib ? macroFib(this.weekly) : null, zones: o.zones ? supportZones(this.weekly).filter((z) => z.touches >= 3).sort((a, b) => Math.abs(a.mid - cl[n - 1]) - Math.abs(b.mid - cl[n - 1])).slice(0, 4) : [] } : { fib: null, zones: [] };
    this.divs = [];
    // Several lows can diverge from the same starting low; draw only the latest of each overlapping group.
    if (o.div) for (const d of bullishDivergences(bars, R)) { if (this.divs.at(-1)?.i2 > d.i1) this.divs.pop(); this.divs.push(d); }
    this.divs = this.divs.slice(-10);
    if (keep) chart.timeScale().setVisibleLogicalRange(keep);
    else if (this.range) { const i = bars.findIndex((b) => b.t >= this.range[0]), j = bars.findIndex((b) => b.t >= this.range[1]); chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, i), to: (j < 0 ? n : j) + 2 }); }
    else chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, n - ({ '1d': 300, '1wk': 260, '1mo': 150 }[this.tf] || 200) * (this.compact ? 0.6 : 1)), to: n + (this.compact ? 3 : 8) });
    this.sig = ''; this.legend();
  }

  legend(p) {
    const n = this.bars.length; if (!n) return;
    const i = p?.logical != null && p.logical >= 0 && p.logical < n ? Math.round(p.logical) : n - 1, b = this.bars[i], prev = this.bars[i - 1]?.c, c = prev ? (b.c / prev - 1) * 100 : 0, cls = c >= 0 ? 'up' : 'down';
    const names = { ma20: 'MA 20', ma50: 'MA 50', ma200: 'MA 200', rsi: 'RSI', macd: 'MACD' };
    set(this.leg, html`${this.compact ? html`<b>${TF_NAME[this.tf]}</b>` : html`<b>${this.symbol || ''}</b>`}${this.compact ? '' : html`<span>O <b>${fmt.px(b.o)}</b> H <b>${fmt.px(b.h)}</b> L <b>${fmt.px(b.l)}</b> C <b>${fmt.px(b.c)}</b></span>`}<span class="${cls}">${fmt.pct(c)}</span>${Object.entries(names).filter(([k]) => this.vals[k]?.v[i] != null && (!this.compact || ['ma200', 'rsi'].includes(k))).map(([k, l]) => html`<span><i style="background:${this.vals[k].color}"></i>${l} <b>${fmt.num(this.vals[k].v[i], k === 'rsi' ? 1 : 2)}</b></span>`)}${this.compact && this.layers.ma200 && this.vals.ma200?.v[i] == null ? html`<span>MA 200 needs 200 bars</span>` : ''}`);
  }

  /** SVG layer redrawn whenever the visible window, price scale, size or drawings change. */
  overlay() {
    if (!this.main || !this.bars.length) return;
    const ts = this.chart.timeScale(), r = ts.getVisibleLogicalRange(), y = (p) => this.main.priceToCoordinate(p), last = this.bars.at(-1).c, W = ts.width(), H = this.chart.panes()[0].getHeight();
    const sig = `${r?.from}|${r?.to}|${y(last)}|${y(last * 0.8)}|${W}|${H}|${this.bars.length}|${this.tool}`;
    if (sig === this.sig) return; this.sig = sig;
    const total = this.wrap.clientHeight, pal = { fib: css('--warn'), zone: css('--s1'), div: css('--up'), draw: css('--s7'), text: css('--muted') };
    this.ov.setAttribute('width', W); this.ov.setAttribute('height', total);
    let s = `<defs><clipPath id="c${this.id ??= uid().slice(0, 8)}"><rect width="${W}" height="${H}"/></clipPath></defs><g clip-path="url(#c${this.id})">`;
    const L = (x1, y1, x2, y2, c, x = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" ${x}/>`, T = (x, yy, t, c, a = 'end') => `<text x="${x}" y="${yy}" fill="${c}" font-size="11" text-anchor="${a}">${esc2(t)}</text>`;
    const zoneY = [], room = (list, v) => !list.some((u) => Math.abs(u - v) < 13) && list.push(v), topPad = this.compact ? 0 : 34;
    for (const z of this.macro.zones) { const a = y(z.high), b = y(z.low); if (a == null || b == null) continue; const h = Math.max(3, b - a); s += `<rect x="0" y="${a}" width="${W}" height="${h}" fill="${pal.zone}" fill-opacity=".11"/>`; if (!this.compact && a > topPad && Math.abs(a - 4 - y(last)) > 10 && room(zoneY, a)) s += T(W - 8, a - 4, `${z.touches} touches`, pal.text); }
    const f = this.macro.fib;
    if (f) { const used = []; for (const l of f.levels) { const yy = y(l.price); if (yy == null || yy < 0 || yy > H) continue; s += L(0, yy, W, yy, pal.fib, 'stroke-opacity=".6" stroke-dasharray="4 4"'); if (yy > topPad && !used.some((u) => Math.abs(u - yy) < 12)) { s += T(8, yy - 3, this.compact ? l.r : `Fib ${l.r}, ${fmt.px(l.price)}`, pal.fib, 'start'); used.push(yy); } } }
    for (const d of this.divs) { const x1 = this.x(d.t1), x2 = this.x(d.t2), a = y(d.p1), b = y(d.p2); if (x2 < 0 || x1 > W || a == null || b == null) continue; s += L(x1, a + 5, x2, b + 5, pal.div, 'stroke-width="2"') + (this.compact ? '' : (x2 + 50 > W ? T(W - 4, b + 20, 'Bull div', pal.div) : T(x2 + 4, b + 18, 'Bull div', pal.div, 'start'))); }
    for (const d of [...this.drawings(), ...(this.draft ? [this.draft] : [])]) {
      const ya = y(d.a.p), xa = this.x(d.a.t); if (ya == null) continue; let g = '';
      const w = 'stroke-width="1.8"', hit = (x1, y1, x2, y2) => L(x1, y1, x2, y2, 'transparent', 'stroke-width="14"');
      if (d.k === 'hline') g = L(0, ya, W, ya, pal.draw, w) + hit(0, ya, W, ya) + T(8, ya - 5, fmt.px(d.a.p), pal.draw, 'start');
      else {
        const yb = y(d.b.p), xb = this.x(d.b.t); if (yb == null) continue;
        if (d.k === 'trend') g = L(xa, ya, xb, yb, pal.draw, w) + hit(xa, ya, xb, yb);
        else if (d.k === 'ray') { const k = xb === xa ? 0 : (yb - ya) / (xb - xa), ex = xb >= xa ? W : 0, ey = ya + k * (ex - xa); g = L(xa, ya, ex, ey, pal.draw, w) + hit(xa, ya, ex, ey); }
        else if (d.k === 'rect') g = `<rect x="${Math.min(xa, xb)}" y="${Math.min(ya, yb)}" width="${Math.abs(xb - xa)}" height="${Math.abs(yb - ya)}" fill="${pal.draw}" fill-opacity=".13" stroke="${pal.draw}"/>`;
        else if (d.k === 'fib') { const x0 = Math.min(xa, xb); g = L(xa, ya, xb, yb, pal.draw, 'stroke-dasharray="3 4"'); for (const q of FIBS) { const pr = d.b.p + (d.a.p - d.b.p) * q, yy = y(pr); if (yy != null) g += L(x0, yy, W, yy, pal.draw, 'stroke-opacity=".75"') + hit(x0, yy, W, yy) + T(x0 + 4, yy - 3, `${q}  ${fmt.px(pr)}`, pal.draw, 'start'); } }
      }
      s += `<g data-d="${esc2(d.id)}">${g}</g>`;
    }
    s += '</g>';
    if (this.rsiSeries) for (const d of this.divs) { const x1 = this.x(d.t1), x2 = this.x(d.t2), a = this.rsiSeries.priceToCoordinate(d.r1), b = this.rsiSeries.priceToCoordinate(d.r2); if (x2 < 0 || x1 > W || a == null || b == null) continue; s += L(x1, H + a + 1, x2, H + b + 1, pal.div, 'stroke-width="2"'); }
    this.ov.innerHTML = s;
  }
  destroy() { this.dead = true; cancelAnimationFrame(this.raf); this.unsub?.(); removeEventListener('themechange', this.onTheme); if (this.outside) document.removeEventListener('click', this.outside); if (this.esc) removeEventListener('keydown', this.esc); this.chart.remove(); }
}

/** Equity-style line chart. series: [{ name, color, data: [{ t, v }], area }], t is unix seconds or YYYY-MM-DD. */
export function lineChart(el, series, { height = 280, money = true } = {}) {
  el.classList.add('vc'); set(el, html`<div class="vc-wrap" style="height:${height}px;flex:none"><div class="vc-c"></div><div class="vc-leg"></div></div>`);
  const f = money ? (v) => fmt.usd(v, 0) : (v) => fmt.num(v, 1), chart = createChart($('.vc-c', el), { autoSize: true, ...theme(), localization: { priceFormatter: f }, handleScale: false, handleScroll: false });
  const ss = series.map((s) => { const c = css(s.color), x = chart.addSeries(s.area ? AreaSeries : LineSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: series.length === 1, ...(s.area ? { lineColor: c, topColor: c + '40', bottomColor: c + '05' } : { color: c }) }); x.setData(s.data.map((d) => ({ time: d.t, value: d.v }))); return x; });
  const leg = (p) => set($('.vc-leg', el), html`${p?.time ? html`<span>${fmt.date(p.time)}</span>` : ''}${series.map((s, i) => html`<span><i style="background:var(${s.color})"></i>${s.name} <b>${f(p?.seriesData?.get(ss[i])?.value ?? s.data.at(-1)?.v)}</b></span>`)}`);
  chart.subscribeCrosshairMove(leg); leg(); chart.timeScale().fitContent();
  const th = () => chart.applyOptions(theme()); addEventListener('themechange', th);
  return { destroy() { removeEventListener('themechange', th); chart.remove(); } };
}
