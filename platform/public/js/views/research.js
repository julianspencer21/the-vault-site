// Scanner, long-term grades, stock page, chart workspace, watchlists.
import { $, $$, api, chg, dial, download, empty, esc, flagTag, fmt, grade, html, icon, insights, lastWatchlist, lc, legal, live, lp, modal, on, onSeg, raw, seg, set, spark, stat, state, store, symbolBox, symbolSearch, table, toast, toggleWatch, tone, uid } from '../core.js';
import { VaultChart, TF_NAME } from '../chart.js';
import { shareDialog } from '../card.js';
import { SWING_GRADES, LONG_GRADES, gradeRank } from '/shared/grade.js';
import { positionSize } from '/shared/setups.js';

export const inWatch = (s) => lastWatchlist().symbols.includes(s);
export const starBtn = (s) => html`<button class="ib sm ${inWatch(s) ? 'on' : ''}" data-star="${s}" title="Watchlist" aria-label="Toggle ${s} in watchlist" aria-pressed="${String(inWatch(s))}">${icon('star')}</button>`;
export const bindStars = (el) => on(el, 'click', '[data-star]', (b, e) => { e.preventDefault(); e.stopPropagation(); const a = toggleWatch(b.dataset.star); b.classList.toggle('on', a); b.setAttribute('aria-pressed', String(a)); });
export const tick = (r) => html`<span class="tk"><b>${r.s}</b><span title="${r.n}">${r.n}</span></span>`;
const rsiCell = (v) => (v == null ? '–' : html`<span class="${v < 30 ? 'down b' : v < 35 ? 'warnc b' : ''}">${fmt.num(v, 1)}</span>`);
const vs = (v) => (v == null ? html`<span class="fnt">n/a</span>` : chg(v, 1));
const longRank = (g) => { const i = LONG_GRADES.indexOf(g); return i < 0 ? 9 : i; };

export function criteria(c) {
  const row = (x) => { const f = x.points == null ? -1 : x.points / x.max; return html`<div>${f >= 0.75 ? html`<span class="up">${icon('check')}</span>` : f > 0 ? html`<span class="warnc">${icon('half')}</span>` : html`<span class="fnt">${icon('x')}</span>`}<span>${x.label}</span><span class="pts">${x.points == null ? 'n/a' : `${x.points} / ${x.max}`}</span><small>${x.detail}</small></div>`; };
  const groups = [...new Set(c.map((x) => x.group))];
  return html`<div class="crit">${groups.map((g) => html`${g ? html`<h3>${g}</h3>` : ''}${c.filter((x) => x.group === g).map(row)}`)}</div>`;
}
const COMPACT = { ma200: true, rsi: true, zones: true, fib: false, div: true, vol: false };
export function triChart(el, symbol) {
  set(el, html`<div class="grid g3">${['1d', '1wk', '1mo'].map((t) => html`<div class="card" style="overflow:hidden"><div data-tf="${t}" style="height:330px"></div></div>`)}</div>`);
  const c = $$('[data-tf]', el).map((d) => new VaultChart(d, { symbol, tf: d.dataset.tf, compact: true, layers: { ...COMPACT } }));
  return () => c.forEach((x) => x.destroy());
}
/** Slide-over with daily, weekly and monthly charts plus both grade breakdowns. */
export function quickView(sym) {
  modal(sym, html`<div class="load"></div>`, (el, close) => {
    let clean, dead = false;
    api(`/stock/${encodeURIComponent(sym)}`).then((d) => {
      if (dead) return;
      const n = d.fundamentals?.name || d.info?.n || sym;
      set(el, html`<div class="pad stack"><div class="head" style="margin:0"><div><h1>${n}</h1><div class="quote"><span class="big">${lp(sym, d.quote?.price ?? d.t?.price)}</span>${lc(sym, d.quote?.pct)}</div></div><div class="acts">${starBtn(sym)}<a class="btn" href="#/chart/${sym}">${icon('chart')}Full chart</a><a class="btn pri" href="#/stock/${sym}">Full research</a></div></div>
        ${d.t ? html`<div class="stats">${stat('From all-time high', fmt.pct(d.t.drawdown, 1), `ATH ${fmt.usd(d.t.ath)}, ${fmt.date(d.t.athT, { month: 'short', year: 'numeric', timeZone: 'UTC' })}`)}${['1d', '1wk', '1mo'].map((k) => stat(`${TF_NAME[k]} RSI`, rsiCell(d.t.tf[k].rsi), html`200 MA ${vs(d.t.tf[k].vs200)}`))}</div><div class="card dials">${[['Swing', d.swing, d.swing.setup.name], ['Short', d.short, d.short.setup.name], ['Long term', d.long, '']].map(([l, g, sub]) => html`<button type="button" data-go>${dial(g?.grade, g?.score, l)}<span><b>${l}</b><span>${sub}</span></span></button>`)}</div><div data-tri></div>
        <div class="grid g2"><div class="card"><div class="ch"><h2>Swing grade</h2>${flagTag(d.swing.flag)}${grade(d.swing.grade)}</div><div class="pad">${criteria(d.swing.criteria)}</div></div><div class="card"><div class="ch"><h2>Long-term grade</h2>${grade(d.long?.grade)}</div><div class="pad">${d.long ? criteria(d.long.criteria) : html`<p class="mut">Fundamentals are not available for this symbol.</p>`}</div></div></div>` : empty('Not enough history', 'This listing is too new to grade.')}</div>`);
      if (d.t) clean = triChart($('[data-tri]', el), sym);
      bindStars(el); on(el, 'click', '[data-go]', () => { close(); location.hash = `#/stock/${sym}`; }); on(el, 'click', 'a[href^="#/"]', close);
    }).catch((e) => !dead && set(el, empty('Could not load this stock', e.message)));
    return () => { dead = true; clean?.(); };
  }, { drawer: true });
}

export const scanNote = (s) => (s.running ? html`<span class="mut sml">Scanning ${s.done} of ${s.total}</span>` : s.finished ? html`<span class="mut sml">Full scan ${fmt.ago(s.finished / 1000)}, prices live</span>` : '');
async function poll(root, load, ms = 30e3) { const t = setInterval(() => { if (document.contains(root) && !document.hidden) load().catch(() => {}); }, ms); return () => clearInterval(t); }

export async function scanner(root) {
  const s = store.get('settings'), f = { side: 'long', live: false, dd: String(s.minDD), g: 'all', flag: 'any', div: false, sup: false, idx: 'all', sec: '' };
  let data = await api('/scan');
  set(root, html`<div class="head"><div><h1>Setup scanner</h1><p data-sub></p></div><div class="acts"><span data-note></span><button class="btn" data-how>How grading works</button><button class="btn" data-csv>Export</button></div></div>
    <div class="stats" data-sum style="margin-bottom:16px"></div>
    <div class="card"><div class="tools">${seg('side', [['long', 'Swing longs'], ['short', 'Shorts']], f.side)}<span data-lo style="display:contents">${seg('dd', [['30', '30%+ down'], ['40', '40%+'], ['50', '50%+'], ['60', '60%+']], f.dd)}</span>${seg('g', [['all', 'All grades'], ['A', 'A'], ['B', 'B'], ['C', 'C']], f.g)}<span data-lo style="display:contents">${seg('flag', [['any', 'Any RSI'], ['35', 'Under 35'], ['30', 'Under 30']], f.flag)}
      <label class="chk"><input type="checkbox" data-f="div">Divergence</label><label class="chk"><input type="checkbox" data-f="sup">At support</label></span><label class="chk"><input type="checkbox" data-f="live">Setup complete</label>
      <select class="inp" data-f="idx" aria-label="Index"><option value="all">All $20B+</option><option value="sp">S&amp;P 500</option><option value="ndx">Nasdaq 100</option></select>
      <select class="inp" data-f="sec" aria-label="Sector"><option value="">All sectors</option>${[...new Set(data.rows.filter((r) => r.ok).map((r) => r.sec).filter(Boolean))].sort().map((x) => html`<option>${x}</option>`)}</select></div><div data-t></div></div>${legal}`);
  const lowest = (r) => Math.min(...[r.rD, r.rW, r.rM].filter((x) => x != null));
  const setup = (x) => (x ? html`<span class="${x.live ? 'up' : 'fnt'}">${x.name}</span>` : '–');
  const pickShort = () => data.rows.filter((r) => r.ok && r.sh && r.sh[0] !== 'D' && (f.g === 'all' || r.sh[0] === f.g) && (!f.live || r.sset?.live) && (f.idx === 'all' || r[f.idx]) && (!f.sec || r.sec === f.sec));
  const pick = () => (f.side === 'short' ? pickShort() : data.rows.filter((r) => r.ok && (!f.live || r.set?.live) && r.dd <= -Number(f.dd) && r.sw[0] !== 'D' && (f.g === 'all' || r.sw[0] === f.g) && (f.flag === 'any' || lowest(r) < Number(f.flag)) && (!f.div || r.divD || r.divW) && (!f.sup || r.sup) && (f.idx === 'all' || r[f.idx]) && (!f.sec || r.sec === f.sec)));
  const cols = [
    { k: 'star', label: '', nosort: true, h: (r) => starBtn(r.s) }, { k: 's', label: 'Company', h: tick }, { k: 'swS', label: 'Grade', h: (r) => html`${grade(r.sw)}`, title: 'Swing grade, A+ to D-' }, { k: 'set', label: 'Setup', v: (r) => r.set?.name || '', h: (r) => setup(r.set), title: 'Green means every condition is in place' }, { k: 'rr', label: 'Reward', r: 1, h: (r) => (r.rr == null ? '–' : `${fmt.num(r.rr, 1)}x`), title: 'Distance to the second target divided by distance to the stop' },
    { k: 'flag', label: 'Status', v: (r) => ({ hard: 3, watch: 2, radar: 1 }[r.flag] || 0), h: (r) => flagTag(r.flag) }, { k: 'price', label: 'Price', r: 1, h: (r) => lp(r.s, r.price) }, { k: 'pct', label: 'Today', r: 1, h: (r) => lc(r.s, r.pct) },
    { k: 'dd', label: 'From high', r: 1, h: (r) => html`<b>${fmt.pct(r.dd, 1)}</b>`, title: 'Percent below the all-time high' }, { k: 'rD', label: 'RSI D', r: 1, h: (r) => rsiCell(r.rD) }, { k: 'rW', label: 'RSI W', r: 1, h: (r) => rsiCell(r.rW) }, { k: 'rM', label: 'RSI M', r: 1, h: (r) => rsiCell(r.rM) },
    { k: 'div', label: 'Divergence', v: (r) => r.divW * 2 + r.divD, h: (r) => (r.divW || r.divD ? html`<span class="tag good">${[r.divW && 'Weekly', r.divD && 'Daily'].filter(Boolean).join(' + ')}</span>` : html`<span class="fnt">None</span>`) },
    { k: 'sup', label: 'Support', v: (r) => r.sup?.touches || 0, h: (r) => (r.sup ? `${fmt.px(r.sup.low)}-${fmt.px(r.sup.high)}` : html`<span class="fnt">None</span>`) }, { k: 'fib', label: 'Fib', v: (r) => (r.fib ? -Math.abs(r.fib.dist) : null), h: (r) => (r.fib && Math.abs(r.fib.dist) <= 5 ? r.fib.r : html`<span class="fnt">–</span>`) },
    { k: 'vD', label: '200 D', r: 1, h: (r) => vs(r.vD), title: 'Distance from the 200-day MA' }, { k: 'vW', label: '200 W', r: 1, h: (r) => vs(r.vW), title: 'Distance from the 200-week MA' }, { k: 'vM', label: '200 M', r: 1, h: (r) => vs(r.vM), title: 'Distance from the 200-month MA' },
    { k: 'lt', label: 'Long-term', v: (r) => -longRank(r.lt), h: (r) => grade(r.lt) }, { k: 'cap', label: 'Mkt cap', r: 1, h: (r) => fmt.big(r.cap) }, { k: 'spark', label: '1 year', nosort: true, h: (r) => spark(r.spark) },
  ];
  const shortCols = [cols[0], cols[1], { k: 'shS', label: 'Grade', h: (r) => grade(r.sh), title: 'Short grade, A+ to D-' }, { k: 'sset', label: 'Setup', v: (r) => r.sset?.name || '', h: (r) => setup(r.sset) }, { k: 'srr', label: 'Reward', r: 1, h: (r) => (r.srr == null ? '–' : `${fmt.num(r.srr, 1)}x`), title: 'Distance to the second target divided by distance to the stop' },
    ...cols.filter((c) => ['price', 'pct'].includes(c.k)), { k: 'm3', label: '3 months', r: 1, h: (r) => chg(r.m3, 1) }, ...cols.filter((c) => ['rD', 'rW'].includes(c.k)), { k: 'bdiv', label: 'Bearish divergence', v: (r) => r.bW * 2 + r.bD, h: (r) => (r.bW || r.bD ? html`<span class="tag hard">${[r.bW && 'Weekly', r.bD && 'Daily'].filter(Boolean).join(' + ')}</span>` : html`<span class="fnt">None</span>`) }, { k: 'res', label: 'Resistance', v: (r) => r.res?.low, h: (r) => (r.res ? `${fmt.px(r.res.low)}-${fmt.px(r.res.high)}` : html`<span class="fnt">None</span>`) }, ...cols.filter((c) => ['vD', 'vW', 'dd', 'lt', 'cap', 'spark'].includes(c.k))];
  const coldText = () => (data.scan.running || !data.rows.length ? empty('Building the first scan', `Downloading full price history for ${data.scan.total || 'the'} companies. Results appear here as each one is graded.`) : empty('No setups match these filters', 'Deep drawdowns with this much confluence are rare. Loosen a filter, or let the Vault bot tell you when one appears.', html`<a class="btn" href="#/alerts">Set up the bot</a>`));
  let t;
  const build = () => { t = table($('[data-t]', root), f.side === 'short' ? shortCols : cols, pick(), { sort: f.side === 'short' ? 'shS' : 'swS', onRow: (r) => quickView(r.s), emptyHtml: coldText() }); $$('[data-lo]', root).forEach((x) => { x.style.display = f.side === 'short' ? 'none' : 'contents'; }); $('[data-sub]', root).textContent = f.side === 'short' ? 'Large companies in a downtrend that have bounced into resistance or are losing momentum. Shorting can lose more than you put in.' : 'Profitable companies above $20B, far below their highs, graded on RSI, bullish divergence, macro support and Fibonacci confluence across daily, weekly and monthly charts.'; };
  build(); onSeg(root, 'side', (v) => { f.side = v; build(); sum(); });
  const sum = () => { const S = data.rows.filter((r) => r.ok && r.sh), first = stat('Companies scanned', fmt.num(data.rows.length, 0), `${data.rows.filter((r) => r.ok).length} pass quality gate`);
    if (f.side === 'short') set($('[data-sum]', root), html`${first}${stat('Below 200-day', S.filter((r) => r.vD < 0).length)}${stat('A grades', S.filter((r) => r.sh[0] === 'A').length)}${stat('B grades', S.filter((r) => r.sh[0] === 'B').length)}${stat('Setups complete', S.filter((r) => r.sset.live && r.sh[0] !== 'D').length)}${stat('Bearish divergences', S.filter((r) => r.bD || r.bW).length)}`);
    else { const e = data.rows.filter((r) => r.ok && r.dd <= -40); set($('[data-sum]', root), html`${stat('Companies scanned', fmt.num(data.rows.length, 0), `${data.rows.filter((r) => r.ok).length} pass quality gate`)}${stat('Down 40% or more', fmt.num(e.length, 0))}${stat('A grades', e.filter((r) => r.sw[0] === 'A').length)}${stat('B grades', e.filter((r) => r.sw[0] === 'B').length)}${stat('Watch hard', e.filter((r) => r.flag === 'hard').length, 'W or M RSI under 30')}${stat('Active divergences', e.filter((r) => r.divD || r.divW).length)}`); }
    set($('[data-note]', root), scanNote(data.scan)); };
  sum();
  const upd = () => t.update(pick());
  for (const k of ['dd', 'g', 'flag']) onSeg(root, k, (v) => { f[k] = v; upd(); });
  on(root, 'change', '[data-f]', (x) => { f[x.dataset.f] = x.type === 'checkbox' ? x.checked : x.value; upd(); });
  on(root, 'click', '[data-how]', howGrading);
  on(root, 'click', '[data-csv]', () => {
    const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`, z = (x, k) => (x ? x[k] : ''), base = { symbol: (r) => r.s, name: (r) => q(r.n) }, tail = { from_high_pct: (r) => r.dd, rsi_d: (r) => r.rD, rsi_w: (r) => r.rW, rsi_m: (r) => r.rM, vs200d: (r) => r.vD, vs200w: (r) => r.vW, vs200m: (r) => r.vM, long_term: (r) => r.lt, market_cap: (r) => r.cap };
    const c = f.side === 'short' ? { ...base, short_grade: (r) => r.sh, score: (r) => r.shS, setup: (r) => q(r.sset?.name), setup_complete: (r) => (r.sset?.live ? 1 : 0), reward: (r) => r.srr, price: (r) => r.price, bearish_div_d: (r) => r.bD, bearish_div_w: (r) => r.bW, resistance_low: (r) => z(r.res, 'low'), resistance_high: (r) => z(r.res, 'high'), ...tail } : { ...base, swing_grade: (r) => r.sw, score: (r) => r.swS, setup: (r) => q(r.set?.name), setup_complete: (r) => (r.set?.live ? 1 : 0), reward: (r) => r.rr, price: (r) => r.price, bullish_div_d: (r) => r.divD, bullish_div_w: (r) => r.divW, support_low: (r) => z(r.sup, 'low'), support_high: (r) => z(r.sup, 'high'), ...tail };
    download(`vaultscope-${f.side === 'short' ? 'shorts' : 'swings'}.csv`, [Object.keys(c).join(), ...pick().map((r) => Object.values(c).map((v) => v(r) ?? '').join())].join('\n'));
  });
  bindStars(root);
  return poll(root, async () => { data = await api('/scan'); sum(); t.refresh(pick()); }, 20e3);
}
export function howGrading() {
  modal('How grading works', html`<div class="pad prose"><div class="note"><b>The grades are unproven.</b> We graded 145 of these companies at 7,529 points over the past ten years. Among stocks down 40% or more, B setups beat the S&amp;P 500 by 2.5% on average over the next 40 trading days, against 0.9% for C and 1.0% for D. Over 120 days the order fell apart, there were only 18 A setups to judge, and high short grades did not fall more than low ones. The test also uses today's survivors, which flatters it.</div><p class="mt">The swing grade is a 100-point checklist. Open any stock to see exactly which points it earned.</p><div class="tw"><table><thead><tr><th>Criterion</th><th class="r">Points</th></tr></thead><tbody>${[['Down 50%+ from all-time high (40%+ earns 16)', 20], ['Weekly RSI under 35, full marks under 30', 15], ['Monthly RSI under 35, full marks under 30', 10], ['Daily RSI under 35, full marks under 30', 5], ['Weekly bullish divergence', 15], ['Daily bullish divergence', 10], ['Macro support: tested weekly zone, 200-week or 200-month MA', 15], ['Within 5% of a Fibonacci level, best at 0.5, 0.618 and 0.786', 10]].map(([a, b]) => html`<tr><td style="white-space:normal">${a}</td><td class="r b">${b}</td></tr>`)}</tbody></table></div>
    <h2>Limits</h2><ul><li>Less than 30% off the high cannot score above D+, and less than 40% cannot score above C+.</li><li>With no oversold reading on any timeframe, the best possible grade is B-.</li><li>D setups are left off the scanner, but you will see the D if you look the stock up.</li></ul>
    <h2>Short grade</h2><p>The same idea upside down: 35 points for the downtrend (below a falling 200-day MA, 50-day under 200-day, lower highs), 25 for bearish divergence, 20 for rallying into resistance, 10 for room to fall and 10 for lagging. A stock that is already oversold cannot score above D+.</p><h2>Setups and trade plans</h2><p>A setup name in green means every condition is in place. The stop goes half an average day beyond the level that would prove the idea wrong, never more than 15% away. Targets are the next real levels on the chart. Position size comes from the account size, risk and position limit in Settings.</p><h2>Quality gate</h2><p>Only companies above $20B with positive earnings or cash flow are listed.</p><h2>Status</h2><p><b>On radar</b> means an RSI under 35. <b>Watch hard</b> means weekly or monthly RSI is under 30.</p>
    <h2>Long-term grade</h2><p>A to F, from growth, profitability, financial health, valuation, insider buying and entry price. A needs 75 of 100. Metrics a company does not report are left out and the rest rescaled.</p></div>`);
}

export async function longTerm(root) {
  const f = { g: 'all', idx: 'all', sec: '', q: '' }; let data = await api('/scan');
  set(root, html`<div class="head"><div><h1>Long-term grades</h1><p>Every S&amp;P 500, Nasdaq 100 and $20B+ company graded A to F on growth, profitability, balance sheet, valuation and entry price.</p></div><div class="acts"><span data-note>${scanNote(data.scan)}</span><button class="btn" data-how>How grading works</button></div></div>
    <div class="card"><div class="tools"><input class="inp" data-f="q" placeholder="Filter by name or symbol" aria-label="Filter by name or symbol">${seg('g', [['all', 'All'], ...LONG_GRADES.map((g) => [g, g])], 'all')}<select class="inp" data-f="idx" aria-label="Index"><option value="all">All companies</option><option value="sp">S&amp;P 500</option><option value="ndx">Nasdaq 100</option></select><select class="inp" data-f="sec" aria-label="Sector"><option value="">All sectors</option>${[...new Set(data.rows.map((r) => r.sec).filter(Boolean))].sort().map((x) => html`<option>${x}</option>`)}</select></div><div data-t></div></div>${legal}`);
  const pick = () => data.rows.filter((r) => (f.g === 'all' || r.lt === f.g) && (f.idx === 'all' || r[f.idx]) && (!f.sec || r.sec === f.sec) && (!f.q || `${r.s} ${r.n}`.toLowerCase().includes(f.q.toLowerCase())));
  const p1 = (k) => (r) => (r[k] == null ? '–' : fmt.p(r[k] * 100));
  const t = table($('[data-t]', root), [
    { k: 'star', label: '', nosort: true, h: (r) => starBtn(r.s) }, { k: 's', label: 'Company', h: tick }, { k: 'ltS', label: 'Grade', h: (r) => grade(r.lt) }, { k: 'price', label: 'Price', r: 1, h: (r) => lp(r.s, r.price) }, { k: 'pct', label: 'Today', r: 1, h: (r) => lc(r.s, r.pct) }, { k: 'cap', label: 'Mkt cap', r: 1, h: (r) => fmt.big(r.cap) },
    { k: 'rg', label: 'Rev growth', r: 1, h: (r) => (r.rg == null ? '–' : chg(r.rg * 100, 1)) }, { k: 'om', label: 'Op margin', r: 1, h: p1('om') }, { k: 'roe', label: 'ROE', r: 1, h: p1('roe') }, { k: 'pe', label: 'Fwd P/E', r: 1, h: (r) => fmt.num(r.pe, 1) }, { k: 'dy', label: 'Yield', r: 1, h: p1('dy') },
    { k: 'dd', label: 'From high', r: 1, h: (r) => fmt.pct(r.dd, 1) }, { k: 'vW', label: '200 W', r: 1, h: (r) => vs(r.vW) }, { k: 'y1', label: '1 year', r: 1, h: (r) => (r.y1 == null ? '–' : chg(r.y1, 1)) }, { k: 'swS', label: 'Swing', h: (r) => grade(r.sw) }, { k: 'sec', label: 'Sector', h: (r) => html`<span class="mut">${r.sec}</span>` },
  ], pick(), { sort: 'ltS', onRow: (r) => { location.hash = `#/stock/${r.s}`; } });
  onSeg(root, 'g', (v) => { f.g = v; t.update(pick()); });
  root.addEventListener('input', (e) => { const k = e.target.dataset?.f; if (k) { f[k] = e.target.value; t.update(pick()); } });
  on(root, 'click', '[data-how]', howGrading); bindStars(root);
  return poll(root, async () => { data = await api('/scan'); set($('[data-note]', root), scanNote(data.scan)); t.refresh(pick()); }, 60e3);
}

const cols3 = (a, key, label) => { // small column chart with a value on every bar; five points at most
  const v = a.map((x) => x[key]).filter((x) => x != null); if (v.length < 2) return '';
  const hi = Math.max(0, ...v), lo = Math.min(0, ...v), H = 96, k = H / (hi - lo || 1), y0 = 20 + hi * k, w = 100 / a.length;
  return html`<div><h3>${label}</h3><svg width="100%" height="150" role="img" aria-label="${label} by year">${a.map((x, i) => { const z = x[key]; if (z == null) return ''; const h = Math.max(1, Math.abs(z) * k); return raw(`<rect x="${i * w + w * 0.18}%" y="${z >= 0 ? y0 - h : y0}" width="${w * 0.64}%" height="${h}" rx="3" fill="var(--${z >= 0 ? 's1' : 'down'})"/><text x="${(i + 0.5) * w}%" y="${z >= 0 ? y0 - h - 5 : y0 - 5}" text-anchor="middle" font-size="11.5" fill="var(--text)">${esc(fmt.big(z))}</text><text x="${(i + 0.5) * w}%" y="146" text-anchor="middle" font-size="11.5" fill="var(--faint)">${x.y}</text>`); })}</svg></div>`;
};
function planCard(d, side) {
  const p = d.plan?.[side]; if (!p) return '';
  const s = store.get('settings'), z = positionSize({ account: s.account, risk: s.risk, maxPos: s.maxPos, entry: p.entry, stop: p.stop }), live = d[side === 'long' ? 'swing' : 'short'].setup.live;
  return html`<div class="card"><div class="ch"><h2>Trade plan</h2><span class="tag ${live ? 'good' : ''}">${live ? 'Setup complete' : 'Setup not complete'}</span></div><div class="pad" style="padding-top:4px"><div class="plan"><div><span>Entry</span><small>last price</small><b>${fmt.usd(p.entry)}</b></div><div><span>Stop</span><small>${p.stopWhy}, ${fmt.p(p.riskPct)} away</small><b class="down">${fmt.usd(p.stop)}</b></div>${p.targets.map((x, i) => html`<div><span>Target ${i + 1}</span><small>${x.why}, ${fmt.num(x.rr, 1)}x the risk</small><b class="up">${fmt.usd(x.price)}</b></div>`)}</div>
    ${p.targets.length ? '' : html`<p class="mut sml mt">There is no clear level ahead to aim for.</p>`}${p.rr != null && p.rr < 1.5 ? html`<div class="note mt">The next levels are close. The reward is under 1.5 times the risk.</div>` : ''}
    ${z?.shares ? html`<div class="note mt"><b>${fmt.num(z.shares, 0)} shares</b>, ${fmt.usd(z.cost, 0)}. A stop-out costs about ${fmt.usd(z.loss, 0)}${z.capped ? `, held down by your ${s.maxPos}% position limit` : `, ${s.risk}% of your account`}. <a class="link" href="#/settings">Change account size</a></div>` : html`<div class="note mt"><a class="link" href="#/settings">Set an account size and risk</a> large enough for one share to see a position size.</div>`}<p class="mut sml mt">An example from preset rules. Gaps can jump past a stop.</p></div></div>`;
}
function gradeDetail(d, kind) {
  if (kind === 'long' && !d.long) return html`<div class="note">There are no company fundamentals to grade here.</div>`;
  const g = d[kind], title = { swing: 'Why this swing grade', short: 'Why this short grade', long: 'Why this long-term grade' }[kind], ins = d.fundamentals?.insider;
  return html`<div class="card"><div class="ch"><h2>${title}</h2>${kind === 'swing' ? flagTag(g.flag) : ''}${grade(g.grade)}</div><div class="pad" style="padding-top:4px">${kind !== 'long' && !d.eligible.ok ? html`<div class="note mt">Not on the scanner: ${d.eligible.why[0].toLowerCase() + d.eligible.why.slice(1)}</div>` : ''}${kind === 'long' && d.fundamentals?.basic ? html`<div class="note mt">Graded from reported statements only, because the full company profile is unavailable right now. It updates on its own.</div>` : ''}${criteria(g.criteria)}${(g.caps || []).map((c) => html`<div class="note mt">${c}</div>`)}</div></div>
    ${kind === 'long' ? (ins ? html`<div class="card"><div class="ch"><h2>Insider trades</h2><span class="mut sml">Last 90 days</span></div><div class="pad kv"><div><span>Bought</span><b class="${ins.buyValue ? 'up' : ''}">${ins.buyValue ? `$${fmt.big(ins.buyValue)}` : 'None'}</b></div><div><span>Sold</span><b>${ins.sellValue ? `$${fmt.big(ins.sellValue)}` : 'None'}</b></div></div>${ins.recent.length ? html`<div class="tw"><table><tbody>${ins.recent.slice(0, 5).map((x) => html`<tr><td><span class="tk"><b>${x.name}</b><span>${x.role}</span></span></td><td class="${x.kind === 'buy' ? 'up' : 'mut'}">${x.kind === 'buy' ? 'Bought' : 'Sold'}</td><td class="r">$${fmt.big(x.value)}</td><td class="r mut">${fmt.date(x.t, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</td></tr>`)}</tbody></table></div>` : ''}</div>` : '') : planCard(d, kind === 'short' ? 'short' : 'long')}`;
}
export async function stock(root, [sym]) {
  sym = decodeURIComponent(sym || 'AAPL').toUpperCase();
  const d = await api(`/stock/${encodeURIComponent(sym)}`), f = d.fundamentals, q = d.quote, t = d.t;
  document.title = `${sym} | VaultScope`;
  let kind = 'swing', per = 'y';
  const quarters = (d.quarters || []).map((x) => ({ ...x, y: new Date(x.t * 1000).toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }) })), sh = (f?.annual || []).filter((x) => x.shares), dil = sh.length > 1 ? sh.at(-1).shares / sh[0].shares - 1 : null;
  const P = (v) => (v == null ? '–' : fmt.p(v * 100));
  set(root, html`<div class="head"><div><h1>${f?.name || d.info?.n || q?.name || sym} <span class="mut">${sym}</span></h1><p>${[q?.ex, f?.sector, f?.industry].filter(Boolean).join(', ')}</p><div class="quote" style="margin-top:8px"><span class="big">${lp(sym, q?.price ?? t?.price)}</span><span data-q="${sym}" data-f="chg" class="${tone(q?.pct)}">${q?.chg > 0 ? '+' : ''}${fmt.num(q?.chg)}</span>${lc(sym, q?.pct)}<span class="mut sml" data-q="${sym}" data-f="ext"></span></div>${q ? html`<p class="sml">${q.state === 'REGULAR' ? 'Live' : 'At close'}${q.delay ? `, delayed ${q.delay} min` : ''}, ${q.cur || ''}</p>` : ''}</div>
      <div class="acts">${starBtn(sym)}<a class="btn" href="#/chart/${sym}">${icon('chart')}Chart</a><a class="btn" href="#/compare/${sym}">${icon('scale')}Compare</a><a class="btn" href="#/backtest/${sym}">${icon('flask')}Backtest</a><button class="btn" data-share>${icon('cam')}Share card</button><button class="btn" data-alert>${icon('bell')}Alert</button><a class="btn pri" href="#/ai/${sym}">${icon('spark')}Ask Vault AI</a></div></div>
    ${t ? html`<div class="stats">${stat('From all-time high', fmt.pct(t.drawdown, 1), `ATH ${fmt.usd(t.ath)}`)}${stat('Daily RSI', rsiCell(t.tf['1d'].rsi), html`200 MA ${vs(t.tf['1d'].vs200)}`)}${stat('Weekly RSI', rsiCell(t.tf['1wk'].rsi), html`200 MA ${vs(t.tf['1wk'].vs200)}`)}${stat('Monthly RSI', rsiCell(t.tf['1mo'].rsi), html`200 MA ${vs(t.tf['1mo'].vs200)}`)}${stat('1 year', fmt.pct(t.perf.y1, 1), '', tone(t.perf.y1))}${stat('Market cap', fmt.big(f?.marketCap ?? q?.cap))}</div>` : ''}
    ${d.swing ? html`<div class="card dials mt">${[['swing', 'Swing', d.swing, d.swing.setup.name], ['short', 'Short', d.short, d.short.setup.name], ['long', 'Long term', d.long, d.long?.score == null ? 'Not enough data' : 'Growth, quality, value, entry']].map(([k, l, g, sub]) => html`<button data-kind="${k}" aria-pressed="${String(k === kind)}">${dial(g?.grade, g?.score, l)}<span><b>${l}</b><span>${sub}</span></span></button>`)}</div>` : ''}
    <div class="grid g21 mt"><div class="stack"><div class="card" style="overflow:hidden"><div data-c style="height:560px"></div></div>
      ${f?.annual?.length > 1 ? html`<div class="card"><div class="ch"><h2>Financials</h2><span class="mut sml">${f.financialCurrency || f.currency || ''}</span>${quarters.length > 1 ? seg('per', [['y', 'Yearly'], ['q', 'Quarterly']], per) : ''}</div><div class="pad grid g3" data-fin></div></div>` : ''}
      ${f ? html`<div class="card"><div class="ch"><h2>Fundamentals</h2></div><div class="pad kv">${[['P/E (trailing)', fmt.num(f.trailingPE, 1)], ['P/E (forward)', fmt.num(f.forwardPE, 1)], ['PEG', fmt.num(f.peg)], ['Price / sales', fmt.num(f.ps, 1)], ['EV / EBITDA', fmt.num(f.evEbitda, 1)], ['EPS (ttm)', fmt.num(f.eps)], ['Revenue (ttm)', fmt.big(f.revenue)], ['Revenue growth', P(f.revenueGrowth)], ['Earnings growth', P(f.earningsGrowth)], ['Gross margin', P(f.grossMargin)], ['Operating margin', P(f.operatingMargin)], ['Net margin', P(f.profitMargin)], ['Return on equity', P(f.roe)], ['Return on assets', P(f.roa)], ['Free cash flow', fmt.big(f.freeCashflow)], ['Total debt', fmt.big(f.totalDebt)], ['Cash', fmt.big(f.cash)], ['Current ratio', fmt.num(f.currentRatio)], ['Net debt / EBITDA', f.ebitda > 0 && f.totalDebt != null ? fmt.num((f.totalDebt - (f.cash || 0)) / f.ebitda, 1) : '–'], [`Share count since ${sh[0]?.y || '–'}`, dil == null ? '–' : fmt.pct(dil * 100, 1)], ['Dividend yield', P(f.dividendYield)], ['Beta', fmt.num(f.beta)], ['Short % of float', P(f.shortFloat)], ['Next earnings', fmt.date(f.earningsDate)], ['Employees', fmt.big(f.employees)], ['52-week range', t ? `${fmt.px(t.lo52)} - ${fmt.px(t.hi52)}` : '–']].map(([a, b]) => html`<div><span>${a}</span><b>${b}</b></div>`)}</div></div>` : html`<div class="note">Fundamentals are not available for this symbol right now.</div>`}
      ${f?.summary ? html`<div class="card"><div class="ch"><h2>About</h2>${/^https?:\/\//.test(f.website || '') ? html`<a class="more" href="${f.website}" target="_blank" rel="noopener">Website</a>` : ''}</div><div class="pad prose"><p>${f.summary}</p></div></div>` : ''}
      <div class="card"><div class="ch"><h2>News</h2></div><div class="feed" data-news><div class="load"></div></div></div></div>
    <div class="stack"><div class="stack" data-grade></div>
      ${f?.target ? html`<div class="card"><div class="ch"><h2>Analysts</h2><span class="mut sml">${f.analysts || 0} covering</span></div><div class="pad kv"><div><span>Average target</span><b>${fmt.usd(f.target)}</b></div><div><span>Implied move</span><b>${chg((f.target / (q?.price ?? t.price) - 1) * 100, 1)}</b></div><div><span>Range</span><b>${fmt.usd(f.targetLow, 0)} - ${fmt.usd(f.targetHigh, 0)}</b></div>${f.ratings ? html`<div><span>Buy / hold / sell</span><b>${(f.ratings.strongBuy || 0) + (f.ratings.buy || 0)} / ${f.ratings.hold || 0} / ${(f.ratings.sell || 0) + (f.ratings.strongSell || 0)}</b></div>` : ''}</div></div>` : ''}</div></div>${legal}`);
  const fin = () => { const el = $('[data-fin]', root); if (el) set(el, ['revenue', 'netIncome', 'fcf'].map((k, i) => cols3((per === 'q' ? quarters : f.annual).slice(-5), k, ['Revenue', 'Net income', 'Free cash flow'][i]))); }, detail = () => { const el = $('[data-grade]', root); if (el) set(el, gradeDetail(d, kind)); };
  fin(); detail(); onSeg(root, 'per', (v) => { per = v; fin(); });
  on(root, 'click', '[data-kind]', (b) => { kind = b.dataset.kind; $$('[data-kind]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); detail(); });
  on(root, 'click', '[data-share]', () => (d.swing ? shareDialog(d, kind) : toast('There is no grade to share yet', true)));
  const c = t ? new VaultChart($('[data-c]', root), { symbol: sym, tf: store.get('settings').tf }) : null;
  if (!c) set($('[data-c]', root), empty('Not enough price history', 'This listing is too new to chart and grade.'));
  api(`/news/${encodeURIComponent(sym)}`).then((n) => set($('[data-news]', root), feed(n.items.slice(0, 10)))).catch((e) => set($('[data-news]', root), empty('News unavailable', e.message)));
  bindStars(root); on(root, 'click', '[data-alert]', () => alertDialog(sym, q?.price ?? t?.price));
  return () => c?.destroy();
}
export const feed = (items) => (items.length ? items.map((n) => html`<a href="${/^https?:\/\//.test(n.url) ? n.url : '#'}" target="_blank" rel="noopener noreferrer"><b>${n.title}</b><small>${n.source}, ${fmt.ago(n.t)}</small></a>`) : empty('No headlines', 'Nothing published recently.'));

export const ALERT_TYPES = [['price_below', 'Price falls to', 'num'], ['price_above', 'Price rises to', 'num'], ['rsi_d_below', 'Daily RSI at or under', 'num', 30], ['rsi_w_below', 'Weekly RSI at or under', 'num', 35], ['rsi_m_below', 'Monthly RSI at or under', 'num', 35], ['drawdown', '% below all-time high at least', 'num', 40], ['divergence', 'Bullish divergence appears', 'none'], ['swing_grade', 'Swing grade reaches', 'grade', 'B']];
export function alertDialog(sym = '', price) {
  modal('New alert', html`<form class="pad form"><label class="f full">Symbol<input name="symbol" required value="${sym}" maxlength="15" autocapitalize="characters"></label><label class="f">When<select name="type">${ALERT_TYPES.map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></label><label class="f" data-v>Value<input name="value" type="number" step="any" value="${price ? (price * 0.95).toFixed(2) : ''}"></label><label class="f full">Note<input name="note" maxlength="200" placeholder="Why you are watching this"></label>${state.user ? '' : html`<div class="note full">Alerts run on the server, so they start once you sign in. This one will be saved until then.</div>`}<div class="acts full" style="justify-content:flex-end"><button class="btn pri">Create alert</button></div></form>`, (el, close) => {
    const form = $('form', el);
    form.type.addEventListener('change', () => { const t = ALERT_TYPES.find((x) => x[0] === form.type.value); set($('[data-v]', el), t[2] === 'grade' ? html`Grade<select name="value">${SWING_GRADES.slice(0, 9).map((g) => html`<option ${raw(g === 'B' ? 'selected' : '')}>${g}</option>`)}</select>` : t[2] === 'none' ? '' : html`Value<input name="value" type="number" step="any" required value="${t[3] ?? ''}">`); });
    form.addEventListener('submit', (e) => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(form)), t = ALERT_TYPES.find((x) => x[0] === f.type), s = f.symbol.trim().toUpperCase();
      if (t[2] === 'num' && !(Number(f.value) > 0)) return toast('Enter a value above zero', true);
      store.update('alerts', (a) => { a.rules.unshift({ id: uid(), symbol: s, type: f.type, value: t[2] === 'num' ? Number(f.value) : f.value ?? null, note: f.note.trim(), on: true, created: Date.now() }); });
      toast(`Alert set for ${s}`); close(); dispatchEvent(new Event('alertschange'));
    });
  });
}

export async function chartPage(root, [sym]) {
  sym = decodeURIComponent(sym || '').toUpperCase() || lastWatchlist().symbols[0] || 'SPY';
  set(root, html`<div class="chartpage"><div class="card" style="overflow:hidden"><div data-c></div></div><div class="stack" style="align-content:start"><div data-s></div><div class="card" data-info></div><div class="card"><div class="ch"><h2>${lastWatchlist().name}</h2><a class="more" href="#/watchlists">Manage</a></div><div data-w></div></div></div></div>`);
  set($('[data-s]', root), symbolBox('Change symbol'));
  symbolSearch($('.searchbox', $('[data-s]', root)), (s) => { location.hash = `#/chart/${encodeURIComponent(s)}`; });
  const c = new VaultChart($('[data-c]', root), { symbol: sym, tf: store.get('settings').tf });
  document.title = `${sym} chart | VaultScope`;
  const wl = lastWatchlist().symbols.slice(0, 40);
  set($('[data-w]', root), wl.length ? html`<table><tbody>${wl.map((s) => html`<tr data-row="${s}" tabindex="0"><td class="b">${s}</td><td class="r">${lp(s)}</td><td class="r">${lc(s)}</td></tr>`)}</tbody></table>` : empty('Empty list', 'Add symbols from the search box above.'));
  on(root, 'click', 'tr[data-row]', (r) => { location.hash = `#/chart/${encodeURIComponent(r.dataset.row)}`; });
  api(`/stock/${encodeURIComponent(sym)}`).then((d) => { if (!d.t) return; set($('[data-info]', root), html`<div class="ch"><h2>${d.fundamentals?.name || d.info?.n || sym}</h2>${starBtn(sym)}</div><div class="pad kv">${[['Price', lp(sym, d.quote?.price)], ['Today', lc(sym, d.quote?.pct)], ['From high', fmt.pct(d.t.drawdown, 1)], ['Swing grade', grade(d.swing.grade)], ['Short grade', grade(d.short.grade)], ['Long-term grade', grade(d.long?.grade)], ['RSI D / W / M', ['1d', '1wk', '1mo'].map((k) => fmt.num(d.t.tf[k].rsi, 0)).join(' / ')], ['Support', d.t.support ? `${fmt.px(d.t.support.low)}-${fmt.px(d.t.support.high)}` : 'None nearby'], ['Nearest fib', d.t.nearFib ? `${d.t.nearFib.r} at ${fmt.px(d.t.nearFib.price)}` : '–']].map(([a, b]) => html`<div><span>${a}</span><b>${b}</b></div>`)}</div><div class="pad" style="padding-top:0"><a class="btn" style="width:100%" href="#/stock/${sym}">Full research</a></div>`); }).catch(() => {});
  bindStars(root);
  return () => c.destroy();
}

export async function watchlists(root) {
  const draw = async () => {
    const w = store.get('watchlists'), l = lastWatchlist();
    set(root, html`<div class="head"><div><h1>Watchlists</h1><p>Build as many lists as you like. Each one shows live prices next to both Vault grades.</p></div><div class="acts"><button class="btn" data-new>${icon('plus')}New list</button></div></div>
      <div class="card"><div class="tools">${seg('wl', w.lists.map((x) => [x.id, `${x.name} (${x.symbols.length})`]), l.id)}<span style="flex:1"></span>${symbolBox('Add a symbol')}<button class="ib" data-ren title="Rename list" aria-label="Rename list">${icon('edit')}</button><button class="ib" data-del title="Delete list" aria-label="Delete list">${icon('trash')}</button></div><div data-t>${l.symbols.length ? html`<div class="load"></div>` : empty('This list is empty', 'Search above to add a stock, or tap the star on any stock in the platform.')}</div></div>`);
    symbolSearch($('.searchbox', root), (s) => { if (l.symbols.includes(s)) return toast(`${s} is already here`); store.update('watchlists', (x) => { x.lists.find((y) => y.id === l.id).symbols.push(s); }); draw(); });
    if (!l.symbols.length) return;
    const [rows, qs] = await Promise.all([api(`/rows?s=${encodeURIComponent(l.symbols.join())}`), api(`/quotes?s=${encodeURIComponent(l.symbols.join())}`).catch(() => [])]);
    const m = new Map(rows.map((r) => [r.s, r])), qm = new Map(qs.map((x) => [x.s, x])), el = $('[data-t]', root); if (!el || lastWatchlist().id !== l.id) return;
    const data = l.symbols.map((s) => ({ s, n: qm.get(s)?.name || '', price: qm.get(s)?.price, pct: qm.get(s)?.pct, cap: qm.get(s)?.cap, ...(m.get(s) || {}) }));
    table(el, [{ k: 's', label: 'Company', h: tick }, { k: 'price', label: 'Price', r: 1, h: (r) => lp(r.s, r.price) }, { k: 'pct', label: 'Today', r: 1, h: (r) => lc(r.s, r.pct) }, { k: 'swS', label: 'Swing', h: (r) => grade(r.sw) }, { k: 'ltS', label: 'Long-term', h: (r) => grade(r.lt) }, { k: 'flag', label: 'Status', v: (r) => ({ hard: 3, watch: 2, radar: 1 }[r.flag] || 0), h: (r) => flagTag(r.flag) }, { k: 'dd', label: 'From high', r: 1, h: (r) => fmt.pct(r.dd, 1) }, { k: 'rD', label: 'RSI D', r: 1, h: (r) => rsiCell(r.rD) }, { k: 'rW', label: 'RSI W', r: 1, h: (r) => rsiCell(r.rW) }, { k: 'rM', label: 'RSI M', r: 1, h: (r) => rsiCell(r.rM) }, { k: 'cap', label: 'Mkt cap', r: 1, h: (r) => fmt.big(r.cap) }, { k: 'spark', label: '1 year', nosort: true, h: (r) => spark(r.spark) }, { k: 'x', label: '', nosort: true, h: (r) => html`<button class="ib sm" data-rm="${r.s}" aria-label="Remove ${r.s}">${icon('x')}</button>` }], data, { onRow: (r) => quickView(r.s) });
  };
  onSeg(root, 'wl', (v) => { store.update('watchlists', (w) => { w.active = v; }); draw(); });
  const name = (title, val, cb) => modal(title, html`<form class="pad form"><label class="f full">Name<input name="n" required maxlength="40" value="${val}"></label><div class="acts full" style="justify-content:flex-end"><button class="btn pri">Save</button></div></form>`, (el, close) => { $('input', el).focus(); $('form', el).addEventListener('submit', (e) => { e.preventDefault(); const v = $('input', el).value.trim(); if (v) { cb(v); close(); draw(); } }); });
  on(root, 'click', '[data-new]', () => name('New watchlist', '', (n) => store.update('watchlists', (w) => { const id = uid(); w.lists.push({ id, name: n, symbols: [] }); w.active = id; })));
  on(root, 'click', '[data-ren]', () => name('Rename watchlist', lastWatchlist().name, (n) => store.update('watchlists', (w) => { w.lists.find((l) => l.id === lastWatchlist().id).name = n; })));
  on(root, 'click', '[data-del]', async () => { const l = lastWatchlist(); if (store.get('watchlists').lists.length < 2) return toast('Keep at least one list', true); const { confirmBox } = await import('../core.js'); if (await confirmBox(`Delete ${l.name}?`, `${l.symbols.length} symbols will be removed from this list.`, 'Delete list')) { store.update('watchlists', (w) => { w.lists = w.lists.filter((x) => x.id !== l.id); w.active = w.lists[0].id; }); draw(); } });
  on(root, 'click', '[data-rm]', (b) => { store.update('watchlists', (w) => { const l = w.lists.find((x) => x.id === lastWatchlist().id); l.symbols = l.symbols.filter((s) => s !== b.dataset.rm); }); draw(); });
  await draw();
}
