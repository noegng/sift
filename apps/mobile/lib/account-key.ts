// Le compte MWA relu depuis le stockage au redémarrage n'est plus une instance de PublicKey :
// selon le cas c'est une chaîne, des octets ou un objet sérialisé. On le ramène toujours à un PublicKey.
import { PublicKey } from '@solana/web3.js'

export function toPublicKey(v: unknown): PublicKey | null {
  if (!v) return null
  if (v instanceof PublicKey) return v
  try {
    if (typeof v === 'string') return new PublicKey(v)
    if (v instanceof Uint8Array || Array.isArray(v)) return new PublicKey(v as Uint8Array)
    const o = v as { toBase58?: () => string; toString?: () => string; _bn?: unknown }
    if (typeof o.toBase58 === 'function') return new PublicKey(o.toBase58())
    if (o._bn !== undefined) return new PublicKey(o as unknown as PublicKey)
    const s = typeof o.toString === 'function' ? o.toString() : ''
    return s && s !== '[object Object]' ? new PublicKey(s) : null
  } catch {
    return null
  }
}

/** Clé publique du compte connecté, quelle que soit la forme sous laquelle le provider la rend. */
export function accountKey(account: unknown): PublicKey | null {
  const a = account as { publicKey?: unknown; address?: unknown } | null
  return toPublicKey(a?.publicKey) ?? toPublicKey(a?.address)
}
