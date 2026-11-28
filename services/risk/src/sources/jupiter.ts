// Jupiter Tokens v2 (lite-api, gratuit, sans clé). URLs et champs : spikes/risk-feed/feeds_summary.txt.
import { fetchJson, fail, ok, type HttpOpts, type Src } from '../http.ts';
import type { FeedList } from '../types.ts';

export const JUPITER_BASE = 'https://lite-api.jup.ag/tokens/v2';

export interface JupStats {
  priceChange?: number;
  buyVolume?: number;
  sellVolume?: number;
  buyOrganicVolume?: number;
  sellOrganicVolume?: number;
  numBuys?: number;
  numSells?: number;
  numTraders?: number;
  numOrganicBuyers?: number;
  numNetBuyers?: number;
}

/** Sous-ensemble des champs utilisés (la réponse en contient d'autres). */
export interface JupToken {
  id: string;
  name?: string;
  symbol?: string;
  icon?: string | null;
  decimals?: number;
  tokenProgram?: string;
  launchpad?: string | null;
  holderCount?: number;
  usdPrice?: number;
  liquidity?: number;
  mcap?: number;
  isVerified?: boolean;
  tags?: string[];
  organicScore?: number;
  organicScoreLabel?: string;
  firstPool?: { id?: string; createdAt?: string };
  createdAt?: string;
  audit?: {
    mintAuthorityDisabled?: boolean;
    freezeAuthorityDisabled?: boolean;
    topHoldersPercentage?: number;
    devBalancePercentage?: number;
    devMints?: number;
  };
  stats5m?: JupStats;
  stats1h?: JupStats;
  stats6h?: JupStats;
  stats24h?: JupStats;
}

export interface JupiterOpts extends HttpOpts {
  baseUrl?: string;
}

const LIST_PATH: Record<FeedList, string> = {
  trending1h: '/toptrending/1h?limit=50',
  trending5m: '/toptrending/5m?limit=50',
  recent: '/recent',
};

export function isFeedList(s: unknown): s is FeedList {
  return s === 'trending1h' || s === 'trending5m' || s === 'recent';
}

export function listUrl(list: FeedList, baseUrl = JUPITER_BASE): string {
  return baseUrl + LIST_PATH[list];
}

export async function fetchList(list: FeedList, opts: JupiterOpts = {}): Promise<Src<JupToken[]>> {
  const r = await fetchJson<unknown>(listUrl(list, opts.baseUrl), opts);
  if (r.state !== 'ok') return r as Src<JupToken[]>;
  if (!Array.isArray(r.data)) return fail('unexpected Jupiter response (not an array)');
  return ok((r.data as JupToken[]).filter((t) => t && typeof t.id === 'string'));
}

/** Recherche par mint. Token inconnu de Jupiter → { state: 'ok', data: null } (le verdict passe en ambre). */
export async function fetchToken(mint: string, opts: JupiterOpts = {}): Promise<Src<JupToken | null>> {
  const url = `${opts.baseUrl ?? JUPITER_BASE}/search?query=${encodeURIComponent(mint)}`;
  const r = await fetchJson<unknown>(url, opts);
  if (r.state !== 'ok') return r as Src<JupToken | null>;
  if (!Array.isArray(r.data)) return fail('unexpected Jupiter response (not an array)');
  const hit = (r.data as JupToken[]).find((t) => t?.id === mint) ?? null;
  return ok(hit);
}
