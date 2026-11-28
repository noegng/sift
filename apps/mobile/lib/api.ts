// Client HTTP du serveur de risque (services/risk). Types = ceux du serveur, importés en type seul.
import type { FeedList, FeedResponse, JournalEvent, Replica, TokenView } from '@risk-types'

export type { FeedItem, FeedList, FeedResponse, JournalEvent, TokenView, Reason, Replica } from '@risk-types'

/** Réponse de GET /health ; champs facultatifs lus avec prudence (le serveur évolue). */
export interface HealthResponse {
  ok?: boolean
  service?: string
  version?: string
  oracle?: string | null
  bot?: string | null
  agent?: string | null
  owner?: string | null
  market?: string | null
  markets?: string[]
  time?: number
}

export interface WorldResponse {
  owner?: string | null
  vault?: string | null
  config?: string | null
  bot?: string | null
  oracle?: string | null
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const TIMEOUT_MS = 12000

async function getJson<T>(base: string, path: string): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${base}${path}`, { signal: ctrl.signal, headers: { accept: 'application/json' } })
    const body = await res.json().catch(() => null)
    if (!res.ok) {
      const msg = body && typeof body === 'object' && 'error' in body ? String(body.error) : `HTTP ${res.status}`
      throw new ApiError(msg, res.status)
    }
    return body as T
  } catch (e) {
    if (e instanceof ApiError) throw e
    // Échec fermé : on le dit clairement, on n'invente aucune donnée.
    throw new ApiError(`Risk server unreachable at ${base} (${e instanceof Error ? e.message : String(e)})`, 0)
  } finally {
    clearTimeout(timer)
  }
}

async function postJson<T>(base: string, path: string, payload: unknown): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    })
    const body = await res.json().catch(() => null)
    if (!res.ok) {
      const msg = body && typeof body === 'object' && 'error' in body ? String(body.error) : `HTTP ${res.status}`
      throw new ApiError(msg, res.status)
    }
    return body as T
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError(`Risk server unreachable at ${base} (${e instanceof Error ? e.message : String(e)})`, 0)
  } finally {
    clearTimeout(timer)
  }
}

export interface SandboxFundResponse {
  signature: string
  lamports: number
  explorer: string
}

export const api = {
  health: (base: string) => getJson<HealthResponse>(base, '/health'),
  world: (base: string) => getJson<WorldResponse>(base, '/world'),
  feed: (base: string, list: FeedList) => getJson<FeedResponse>(base, `/feed?list=${list}`),
  token: (base: string, mint: string) => getJson<TokenView>(base, `/token/${encodeURIComponent(mint)}`),
  replicas: (base: string) => getJson<Replica[]>(base, '/replicas'),
  sandboxFund: (base: string, owner: string) => postJson<SandboxFundResponse>(base, '/demo/sandbox/fund', { owner }),
  activity: async (base: string, limit = 100): Promise<JournalEvent[]> => {
    const body = await getJson<JournalEvent[] | { events?: JournalEvent[] }>(base, `/activity?limit=${limit}`)
    return Array.isArray(body) ? body : (body.events ?? [])
  },
}
