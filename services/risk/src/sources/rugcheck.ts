// RugCheck, résumé du rapport (gratuit, sans clé, ~80 ms). Champs : spikes/risk-feed/rugcheck_summary.txt.
import { fetchJson, fail, ok, type HttpOpts, type Src } from '../http.ts';

export const RUGCHECK_BASE = 'https://api.rugcheck.xyz/v1';

export interface RcRisk {
  name: string;
  value?: string;
  description?: string;
  score?: number;
  level?: string; // 'danger' | 'warn' | 'info'
}

export interface RcSummary {
  tokenProgram?: string;
  tokenType?: string;
  risks: RcRisk[] | null;
  score?: number;
  score_normalised?: number;
  lpLockedPct?: number;
}

export interface RugcheckOpts extends HttpOpts {
  baseUrl?: string;
  /** Attendu avant chaque appel (limiteur partagé, voir createLimiter). */
  acquire?: () => Promise<void>;
  /** Délai avant l'unique nouvel essai après un HTTP 429 (défaut 1100 ms). */
  retryDelayMs?: number;
}

export function summaryUrl(mint: string, baseUrl = RUGCHECK_BASE): string {
  return `${baseUrl}/tokens/${encodeURIComponent(mint)}/report/summary`;
}

/** Une réponse sans champ `risks` est traitée comme une erreur (échec fermé), pas comme « aucun risque ». */
export async function fetchSummary(mint: string, opts: RugcheckOpts = {}): Promise<Src<RcSummary>> {
  await opts.acquire?.();
  let r = await fetchJson<unknown>(summaryUrl(mint, opts.baseUrl), opts);
  if (r.state === 'error' && r.error === 'HTTP 429') {
    await new Promise((res) => setTimeout(res, opts.retryDelayMs ?? 1100));
    await opts.acquire?.();
    r = await fetchJson<unknown>(summaryUrl(mint, opts.baseUrl), opts);
  }
  if (r.state !== 'ok') return r as Src<RcSummary>;
  const d = r.data as Partial<RcSummary> | null;
  if (!d || typeof d !== 'object' || !('risks' in d)) return fail('unexpected RugCheck response (no risks field)');
  if (d.risks !== null && !Array.isArray(d.risks)) return fail('unexpected RugCheck response (risks is not a list)');
  return ok(d as RcSummary);
}
