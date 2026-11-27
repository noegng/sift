// Cache mémoire à durée de vie fixe, pour ménager les API gratuites (Jupiter lite, RugCheck, RPC public).
// Les erreurs ne sont pas mises en cache : la requête suivante réessaie.
import type { Src } from './http.ts';

export interface TtlCache {
  get<T>(key: string, load: () => Promise<Src<T>>): Promise<Src<T>>;
  clear(): void;
  size(): number;
}

export function createCache(ttlMs: number, now: () => number = Date.now): TtlCache {
  const store = new Map<string, { at: number; value: Src<unknown> }>();
  // Requêtes en vol partagées : 10 appels simultanés au même mint = 1 appel réseau.
  const inflight = new Map<string, Promise<Src<unknown>>>();
  return {
    async get<T>(key: string, load: () => Promise<Src<T>>): Promise<Src<T>> {
      const hit = store.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.value as Src<T>;
      const pending = inflight.get(key);
      if (pending) return pending as Promise<Src<T>>;
      const p = load().then((value) => {
        if (value.state === 'ok') store.set(key, { at: now(), value });
        return value;
      }).finally(() => inflight.delete(key));
      inflight.set(key, p as Promise<Src<unknown>>);
      return p;
    },
    clear() { store.clear(); },
    size() { return store.size; },
  };
}
