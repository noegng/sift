// Registre des répliques devnet : devnetMint → realMint. Fichier JSON hors dépôt par défaut (~/.sift/replicas.json),
// relu quand il change (les scripts du couloir L5 l'écrivent sans redémarrer le serveur).
// Formats acceptés : [{devnetMint, realMint, createdAt}] ou {"<devnetMint>": "<realMint>"}.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Replica } from './types.ts';

export const DEFAULT_REPLICAS_FILE = join(homedir(), '.sift', 'replicas.json');

export interface ReplicaRegistry {
  get(devnetMint: string): Replica | null;
  /** Répliques connues d'un coin réel (pour afficher « réplique devnet de … » dans l'autre sens). */
  byReal(realMint: string): Replica[];
  list(): Replica[];
  add(r: Omit<Replica, 'createdAt'> & { createdAt?: number }): Replica;
}

function parse(raw: unknown): Replica[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((r) => r && typeof r.devnetMint === 'string' && typeof r.realMint === 'string')
      .map((r) => {
        const rep: Replica = { devnetMint: r.devnetMint, realMint: r.realMint, createdAt: Number(r.createdAt) || 0 };
        // Métadonnées du monde de démo (écrites par services/agent/src/world.mjs), conservées telles quelles.
        if (typeof r.symbol === 'string') rep.symbol = r.symbol;
        if (typeof r.market === 'string') rep.market = r.market;
        if (typeof r.description === 'string') rep.description = r.description;
        if (typeof r.staged === 'boolean') rep.staged = r.staged;
        return rep;
      });
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => typeof v === 'string')
      .map(([devnetMint, realMint]) => ({ devnetMint, realMint: realMint as string, createdAt: 0 }));
  }
  return [];
}

/** `file` = null : registre purement en mémoire (tests). */
export function createReplicaRegistry(file: string | null = DEFAULT_REPLICAS_FILE, initial: Replica[] = []): ReplicaRegistry {
  let items: Replica[] = [...initial];
  let mtime = -1;
  const refresh = () => {
    if (!file) return;
    let m: number;
    try {
      m = statSync(file).mtimeMs;
    } catch {
      return; // pas encore de fichier : registre vide (ou initial)
    }
    if (m === mtime) return;
    try {
      items = parse(JSON.parse(readFileSync(file, 'utf8')));
      mtime = m;
    } catch {
      // Fichier en cours d'écriture ou invalide : on garde la dernière version lue.
    }
  };
  return {
    get(devnetMint) {
      refresh();
      return items.find((r) => r.devnetMint === devnetMint) ?? null;
    },
    byReal(realMint) {
      refresh();
      return items.filter((r) => r.realMint === realMint);
    },
    list() {
      refresh();
      return [...items];
    },
    add(r) {
      refresh();
      const rep: Replica = { devnetMint: r.devnetMint, realMint: r.realMint, createdAt: r.createdAt ?? Math.floor(Date.now() / 1000) };
      if (typeof r.symbol === 'string') rep.symbol = r.symbol;
      if (typeof r.market === 'string') rep.market = r.market;
      if (typeof r.description === 'string') rep.description = r.description;
      if (typeof r.staged === 'boolean') rep.staged = r.staged;
      items = [...items.filter((x) => x.devnetMint !== rep.devnetMint), rep];
      if (file) {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(items, null, 2) + '\n');
        mtime = statSync(file).mtimeMs;
      }
      return rep;
    },
  };
}
