// Billets « USDC » en 3D rendus en caractères, qui dérivent derrière la section du coffre : l'argent est là,
// mais c'est le programme qui le garde. Canvas 2D, grille de caractères, 4 niveaux d'opacité. Décoratif.
export function mountVaultAscii(canvas) {
  const ctx = canvas.getContext('2d');
  const RAMP = ' .:-=+*o#%@';
  const CW = 7.8, CH = 14; // cellule : avance de JetBrains Mono à 13 px (0,6 em) × interligne
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cols = 0, rows = 0, dpr = 1, chars = [], level = [], depth = [], running = false, raf = 0, t0 = performance.now();

  // Billets : demi-largeur, demi-hauteur (en cellules), position, vitesses de rotation, phase.
  const notes = [
    { w: 19, h: 8, x: 0.84, y: 0.18, sx: 0.31, sy: 0.47, sz: 0.11, p: 0.0 },
    { w: 14, h: 6, x: 0.95, y: 0.36, sx: 0.23, sy: 0.38, sz: -0.09, p: 1.7 },
    { w: 11, h: 4.5, x: 0.70, y: 0.07, sx: 0.41, sy: 0.29, sz: 0.07, p: 3.1 },
    { w: 10, h: 4, x: 0.03, y: 0.94, sx: 0.27, sy: 0.52, sz: -0.12, p: 4.4 },
  ];

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    cols = Math.ceil(r.width / CW);
    rows = Math.ceil(r.height / CH);
    chars = new Array(cols * rows);
    level = new Float32Array(cols * rows);
    depth = new Float32Array(cols * rows);
  }

  // Motif d'un billet aux coordonnées locales (u, v) dans [-1, 1] : bord, cadre intérieur, « $ » central, « USDC ».
  function glyph(u, v, w, h, shade) {
    const au = Math.abs(u), av = Math.abs(v);
    const cu = u * w, cv = v * h; // en cellules
    if (au > 0.96 || av > 0.9) return ['#', 1];
    if ((au > 0.86 && au < 0.9) || (av > 0.74 && av < 0.8)) return ['=', 0.75];
    const rr = (cu / 1.9) ** 2 + cv ** 2; // médaillon central (cellules ~2x plus hautes que larges)
    if (rr < 9 && rr > 6) return ['o', 0.9];
    if (rr <= 6) {
      const s = ['  |  ', ' /$\\ ', '| $ |', ' \\$/ ', '  |  '][Math.max(0, Math.min(4, Math.round(cv) + 2))];
      const c = s[Math.max(0, Math.min(4, Math.round(cu / 1.2) + 2))];
      return [c === ' ' ? '.' : c, 1];
    }
    // « USDC » dans le coin bas gauche, « 100 » en haut à droite
    const word = (txt, col0, row) => (Math.round(cv) === row && cu >= col0 && cu < col0 + txt.length ? txt[Math.floor(cu - col0)] : null);
    const a = word('USDC', -w * 0.78, Math.round(h * 0.5));
    if (a) return [a, 1];
    const b = word('100', w * 0.55, -Math.round(h * 0.5));
    if (b) return [b, 1];
    const i = Math.max(1, Math.min(RAMP.length - 1, Math.round(shade * (RAMP.length - 1))));
    return [RAMP[i], shade * 0.6];
  }

  function frame(now) {
    const t = (now - t0) / 1000;
    chars.fill('');
    level.fill(0);
    depth.fill(-1e9);
    for (const n of notes) {
      const ax = Math.sin(t * n.sx + n.p) * 1.1, ay = t * n.sy + n.p, az = Math.sin(t * n.sz + n.p) * 0.5;
      // axes du billet après rotation (X puis Y puis Z)
      const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
      const rot = (x, y, z) => {
        let y1 = y * cx - z * sx, z1 = y * sx + z * cx;
        let x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
        return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2];
      };
      const U = rot(1, 0, 0), V = rot(0, 1, 0), N = rot(0, 0, 1);
      if (Math.abs(N[2]) < 0.06) continue; // de profil : invisible
      const shade = 0.25 + 0.75 * Math.abs(N[2] * 0.7 + N[0] * 0.3);
      const ox = n.x * cols + Math.sin(t * 0.07 + n.p) * 3, oy = n.y * rows + Math.cos(t * 0.05 + n.p) * 2;
      const ext = Math.ceil(Math.max(n.w, n.h * 2)) + 2;
      for (let r = Math.max(0, Math.floor(oy - ext / 2)); r < Math.min(rows, oy + ext / 2); r++) {
        for (let c = Math.max(0, Math.floor(ox - ext)); c < Math.min(cols, ox + ext); c++) {
          // point écran (en unités « cellule », y doublé pour des cellules carrées) → intersection avec le plan
          const px = c - ox, py = (r - oy) * 2;
          const z = -(N[0] * px + N[1] * py) / N[2];
          const u = (U[0] * px + U[1] * py + U[2] * z) / n.w;
          const v = (V[0] * px + V[1] * py + V[2] * z) / (n.h * 2);
          if (Math.abs(u) > 1 || Math.abs(v) > 1) continue;
          const k = r * cols + c;
          if (z < depth[k]) continue;
          depth[k] = z;
          const [ch, lv] = glyph(u, v, n.w, n.h, shade);
          chars[k] = ch;
          level[k] = lv * shade;
        }
      }
    }
    draw();
    if (running && !reduce) raf = requestAnimationFrame(frame);
  }

  function draw() {
    const color = document.documentElement.dataset.theme === 'light' ? '#178a50' : '#7ee0a6';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '13px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;
    for (let band = 1; band <= 4; band++) {
      ctx.globalAlpha = 0.12 + band * 0.12;
      for (let r = 0; r < rows; r++) {
        let line = '', any = false;
        for (let c = 0; c < cols; c++) {
          const k = r * cols + c;
          const on = chars[k] && Math.min(4, Math.max(1, Math.ceil(level[k] * 4))) === band;
          line += on ? chars[k] : ' ';
          any ||= on;
        }
        if (any) ctx.fillText(line, 0, r * CH);
      }
    }
    ctx.globalAlpha = 1;
  }

  resize();
  new ResizeObserver(() => { resize(); if (!running) frame(performance.now()); }).observe(canvas);
  const io = new IntersectionObserver(([e]) => {
    const vis = e.isIntersecting;
    if (vis && !running) { running = true; raf = requestAnimationFrame(frame); }
    if (!vis && running) { running = false; cancelAnimationFrame(raf); }
  }, { rootMargin: '120px' });
  io.observe(canvas);
  frame(performance.now());
}
