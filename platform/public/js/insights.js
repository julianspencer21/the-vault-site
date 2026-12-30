// Rule-based portfolio review. Works without an AI key; every finding is arithmetic on the holdings.
import { fmt } from './core.js';

export function valueHoldings(holdings, quotes, rows) {
  const v = holdings.map((h) => { const q = quotes.get(h.symbol), r = rows.get(h.symbol), price = q?.price ?? r?.price ?? null, value = price == null ? null : price * h.shares; return { ...h, name: q?.name || r?.n || h.symbol, sec: r?.sec || (q?.type && q.type !== 'EQUITY' ? q.type : 'Other'), price, pct: q?.pct ?? null, value, day: q?.chg != null ? q.chg * h.shares : null, gain: value == null ? null : value - h.cost * h.shares, gainPct: price == null || !h.cost ? null : (price / h.cost - 1) * 100, row: r || null }; });
  const total = v.reduce((a, x) => a + (x.value || 0), 0);
  return { total, day: v.reduce((a, x) => a + (x.day || 0), 0), cost: v.reduce((a, x) => a + (x.value == null ? 0 : x.cost * x.shares), 0), list: v.map((x) => ({ ...x, weight: total && x.value != null ? (x.value / total) * 100 : 0 })), missing: v.filter((x) => x.value == null).length };
}
const PTS = { A: 4, B: 3, C: 2, D: 1, F: 0 };
export function portfolioReview(p, candidates = []) {
  const out = [], L = p.list.filter((x) => x.value != null).sort((a, b) => b.weight - a.weight);
  if (!L.length) return { score: null, out };
  const top = L[0], secs = {}; for (const x of L) secs[x.sec] = (secs[x.sec] || 0) + x.weight;
  const [sec, sw] = Object.entries(secs).sort((a, b) => b[1] - a[1])[0];
  const rated = L.filter((x) => PTS[x.row?.lt] != null), w = rated.reduce((a, x) => a + x.weight, 0), gpa = w ? rated.reduce((a, x) => a + PTS[x.row.lt] * x.weight, 0) / w : null;
  if (gpa != null) out.push({ tone: gpa >= 3 ? 'good' : gpa >= 2 ? 'info' : 'warn', title: `Average long-term grade: ${'FDCBA'[Math.round(gpa)]}`, text: `Weighted by position size across ${rated.length} rated holding${rated.length === 1 ? '' : 's'}.` });
  if (top.weight > 25 && L.length > 1) out.push({ tone: 'warn', title: `${top.symbol} is ${top.weight.toFixed(0)}% of the portfolio`, text: `A 30% drop in this one stock would take ${(top.weight * 0.3).toFixed(1)}% off your total. Many managers cap single names near 10-15%.` });
  if (sw > 45 && L.length > 2 && sec !== 'Other') out.push({ tone: 'warn', title: `${sw.toFixed(0)}% sits in ${sec}`, text: 'These holdings tend to fall together. Adding other sectors would spread that risk.' });
  if (L.length < 5) out.push({ tone: 'info', title: `Only ${L.length} position${L.length === 1 ? '' : 's'}`, text: 'Results will depend heavily on single-company news.' });
  const weak = L.filter((x) => ['D', 'F'].includes(x.row?.lt)); if (weak.length) out.push({ tone: 'warn', title: `${weak.length} weak-graded holding${weak.length === 1 ? '' : 's'}`, text: `${weak.slice(0, 5).map((x) => `${x.symbol} (${x.row.lt}, ${x.weight.toFixed(0)}%)`).join(', ')}. Check that your reason for owning them still holds.` });
  const add = L.filter((x) => ['A', 'B'].includes(x.row?.lt) && x.row.dd <= -20 && x.weight < 15).sort((a, b) => a.row.dd - b.row.dd); if (add.length) out.push({ tone: 'good', title: 'Quality on sale that you already own', text: `${add.slice(0, 4).map((x) => `${x.symbol} (${x.row.lt}, ${fmt.pct(x.row.dd, 0)} from high)`).join(', ')}.` });
  const own = new Set(L.map((x) => x.symbol)), ideas = candidates.filter((r) => !own.has(r.s) && r.lt === 'A' && r.dd <= -15 && (secs[r.sec] || 0) < 15).sort((a, b) => b.ltS - a.ltS).slice(0, 4);
  if (ideas.length) out.push({ tone: 'info', title: 'A-graded names in sectors you are light on', text: `${ideas.map((r) => `${r.s} (${r.sec})`).join(', ')}. Starting points for research, not recommendations.`, href: '#/long-term', cta: 'See all grades' });
  let score = 100; score -= Math.max(0, top.weight - 15) * 0.9; score -= Math.max(0, sw - 35) * 0.6; score -= Math.max(0, 8 - L.length) * 3; if (gpa != null) score -= (4 - gpa) * 11;
  return { score: Math.max(0, Math.round(score)), out, sectors: Object.entries(secs).sort((a, b) => b[1] - a[1]), gpa };
}
