// Market map, earnings and economic calendar, side-by-side comparison.
import { $, $$, api, chg, empty, fmt, grade, html, icon, lastWatchlist, lc, legal, lp, on, onSeg, raw, seg, set, store, symbolBox, symbolSearch, toast, tone } from '../core.js';
import { lineChart, loadBars } from '../chart.js';
import { quickView, scanNote } from './research.js';
import { squarify } from '/shared/treemap.js';

const mine = () => new Set([...lastWatchlist().symbols, ...store.get('portfolio').holdings.map((h) => h.symbol)]);

// ---- market map ----
const SPAN = { pct: [3, 'Today'], m1: [12, '1 month'], y1: [50, '1 year'], dd: [60, 'From high'] };
export async function map(root) {
  let k = 'pct', idx = 'sp', data = await api('/scan'), boxes = [];
  set(root, html`<div class="head"><div><h1>Market map</h1><p>Every large company at once. Bigger boxes are bigger companies, and stronger colour means a bigger move.</p></div><div class="acts">${scanNote(data.scan)}</div></div>
    <div class="card"><div class="tools">${seg('mk', Object.entries(SPAN).map(([v, [, l]]) => [v, l]), k)}${seg('mi', [['sp', 'S&P 500'], ['ndx', 'Nasdaq 100'], ['all', 'All $20B+'], ['mine', 'My stocks']], idx)}<span style="flex:1"></span><span class="mapkey" data-key></span></div><div class="map" data-m></div></div><div class="maptip" hidden></div>${legal}`);
  const el = $('[data-m]', root), tip = $('.maptip', root);
  const shade = (v) => { if (v == null) return 'var(--raised)'; const s = Math.min(1, Math.abs(v) / SPAN[k][0]); return `color-mix(in srgb, var(--${v >= 0 ? 'up' : 'down'}) ${Math.round(8 + s * 42)}%, var(--surface))`; };
  const draw = () => {
    const own = mine(), W = el.clientWidth, H = el.clientHeight, list = data.rows.filter((r) => r.cap && (idx === 'all' || (idx === 'mine' ? own.has(r.s) : r[idx])));
    $('[data-key]', root).innerHTML = k === 'dd' ? `<i style="background:${shade(-60)}"></i>-60%<i style="background:${shade(-5)}"></i>At high` : `<i style="background:${shade(-SPAN[k][0])}"></i>-${SPAN[k][0]}%<i style="background:${shade(0)}"></i>0<i style="background:${shade(SPAN[k][0])}"></i>+${SPAN[k][0]}%`;
    if (!list.length) { boxes = []; return set(el, empty(data.scan.running ? 'First scan in progress' : 'Nothing to show', idx === 'mine' ? 'Add stocks to your watchlist or portfolio to see them here.' : 'Companies appear as they are graded.')); }
    const secs = new Map(); for (const r of list) { const n = r.sec || 'Other'; if (!secs.has(n)) secs.set(n, []); secs.get(n).push(r); }
    // On a narrow screen sector headings cost more room than they give back.
    const head = W > 640 && secs.size > 1 ? 18 : 0, groups = squarify([...secs].map(([n, rs]) => ({ n, rs, v: rs.reduce((a, r) => a + r.cap, 0) })).sort((a, b) => b.v - a.v), 0, 0, W, H);
    boxes = groups.flatMap((g) => squarify(g.rs.sort((a, b) => b.cap - a.cap).map((r) => ({ r, v: r.cap })), g.x + 1, g.y + (g.h > 50 ? head : 0) + 1, g.w - 2, g.h - (g.h > 50 ? head : 0) - 2));
    set(el, html`${head ? groups.filter((g) => g.h > 50 && g.w > 50).map((g) => html`<span class="sec" style="left:${g.x + 4}px;top:${g.y}px;width:${g.w - 8}px">${g.n}</span>`) : ''}${boxes.map((b, i) => { const v = b.r[k], f = Math.min(26, b.w / (b.r.s.length * 0.78 + 0.6), b.h / 2.1); return html`<button type="button" data-i="${i}" style="left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${Math.max(0, b.w - 1).toFixed(1)}px;height:${Math.max(0, b.h - 1).toFixed(1)}px;background:${shade(v)};font-size:${f.toFixed(1)}px" aria-label="${b.r.s}, ${fmt.pct(v, 1)}" ${raw(f < 8 ? 'tabindex="-1"' : '')}>${f >= 8 ? html`<b>${b.r.s}</b>${f >= 11 && b.h > 34 ? html`<span>${fmt.pct(v, 1)}</span>` : ''}` : ''}</button>`; })}`);
  };
  const hover = (e) => { const b = e.target.closest?.('[data-i]'), r = b && boxes[b.dataset.i]?.r; tip.hidden = !r; if (!r) return; set(tip, html`<b>${r.s}</b> <span class="mut">${r.n}</span><div>${SPAN[k][1]} ${chg(r[k], 1)}</div><div class="mut">${r.sec}, $${fmt.big(r.cap)}</div><div>Swing ${grade(r.sw)} Long term ${grade(r.lt)}</div>`); tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 12, e.clientX + 14))}px`; tip.style.top = `${e.clientY + 18 + tip.offsetHeight > innerHeight ? e.clientY - tip.offsetHeight - 12 : e.clientY + 18}px`; };
  el.addEventListener('pointermove', hover); el.addEventListener('pointerleave', () => { tip.hidden = true; });
  on(el, 'click', '[data-i]', (b) => { tip.hidden = true; quickView(boxes[b.dataset.i].r.s); });
  onSeg(root, 'mk', (v) => { k = v; draw(); }); onSeg(root, 'mi', (v) => { idx = v; draw(); });
  let w = 0; const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; draw(); } }); ro.observe(el);
  const t = setInterval(async () => { if (document.hidden) return; const d = await api('/scan').catch(() => null); if (d) { data = d; draw(); } }, 30e3);
  return () => { clearInterval(t); ro.disconnect(); };
}

// ---- calendar ----
export async function calendar(root) {
  let week = 0, who = 'big', d, seq = 0;
  set(root, html`<div class="head"><div><h1>Calendar</h1><p data-range>Earnings and US economic releases. All times are New York time.</p></div><div class="acts"><button class="btn" data-go="-1">Previous</button><button class="btn" data-now>This week</button><button class="btn" data-go="1">Next</button></div></div>
    <div class="card" style="margin-bottom:16px"><div class="tools" style="border:0">${seg('cw', [['big', '$20B and up'], ['all', '$2B and up'], ['mine', 'My stocks']], who)}<span class="mut sml">Dates are estimates until a company confirms them.</span></div></div><div data-c><div class="load"></div></div>${legal}`);
  const box = $('[data-c]', root), day = (x) => new Date(x).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const time = (t) => (t ? `${+t.slice(0, 2) % 12 || 12}:${t.slice(3)} ${+t.slice(0, 2) < 12 ? 'AM' : 'PM'}` : 'All day'), eps = (v) => (v == null ? '–' : fmt.usd(v));
  const draw = () => {
    const own = mine();
    set(box, html`${d.failed?.length ? html`<div class="note" style="margin-bottom:16px">${d.failed[0] === 'earnings' ? 'Some earnings dates' : 'Some economic releases'} could not be loaded. Try again shortly.</div>` : ''}<div class="stack">${d.days.map((x) => {
      const e = x.earnings.filter((r) => (who === 'mine' ? own.has(r.s) : who === 'all' || r.cap >= 20e9)), ev = x.events, key = ev.filter((z) => z.major), rest = ev.filter((z) => !z.major), now = x.d === d.today;
      const evRow = (z) => html`<tr><td class="mut">${time(z.time)}</td><td class="${z.major ? 'b' : ''}" style="white-space:normal">${z.n}</td><td class="r">${z.actual ? html`<b>${z.actual}</b>` : html`<span class="fnt">–</span>`}</td><td class="r mut">${z.est || '–'}</td><td class="r mut">${z.prev || '–'}</td></tr>`, evHead = raw('<thead><tr><th>Time</th><th>Release</th><th class="r">Actual</th><th class="r">Expected</th><th class="r">Before</th></tr></thead>');
      return html`<section class="card"><div class="ch"><h2>${day(x.d)}</h2>${now ? html`<span class="tag good">Today</span>` : ''}</div><div class="grid g2" style="gap:0"><div>${e.length ? html`<div class="tw"><table><thead><tr><th>Earnings</th><th>When</th><th class="r">EPS expected</th><th class="r">Year ago</th><th>Long-term</th></tr></thead><tbody>${e.slice(0, 40).map((r) => html`<tr data-s="${r.s}" tabindex="0" style="cursor:pointer"><td><span class="tk"><b class="${own.has(r.s) ? 'up' : ''}">${r.s}</b><span>${r.n}</span></span></td><td class="mut">${r.when || 'Not given'}</td><td class="r">${eps(r.eps)}</td><td class="r mut">${eps(r.last)}</td><td>${r.lt ? grade(r.lt) : html`<span class="fnt">–</span>`}</td></tr>`)}</tbody></table></div>${e.length > 40 ? html`<p class="mut sml pad">And ${e.length - 40} smaller companies.</p>` : ''}` : html`<p class="mut pad">${who === 'mine' ? 'None of your stocks report.' : 'No large companies report.'}</p>`}</div>
        <div class="calev">${key.length ? html`<div class="tw"><table>${evHead}<tbody>${key.map(evRow)}</tbody></table></div>` : html`<p class="mut pad">No major economic releases.</p>`}${rest.length ? html`<details><summary>${rest.length} smaller release${rest.length === 1 ? '' : 's'}</summary><div class="tw"><table>${evHead}<tbody>${rest.map(evRow)}</tbody></table></div></details>` : ''}</div></div></section>`; })}</div>`);
  };
  const load = async () => { const n = ++seq; set(box, html`<div class="load"></div>`); $$('[data-go]', root).forEach((b) => { b.disabled = (+b.dataset.go < 0 && week <= -4) || (+b.dataset.go > 0 && week >= 8); });
    try { const r = await api(`/calendar?week=${week}`); if (n !== seq) return; d = r; $('[data-range]', root).textContent = `${day(r.days[0].d)} to ${day(r.days[4].d)}. All times are New York time.`; draw(); } catch (e) { if (n === seq) set(box, html`<div class="card">${empty('Calendar unavailable', e.message)}</div>`); } };
  on(root, 'click', '[data-go]', (b) => { week += +b.dataset.go; load(); }); on(root, 'click', '[data-now]', () => { week = 0; load(); });
  onSeg(root, 'cw', (v) => { who = v; if (d) draw(); });
  const open = (r) => { location.hash = `#/stock/${encodeURIComponent(r.dataset.s)}`; }; on(root, 'click', '[data-s]', open); on(root, 'keydown', '[data-s]', (r, e) => e.key === 'Enter' && open(r));
  await load();
}

// ---- compare ----
const C = ['--s1', '--s2', '--s3', '--s4'], p1 = (v) => (v == null ? '–' : fmt.p(v * 100)), up = (v) => (v == null ? '–' : chg(v * 100, 1));
// [label, value, text, better]: better 1 means higher is stronger, -1 lower, 0 no judgement.
const ROWS = [
  ['Grades', [['Long-term grade', (d) => d.long?.score, (v, d) => grade(d.long?.grade), 1], ['Swing grade', (d) => d.swing?.score, (v, d) => grade(d.swing?.grade), 1], ['Short grade', (d) => d.short?.score, (v, d) => grade(d.short?.grade), 0]]],
  ['Price', [['From all-time high', (d) => d.t?.drawdown, (v) => fmt.pct(v, 1), 0], ['1 month', (d) => d.t?.perf?.m1, (v) => chg(v, 1), 1], ['1 year', (d) => d.t?.perf?.y1, (v) => chg(v, 1), 1], ['Weekly RSI', (d) => d.t?.tf['1wk'].rsi, (v) => fmt.num(v, 1), 0], ['Against 200-day average', (d) => d.t?.tf['1d'].vs200, (v) => fmt.pct(v, 1), 0]]],
  ['Growth', [['Revenue growth', (d) => d.fundamentals?.revenueGrowth, up, 1], ['Earnings growth', (d) => d.fundamentals?.earningsGrowth, up, 1], ['3-year revenue growth a year', (d) => d.fundamentals?.revenueCagr, up, 1]]],
  ['Quality', [['Operating margin', (d) => d.fundamentals?.operatingMargin, p1, 1], ['Net margin', (d) => d.fundamentals?.netMargin ?? d.fundamentals?.profitMargin, p1, 1], ['Return on equity', (d) => d.fundamentals?.roe, p1, 1]]],
  ['Value and size', [['Forward P/E', (d) => (d.fundamentals?.forwardPE > 0 ? d.fundamentals.forwardPE : null), (v) => fmt.num(v, 1), -1], ['Dividend yield', (d) => d.fundamentals?.dividendYield, p1, 0], ['Market value', (d) => d.fundamentals?.marketCap ?? d.quote?.cap, (v) => (v == null ? '–' : `$${fmt.big(v)}`), 0]]],
];
export async function compare(root, [list]) {
  const syms = [...new Set(decodeURIComponent(list || 'NVDA,AMD').toUpperCase().split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 4), go = (s) => { location.hash = `#/compare/${s.map(encodeURIComponent).join(',')}`; };
  set(root, html`<div class="head"><div><h1>Compare stocks</h1><p>Up to four side by side. The strongest value in each row is marked.</p></div><div class="acts">${syms.map((s, i) => html`<span class="tag" style="padding:5px 6px 5px 10px;font-size:13px"><i style="width:10px;height:10px;border-radius:3px;background:var(${C[i]})"></i>${s}${syms.length > 1 ? html`<button class="ib sm" style="width:20px;height:20px" data-rm="${s}" aria-label="Remove ${s}">${icon('x')}</button>` : ''}</span>`)}${syms.length < 4 ? symbolBox('Add a stock') : ''}</div></div><div data-b><div class="load"></div></div>${legal}`);
  on(root, 'click', '[data-rm]', (b) => go(syms.filter((s) => s !== b.dataset.rm)));
  if (syms.length < 4) symbolSearch($('.searchbox', root), (s) => (syms.includes(s) ? toast(`${s} is already here`) : go([...syms, s])));
  const got = (await Promise.all(syms.map((s, i) => api(`/stock/${encodeURIComponent(s)}`).then((d) => ({ ...d, color: C[i] }), () => null)))), D = got.filter(Boolean), bad = syms.filter((_, i) => !got[i]), b = $('[data-b]', root);
  if (!b) return; if (!D.length) return void set(b, html`<div class="card">${empty('Could not load these stocks', 'Check the symbols and try again.')}</div>`);
  const mark = (row) => { if (!row[3] || D.length < 2) return -1; const v = D.map((d) => row[1](d)), ok = v.filter((x) => Number.isFinite(x)); if (ok.length < 2) return -1; const best = row[3] > 0 ? Math.max(...ok) : Math.min(...ok); return ok.filter((x) => x === best).length > 1 ? -1 : v.indexOf(best); };
  set(b, html`${bad.length ? html`<div class="note" style="margin-bottom:16px">No data found for ${bad.join(', ')}.</div>` : ''}<div class="card"><div class="ch"><h2>Growth of $100</h2>${seg('cp', [['1', '1 year'], ['3', '3 years'], ['5', '5 years'], ['10', '10 years']], '1')}</div><div class="pad" data-ch></div></div>
    <div class="card mt"><div class="tw"><table class="cmp"><thead><tr><th></th>${D.map((d) => html`<th class="r"><a href="#/stock/${d.symbol}"><b>${d.symbol}</b></a><br>${lp(d.symbol, d.quote?.price ?? d.t?.price)} ${lc(d.symbol, d.quote?.pct)}</th>`)}</tr></thead><tbody>${ROWS.map(([g, rows]) => html`<tr class="grp"><td colspan="${D.length + 1}">${g}</td></tr>${rows.map((row) => { const m = mark(row); return html`<tr><td class="mut">${row[0]}</td>${D.map((d, i) => html`<td class="r ${i === m ? 'best' : ''}">${i === m ? html`<span class="up" title="Strongest in this row">${icon('check')}</span>` : ''}${row[2](row[1](d), d)}</td>`)}</tr>`; })}`)}</tbody></table></div></div>
    <div class="acts mt"><a class="btn pri" href="#/ai?q=${encodeURIComponent(`Compare ${D.map((d) => `$${d.symbol}`).join(' and ')} for the long term`)}">${icon('spark')}Ask Vault AI to compare them</a></div>`);
  const bars = await Promise.all(D.map((d) => loadBars(d.symbol, '1d').catch(() => []))); let chart;
  const plot = (y) => {
    const el = $('[data-ch]', root); if (!el) return; chart?.destroy(); el.replaceChildren();
    // Start together: a young listing shortens the window for everyone, otherwise the lines are not comparable.
    const from = Math.max(Date.now() / 1000 - y * 365.25 * 86400, ...bars.filter((x) => x.length).map((x) => x[0].t)), step = y > 3 ? 5 : 1;
    const S = D.map((d, i) => { const w = bars[i].filter((x) => x.t >= from); return { name: d.symbol, color: d.color, data: w.filter((_, j) => j % step === 0 || j === w.length - 1).map((x) => ({ t: x.t, v: (x.c / w[0].c) * 100 })) }; }).filter((s) => s.data.length > 1);
    if (S.length) chart = lineChart(el, S, { height: 320 }); else set(el, empty('No price history', 'Nothing to plot for this period.'));
  };
  plot(1); onSeg(root, 'cp', (v) => plot(+v));
  return () => chart?.destroy();
}
