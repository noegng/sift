// Billets « USDC » en caractères, portés depuis apps/web/vault-ascii.js (même géométrie, mêmes glyphes).
// Décoratif : l'argent est là, mais c'est le programme qui le garde. Le calcul ne touche ni au DOM ni au canvas,
// pour que le web (canvas) et le natif (un seul <Text>) partagent exactement le même rendu.

const RAMP = ' .:-=+*o#%@'

type Note = { w: number; h: number; x: number; y: number; sx: number; sy: number; sz: number; p: number }

const NOTES: Note[] = [
  { w: 19, h: 8, x: 0.84, y: 0.18, sx: 0.31, sy: 0.47, sz: 0.11, p: 0.0 },
  { w: 14, h: 6, x: 0.95, y: 0.36, sx: 0.23, sy: 0.38, sz: -0.09, p: 1.7 },
  { w: 11, h: 4.5, x: 0.7, y: 0.07, sx: 0.41, sy: 0.29, sz: 0.07, p: 3.1 },
  { w: 10, h: 4, x: 0.03, y: 0.94, sx: 0.27, sy: 0.52, sz: -0.12, p: 4.4 },
]

/** Motif d'un billet aux coordonnées locales (u, v) dans [-1, 1] : bord, cadre, médaillon « $ », « USDC », « 100 ». */
function glyph(u: number, v: number, w: number, h: number, shade: number): [string, number] {
  const au = Math.abs(u)
  const av = Math.abs(v)
  const cu = u * w
  const cv = v * h
  if (au > 0.96 || av > 0.9) return ['#', 1]
  if ((au > 0.86 && au < 0.9) || (av > 0.74 && av < 0.8)) return ['=', 0.75]
  const rr = (cu / 1.9) ** 2 + cv ** 2
  if (rr < 9 && rr > 6) return ['o', 0.9]
  if (rr <= 6) {
    const s = ['  |  ', ' /$\\ ', '| $ |', ' \\$/ ', '  |  '][Math.max(0, Math.min(4, Math.round(cv) + 2))]
    const c = s[Math.max(0, Math.min(4, Math.round(cu / 1.2) + 2))]
    return [c === ' ' ? '.' : c, 1]
  }
  const word = (txt: string, col0: number, row: number) =>
    Math.round(cv) === row && cu >= col0 && cu < col0 + txt.length ? txt[Math.floor(cu - col0)] : null
  const a = word('USDC', -w * 0.78, Math.round(h * 0.5))
  if (a) return [a, 1]
  const b = word('100', w * 0.55, -Math.round(h * 0.5))
  if (b) return [b, 1]
  const i = Math.max(1, Math.min(RAMP.length - 1, Math.round(shade * (RAMP.length - 1))))
  return [RAMP[i], shade * 0.6]
}

function computeScene(cols: number, rows: number, t: number) {
  const chars = new Array<string>(cols * rows).fill('')
  const level = new Float32Array(cols * rows)
  const depth = new Float32Array(cols * rows).fill(-1e9)

  for (const n of NOTES) {
    const ax = Math.sin(t * n.sx + n.p) * 1.1
    const ay = t * n.sy + n.p
    const az = Math.sin(t * n.sz + n.p) * 0.5
    const cx = Math.cos(ax)
    const sx = Math.sin(ax)
    const cy = Math.cos(ay)
    const sy = Math.sin(ay)
    const cz = Math.cos(az)
    const sz = Math.sin(az)
    const rot = (x: number, y: number, z: number): [number, number, number] => {
      const y1 = y * cx - z * sx
      const z1 = y * sx + z * cx
      const x2 = x * cy + z1 * sy
      const z2 = -x * sy + z1 * cy
      return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2]
    }
    const U = rot(1, 0, 0)
    const V = rot(0, 1, 0)
    const N = rot(0, 0, 1)
    if (Math.abs(N[2]) < 0.06) continue // de profil : invisible
    const shade = 0.25 + 0.75 * Math.abs(N[2] * 0.7 + N[0] * 0.3)
    const ox = n.x * cols + Math.sin(t * 0.07 + n.p) * 3
    const oy = n.y * rows + Math.cos(t * 0.05 + n.p) * 2
    const ext = Math.ceil(Math.max(n.w, n.h * 2)) + 2
    for (let r = Math.max(0, Math.floor(oy - ext / 2)); r < Math.min(rows, oy + ext / 2); r++) {
      for (let c = Math.max(0, Math.floor(ox - ext)); c < Math.min(cols, ox + ext); c++) {
        // point écran (en unités « cellule », y doublé pour des cellules carrées) → intersection avec le plan
        const px = c - ox
        const py = (r - oy) * 2
        const z = -(N[0] * px + N[1] * py) / N[2]
        const u = (U[0] * px + U[1] * py + U[2] * z) / n.w
        const v = (V[0] * px + V[1] * py + V[2] * z) / (n.h * 2)
        if (Math.abs(u) > 1 || Math.abs(v) > 1) continue
        const k = r * cols + c
        if (z < depth[k]) continue
        depth[k] = z
        const [ch, lv] = glyph(u, v, n.w, n.h, shade)
        chars[k] = ch
        level[k] = lv * shade
      }
    }
  }
  return { chars, level }
}

/** Une image de la scène à l'instant `t` (secondes) : `rows` lignes de `cols` caractères. */
export function asciiFrame(cols: number, rows: number, t: number): string[] {
  const { chars } = computeScene(cols, rows, t)
  const out: string[] = []
  for (let r = 0; r < rows; r++) {
    let line = ''
    for (let c = 0; c < cols; c++) line += chars[r * cols + c] || ' '
    out.push(line)
  }
  return out
}

/** La même scène regroupée par bande d'opacité (1..4), comme le canvas du site (4 passes superposées). */
export function asciiBands(cols: number, rows: number, t: number): { line: string[]; alpha: number }[] {
  const { chars, level } = computeScene(cols, rows, t)
  return [1, 2, 3, 4].map((band) => {
    const lines: string[] = []
    for (let r = 0; r < rows; r++) {
      let line = ''
      for (let c = 0; c < cols; c++) {
        const k = r * cols + c
        const on = chars[k] && Math.min(4, Math.max(1, Math.ceil(level[k] * 4))) === band
        line += on ? chars[k] : ' '
      }
      lines.push(line)
    }
    return { line: lines, alpha: 0.12 + band * 0.12 }
  })
}
