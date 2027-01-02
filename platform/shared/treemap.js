/** Squarified treemap. items: [{ v, ... }] largest first. Returns the same items with x, y, w, h inside the given box. */
export function squarify(items, x, y, w, h) {
  const list = items.filter((i) => i.v > 0), total = list.reduce((a, i) => a + i.v, 0), out = [];
  if (!total || w <= 0 || h <= 0) return out;
  const k = (w * h) / total; let i = 0;
  while (i < list.length) {
    const side = Math.min(w, h), worst = (sum, lo, hi) => Math.max((side * side * hi) / (sum * sum), (sum * sum) / (side * side * lo));
    let j = i, sum = 0, lo = Infinity, hi = 0, best = Infinity;
    while (j < list.length) { const a = list[j].v * k, s = sum + a, l = Math.min(lo, a), m = Math.max(hi, a), r = worst(s, l, m); if (r > best) break; best = r; sum = s; lo = l; hi = m; j++; }
    const depth = sum / side; let p = 0;
    for (; i < j; i++) { const len = (list[i].v * k) / depth; out.push(w >= h ? { ...list[i], x, y: y + p, w: depth, h: len } : { ...list[i], x: x + p, y, w: len, h: depth }); p += len; }
    if (w >= h) { x += depth; w -= depth; } else { y += depth; h -= depth; }
  }
  return out;
}
