// Cache mémoire à durée de vie fixe, pour ménager les API gratuites (Jupiter lite, RugCheck, RPC public).
// Par défaut, les erreurs ne sont pas mises en cache : la requête suivante réessaie. Une source qui expire en
// boucle (RugCheck sur un coin mort : 15 s par appel) peut demander `errorTtlMs` : l'échec est gardé ce temps-là
// (jamais un 429, qui se lève vite). Sans danger : une source en erreur donne au mieux un verdict ambre.
import type { Src } from './http.ts';

export interface TtlCache {
  get<T>(key: string, load: () => Promise<Src<T>>, opts?: { errorTtlMs?: number }): Promise<Src<T>>;
  clear(): void;
  size(): number;
}

export function createCache(ttlMs: number, now: () => number = Date.now): TtlCache {
  const store = new Map<string, { at: number; ttl: number; value: Src<unknown> }>();
  // Requêtes en vol partagées : 10 appels simultanés au même mint = 1 appel réseau.
  const inflight = new Map<string, Promise<Src<unknown>>>();
  return {
    async get<T>(key: string, load: () => Promise<Src<T>>, opts: { errorTtlMs?: number } = {}): Promise<Src<T>> {
      const hit = store.get(key);
      if (hit && now() - hit.at < hit.ttl) return hit.value as Src<T>;
      const pending = inflight.get(key);
      if (pending) return pending as Promise<Src<T>>;
      const p = load().then((value) => {
        if (value.state === 'ok') store.set(key, { at: now(), ttl: ttlMs, value });
        else if ((opts.errorTtlMs ?? 0) > 0 && !/\b429\b/.test(String((value as { error?: unknown }).error ?? '')))
          store.set(key, { at: now(), ttl: opts.errorTtlMs!, value });
        return value;
      }).finally(() => inflight.delete(key));
      inflight.set(key, p as Promise<Src<unknown>>);
      return p;
    },
    clear() { store.clear(); },
    size() { return store.size; },
  };
}
