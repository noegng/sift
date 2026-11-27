// Journal des décisions de l'agent (JSONL, hors dépôt par défaut : ~/.sift/activity.jsonl).
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { JournalEvent, JournalKind } from './types.ts';

export const DEFAULT_ACTIVITY_FILE = join(homedir(), '.sift', 'activity.jsonl');
const KINDS: JournalKind[] = ['buy', 'sell', 'refused', 'approval', 'kill'];

export interface Journal {
  /** Les plus récents en premier. */
  list(limit?: number): JournalEvent[];
  append(e: JournalEvent): JournalEvent;
}

/** Valide un événement reçu par POST /activity. Renvoie un message d'erreur (anglais) ou l'événement normalisé. */
export function parseEvent(body: unknown, now = Math.floor(Date.now() / 1000)): JournalEvent | string {
  if (!body || typeof body !== 'object') return 'body must be a JSON object';
  const b = body as Record<string, unknown>;
  if (!KINDS.includes(b.kind as JournalKind)) return `kind must be one of ${KINDS.join(', ')}`;
  if (typeof b.mint !== 'string' || b.mint.length < 32 || b.mint.length > 44) return 'mint must be a base58 address';
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const verdict = b.verdict === 0 || b.verdict === 1 || b.verdict === 2 ? b.verdict : null;
  const reasons = Array.isArray(b.reasons) ? b.reasons.filter((r) => typeof r === 'string').slice(0, 32) as string[] : [];
  const signature = typeof b.signature === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,100}$/.test(b.signature) ? b.signature : null;
  return {
    t: num(b.t) ?? now,
    kind: b.kind as JournalKind,
    mint: b.mint,
    size: num(b.size) ?? 0,
    price: num(b.price),
    verdict,
    reasons,
    signature,
    message: typeof b.message === 'string' ? b.message.slice(0, 1000) : '',
  };
}

/** `file` = null : journal en mémoire (tests). */
export function createJournal(file: string | null = DEFAULT_ACTIVITY_FILE): Journal {
  const mem: JournalEvent[] = [];
  const readAll = (): JournalEvent[] => {
    if (!file) return mem;
    let raw: string;
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      return [];
    }
    const out: JournalEvent[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        // ligne tronquée : ignorée
      }
    }
    return out;
  };
  return {
    list(limit = 100) {
      return readAll().slice(-limit).reverse();
    },
    append(e) {
      if (!file) mem.push(e);
      else {
        mkdirSync(dirname(file), { recursive: true });
        appendFileSync(file, JSON.stringify(e) + '\n');
      }
      return e;
    },
  };
}
