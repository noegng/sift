// Moteur du serveur de risque : sources + cache + registre des répliques → verdicts, liste, attestation.
// Aucune dépendance au transport HTTP (server.ts) : testable avec un fetch simulé.
import { createCache, type TtlCache } from './cache.ts';
import { createLimiter, ok, skipped, type FetchLike, type Src } from './http.ts';
import { fetchList, fetchToken, JUPITER_BASE, type JupToken } from './sources/jupiter.ts';
import { fetchSummary, RUGCHECK_BASE, type RcSummary } from './sources/rugcheck.ts';
import { isOffensive } from './names.ts';
import { DEVNET_RPC, fetchMint, MAINNET_RPC, type MintInfo } from './sources/rpc.ts';
import { computeVerdict, summarize } from './verdict.ts';
import { attest, priceToManifest, reasonsHash, type Oracle, type PriceManifest } from './attest.ts';
import { canonicalReasons } from '../../../packages/contracts/src/attestation.ts';
import { createReplicaRegistry, type ReplicaRegistry } from './replicas.ts';
import type { AttestationResponse, FeedCounts, FeedItem, FeedList, FeedResponse, TokenDetails, TokenMeta, TokenView, Verdict } from './types.ts';

export interface RiskConfig {
  fetch?: FetchLike;
  timeoutMs?: number;
  /** Durée pendant laquelle un échec RugCheck (hors 429) est gardé, 0 pour toujours réessayer. Défaut 120 s. */
  rugcheckErrorTtlMs?: number;
  /** Durée du cache mémoire, 30 à 60 s conseillé. */
  cacheTtlMs?: number;
  jupiterBase?: string;
  rugcheckBase?: string;
  mainnetRpc?: string;
  devnetRpc?: string;
  replicas?: ReplicaRegistry;
  /** Décimales du « USDC » de devnet (quote des marchés Manifest). */
  quoteDecimals?: number;
  /** Appels RugCheck simultanés pendant la construction d'une liste. */
  concurrency?: number;
  /** Appels RugCheck par seconde au plus (l'API sans clé en annonce 15). */
  rugcheckPerSecond?: number;
  /** Délai avant le nouvel essai après un 429 RugCheck. */
  rugcheckRetryMs?: number;
  /** Horloge en ms (tests). */
  now?: () => number;
  oracle?: Oracle | null;
  attestTtlS?: number;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Evaluation {
  verdict: Verdict;
  token: JupToken | null;
  rugcheck: Src<RcSummary>;
  rpc: Src<MintInfo>;
  replicaRpc: Src<MintInfo> | null;
}

export interface AttestRequest {
  mint: string;
  config: string;
  priceMantissa?: number;
  priceExponent?: number;
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  });
  await Promise.all(workers);
  return out;
}

export function createRiskService(cfg: RiskConfig = {}) {
  const now = cfg.now ?? Date.now;
  const http = { fetch: cfg.fetch, timeoutMs: cfg.timeoutMs };
  const cache: TtlCache = createCache(cfg.cacheTtlMs ?? 45_000, now);
  const replicas = cfg.replicas ?? createReplicaRegistry();
  const quoteDecimals = cfg.quoteDecimals ?? 6;
  const rcAcquire = createLimiter(cfg.rugcheckPerSecond ?? 8, 1000);

  const jupToken = (mint: string) =>
    cache.get<JupToken | null>(`jup:${mint}`, () => fetchToken(mint, { ...http, baseUrl: cfg.jupiterBase ?? JUPITER_BASE }));
  const rugcheck = (mint: string) =>
    cache.get<RcSummary>(`rc:${mint}`, () => fetchSummary(mint, { ...http, baseUrl: cfg.rugcheckBase ?? RUGCHECK_BASE, acquire: rcAcquire, retryDelayMs: cfg.rugcheckRetryMs }), { errorTtlMs: cfg.rugcheckErrorTtlMs ?? 120_000 });
  const mainnetMint = (mint: string) =>
    cache.get<MintInfo>(`rpcm:${mint}`, () => fetchMint(mint, { ...http, url: cfg.mainnetRpc ?? MAINNET_RPC }));
  const devnetMint = (mint: string) =>
    cache.get<MintInfo>(`rpcd:${mint}`, () => fetchMint(mint, { ...http, url: cfg.devnetRpc ?? DEVNET_RPC }));
  const list = (l: FeedList) =>
    cache.get<JupToken[]>(`list:${l}`, () => fetchList(l, { ...http, baseUrl: cfg.jupiterBase ?? JUPITER_BASE }));

  function meta(t: JupToken | null, realMint: string): TokenMeta {
    const reps = replicas.byReal(realMint).map((r) => r.devnetMint);
    return {
      symbol: t?.symbol ?? '',
      name: t?.name ?? '',
      icon: t?.icon ?? null,
      isVerified: t?.isVerified === true,
      usdPrice: t?.usdPrice ?? 0,
      liquidity: t?.liquidity ?? 0,
      ...(reps.length ? { replicas: reps, hasReplica: true } : {}),
    };
  }

  /** Verdict complet d'un mint : réplique → données du coin réel + droits de la réplique sur devnet. */
  async function evaluate(mint: string): Promise<Evaluation> {
    const rep = replicas.get(mint);
    const real = rep?.realMint ?? mint;
    const [token, rpc, replicaRpc] = await Promise.all([
      jupToken(real),
      mainnetMint(real),
      rep ? devnetMint(mint) : Promise.resolve(null),
    ]);
    const t = token.state === 'ok' ? token.data ?? null : null;
    // Actif vérifié : RugCheck n'est pas consulté (verdict.py ne le lit pas non plus).
    const rc: Src<RcSummary> = t?.isVerified ? skipped() : await rugcheck(real);
    const verdict = computeVerdict({
      mint,
      replicaOf: rep ? real : null,
      token,
      rugcheck: rc,
      rpc,
      replicaRpc: replicaRpc ?? undefined,
      now: now(),
    });
    return { verdict, token: t, rugcheck: rc, rpc, replicaRpc };
  }

  async function token(mint: string): Promise<TokenView> {
    const e = await evaluate(mint);
    const rep = replicas.get(mint) ?? null;
    const rc = e.rugcheck.state === 'ok' ? e.rugcheck.data! : null;
    const info = e.replicaRpc?.state === 'ok' ? e.replicaRpc.data! : e.rpc.state === 'ok' ? e.rpc.data! : null;
    const t = e.token;
    // Preuve cryptographique : le hash des raisons est celui qui entre dans l'attestation de 115 octets.
    const canonical = canonicalReasons(e.verdict.reasons);
    const details: TokenDetails = {
      organicScore: t?.organicScore ?? null,
      organicScoreLabel: t?.organicScoreLabel ?? null,
      numTraders1h: t?.stats1h?.numTraders ?? null,
      numOrganicBuyers1h: t?.stats1h?.numOrganicBuyers ?? null,
      launchpad: t?.launchpad ?? null,
      devMints: t?.audit?.devMints ?? null,
      tokenProgram: info?.owner ?? t?.tokenProgram ?? null,
      decimals: info?.decimals ?? t?.decimals ?? null,
      rugcheckScore: rc?.score_normalised ?? null,
      lpLockedPct: rc?.lpLockedPct ?? null,
      tags: t?.tags ?? [],
      market: rep?.market ?? null,
      description: rep?.description || null,
      staged: rep?.staged === true,
      reasonsHash: Buffer.from(reasonsHash(e.verdict.reasons)).toString('hex'),
      canonicalReasonsJson: canonical,
    };
    return { ...e.verdict, ...meta(t, e.verdict.replicaOf ?? mint), details, summary: summarize(e.verdict) };
  }

  async function feed(l: FeedList): Promise<FeedResponse> {
    const src = await list(l);
    const counts: FeedCounts = { green: 0, amber: 0, red: 0, hidden: 0, verified: 0 };
    const fetchedAt = Math.floor(now() / 1000);
    if (src.state !== 'ok') return { list: l, fetchedAt, source: src.state, counts, items: [] };
    const tokens = src.data!.filter((t) => !isOffensive(t));
    const items = await pool(tokens, cfg.concurrency ?? 4, async (t): Promise<FeedItem> => {
      // La liste porte déjà la fiche Jupiter complète : on la met en cache pour /token et /attest.
      await cache.get<JupToken | null>(`jup:${t.id}`, async () => ok(t));
      const rc: Src<RcSummary> = t.isVerified ? skipped() : await rugcheck(t.id);
      const v = computeVerdict({ mint: t.id, token: ok(t), rugcheck: rc, rpc: skipped(), now: now() });
      return { ...v, ...meta(t, t.id) };
    });
    for (const it of items) {
      if (it.isVerified) counts.verified++;
      else if (it.verdict === 0) counts.green++;
      else if (it.verdict === 1) counts.amber++;
      else counts.red++;
    }
    counts.hidden = counts.red;
    return { list: l, fetchedAt, source: 'ok', counts, items };
  }

  async function attestMint(req: AttestRequest): Promise<AttestationResponse> {
    if (!cfg.oracle) throw new HttpError(503, 'Oracle key not configured (set ORACLE_KEYPAIR)');
    const e = await evaluate(req.mint);
    let price: PriceManifest;
    const hasM = req.priceMantissa !== undefined && req.priceMantissa !== null;
    const hasE = req.priceExponent !== undefined && req.priceExponent !== null;
    if (hasM !== hasE) throw new HttpError(400, 'priceMantissa and priceExponent must be given together');
    if (hasM) {
      price = { mantissa: Number(req.priceMantissa), exponent: Number(req.priceExponent) };
      if (!Number.isInteger(price.mantissa) || price.mantissa < 0 || price.mantissa > 0xffffffff) throw new HttpError(400, 'priceMantissa must be a u32');
      if (!Number.isInteger(price.exponent) || price.exponent < -128 || price.exponent > 127) throw new HttpError(400, 'priceExponent must be an i8');
    } else {
      const usd = e.token?.usdPrice;
      if (!usd || !(usd > 0)) throw new HttpError(422, 'No reference price available for this token; pass priceMantissa and priceExponent');
      // Décimales du mint réellement tradé : la réplique devnet si c'en est une.
      const repInfo = e.replicaRpc?.state === 'ok' && e.replicaRpc.data!.isMint ? e.replicaRpc.data! : null;
      const baseDecimals = repInfo?.decimals ?? e.token?.decimals;
      if (typeof baseDecimals !== 'number') throw new HttpError(422, 'Unknown token decimals; pass priceMantissa and priceExponent');
      price = priceToManifest(usd, baseDecimals, quoteDecimals);
    }
    return attest({ verdict: e.verdict, config: req.config, price, oracle: cfg.oracle, now: Math.floor(now() / 1000), ttlS: cfg.attestTtlS });
  }

  return { evaluate, token, feed, attest: attestMint, replicas, cache, oraclePublicKey: cfg.oracle?.publicKey ?? null };
}

export type RiskService = ReturnType<typeof createRiskService>;
