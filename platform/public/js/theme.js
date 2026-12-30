// Runs before first paint so the saved theme never flashes.
(function () {
  var s = {};
  try { s = JSON.parse(localStorage.getItem('vault:ui') || '{}'); } catch (e) { /* storage blocked */ }
  var t = s.theme || 'dark', r = document.documentElement;
  r.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
  r.dataset.density = s.density || 'comfortable';
  r.dataset.updown = s.updown || 'green';
})();
