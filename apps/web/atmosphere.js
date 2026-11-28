// Atmosphère commune à toutes les pages : points fixes, plaque sombre en perspective (grille + anneau) qui pivote
// avec le défilement, grain par-dessus le contenu. Purement décoratif (aria-hidden, pointer-events: none).
(() => {
  const layers = [
    ['atmo-dots', ''],
    ['atmo-plane', '<div class="atmo-plane-inner"><i class="atmo-ring"></i><i class="atmo-ring r2"></i></div>'],
    ['atmo-vignette', ''],
    ['atmo-grain', ''],
  ];
  for (const [cls, html] of layers) {
    const d = document.createElement('div');
    d.className = cls;
    d.setAttribute('aria-hidden', 'true');
    d.innerHTML = html;
    document.body.prepend(d);
  }
  const root = document.documentElement;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let ticking = false;
  const update = () => {
    ticking = false;
    const max = Math.max(1, root.scrollHeight - innerHeight);
    const p = Math.min(1, scrollY / max);
    root.style.setProperty('--atmo-turn', `${(-28 + p * 64).toFixed(2)}deg`);
    root.style.setProperty('--atmo-tilt', `${(62 - p * 10).toFixed(2)}deg`);
    root.style.setProperty('--atmo-progress', p.toFixed(4));
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', update);
  update();
})();
