// Mise en forme des nombres et des dates pour l'affichage (anglais).

export function usd(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a'
  if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`
  if (Math.abs(n) >= 1e3) return `$${(n / 1e3).toFixed(1)}k`
  if (Math.abs(n) >= 1) return `$${n.toFixed(2)}`
  if (n === 0) return '$0'
  return `$${n.toPrecision(3)}`
}

/** Part entre 0 et 1 → pourcentage. */
export function pct(share01: number | null | undefined, digits = 1) {
  if (share01 === null || share01 === undefined || !Number.isFinite(share01) || share01 < 0) return 'n/a'
  const p = share01 * 100
  return `${p < 0.1 && p > 0 ? p.toFixed(2) : p.toFixed(digits)}%`
}

/** Pourcentage déjà exprimé en 0-100 ; -1 = inconnu. */
export function pct100(p: number | null | undefined) {
  if (p === null || p === undefined || !Number.isFinite(p) || p < 0) return 'n/a'
  return `${p.toFixed(1)}%`
}

export function count(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return 'n/a'
  return n.toLocaleString('en-US')
}

export function age(min: number | null | undefined) {
  if (min === null || min === undefined || !Number.isFinite(min) || min < 0) return 'n/a'
  if (min < 60) return `${Math.round(min)} min`
  if (min < 60 * 48) return `${(min / 60).toFixed(1)} h`
  return `${Math.round(min / 60 / 24)} days`
}

export function clock(unixS: number) {
  const d = new Date(unixS * 1000)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function ago(unixS: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unixS))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}

export function short(addr: string | null | undefined, n = 4) {
  if (!addr) return ''
  return addr.length > n * 2 + 2 ? `${addr.slice(0, n)}…${addr.slice(-n)}` : addr
}

/** Atomes → unités, sans perte (bigint), avec `decimals` décimales. */
export function atoms(v: bigint | number | null | undefined, decimals: number) {
  if (v === null || v === undefined) return 'n/a'
  const b = BigInt(v)
  const base = BigInt(10) ** BigInt(decimals)
  const whole = b / base
  const frac = (b % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : `${whole}`
}

/** Unités décimales saisies → atomes (bigint). Lève une erreur lisible si la saisie est invalide. */
export function toAtoms(input: string, decimals: number): bigint {
  const s = input.trim()
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`"${input}" is not a positive number`)
  const [w, f = ''] = s.split('.')
  if (f.length > decimals) throw new Error(`"${input}" has more than ${decimals} decimals`)
  return BigInt(w) * BigInt(10) ** BigInt(decimals) + BigInt(f.padEnd(decimals, '0') || '0')
}

export function price(mantissa: number, exponent: number) {
  const v = mantissa * Math.pow(10, exponent)
  return v >= 1 ? v.toFixed(4) : v.toPrecision(4)
}
