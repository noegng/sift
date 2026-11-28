// Accès réseau commun aux sources : fetch injectable, délai maximal, erreurs → état 'error'.
import type { SourceState } from './types.ts';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Résultat d'une source. `data` n'est présent que si state = 'ok'. */
export interface Src<T> {
  state: SourceState;
  data?: T;
  error?: string;
}

export const ok = <T>(data: T): Src<T> => ({ state: 'ok', data });
export const fail = <T>(error: string): Src<T> => ({ state: 'error', error });
export const skipped = <T>(): Src<T> => ({ state: 'skipped' });

export interface HttpOpts {
  fetch?: FetchLike;
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 6000;

/** GET/POST JSON. Ne lève jamais : toute panne devient { state: 'error' }. */
export async function fetchJson<T = unknown>(url: string, opts: HttpOpts & { init?: RequestInit } = {}): Promise<Src<T>> {
  const f = opts.fetch ?? (globalThis.fetch as FetchLike);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    const res = await f(url, {
      ...opts.init,
      headers: { accept: 'application/json', ...(opts.init?.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return fail(`HTTP ${res.status}`);
    const body = (await res.json()) as T;
    return ok(body);
  } catch (e) {
    const err = e as Error;
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return fail(`timeout after ${timeoutMs} ms`);
    return fail(err?.message ?? String(e));
  }
}

/**
 * Limiteur à fenêtre glissante : au plus `max` appels par `windowMs`.
 * RugCheck sans clé annonce `x-rate-limit-limit: 15` (fenêtre courte, mesurée ~1 s le 27/11) :
 * une liste de 30 lancements sans limiteur prend des 429 en rafale.
 */
export function createLimiter(max: number, windowMs = 1000, now: () => number = Date.now) {
  const stamps: number[] = [];
  return async function acquire(): Promise<void> {
    for (;;) {
      const t = now();
      while (stamps.length && t - stamps[0] >= windowMs) stamps.shift();
      if (stamps.length < max) {
        stamps.push(t);
        return;
      }
      await new Promise((r) => setTimeout(r, stamps[0] + windowMs - t + 1));
    }
  };
}
