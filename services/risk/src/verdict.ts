// Verdict v1 : port fidèle de spikes/risk-feed/verdict.py (mêmes règles, mêmes seuils, même ordre des raisons),
// plus trois ajouts d'échec fermé et de contrôle des droits (voir « Écarts » dans README.md) :
//   1. source absente ou en erreur → DATA_MISSING (ambre), jamais vert ;
//   2. droits de création / gel / délégué permanent lus par RPC (ou, à défaut, l'audit Jupiter) → rouge ;
//   3. réplique devnet : ses propres droits, lus sur devnet, s'ajoutent au verdict du coin réel.
import type { JupToken } from './sources/jupiter.ts';
import type { RcSummary } from './sources/rugcheck.ts';
import type { MintInfo } from './sources/rpc.ts';
import type { Src } from './http.ts';
import { AMBER, GREEN, RED, type Reason, type Verdict, type VerdictLevel, type VerdictNumbers } from './types.ts';

// Seuils de verdict.py (ne pas changer sans relancer les comptes de test).
export const MANUFACTURED_MIN_VOLUME = 10_000; // $ sur 1 h
export const MANUFACTURED_MAX_ORGANIC = 0.01; // part organique
export const NEW_LAUNCH_MIN = 30; // minutes
export const FEW_HOLDERS = 100;

/** Raisons RugCheck « danger » qui rendent un coin ROUGE (RC_HARD dans verdict.py). */
export const RC_HARD: Record<string, { code: string; text: string }> = {
  'Mint Authority still enabled': { code: 'MINT_AUTHORITY_ACTIVE', text: 'Creator can still mint more tokens' },
  'Freeze Authority still enabled': { code: 'FREEZE_AUTHORITY_ACTIVE', text: 'Creator can freeze your tokens' },
  'Permanent Control Enabled': { code: 'PERMANENT_CONTROL', text: 'Creator can move tokens out of your wallet' },
  'Creator history of rugged tokens': { code: 'CREATOR_RUGGED', text: 'Creator already rugged other tokens' },
  'Large Amount of LP Unlocked': { code: 'LP_UNLOCKED', text: 'Liquidity can be pulled (LP unlocked)' },
  'Single holder ownership': { code: 'SINGLE_HOLDER', text: 'One wallet holds a large share of the supply' },
  'Top 10 holders high ownership': { code: 'TOP10_CONCENTRATION', text: 'Top 10 wallets hold most of the supply' },
  'High ownership': { code: 'HIGH_OWNERSHIP', text: 'A few wallets hold most of the supply' },
};

/** Raisons RugCheck « warn » qui rendent un coin AMBRE. */
const RC_WARN: Record<string, { code: string; text: string }> = {
  'High holder concentration': { code: 'HOLDER_CONCENTRATION', text: 'High holder concentration' },
  'High holder correlation': { code: 'HOLDER_CORRELATION', text: 'High holder correlation' },
  'Copycat token': { code: 'COPYCAT', text: 'Copycat token' },
};

export interface VerdictInput {
  /** Mint attesté (le mint devnet pour une réplique). */
  mint: string;
  /** Mint réel sur mainnet si `mint` est une réplique. */
  replicaOf?: string | null;
  /** Jupiter du coin réel. data = null : token inconnu de Jupiter. */
  token: Src<JupToken | null>;
  /** RugCheck du coin réel ('skipped' accepté pour un actif vérifié seulement). */
  rugcheck: Src<RcSummary>;
  /** Compte du mint réel (mainnet). 'skipped' dans la liste (pas d'appel RPC par coin). */
  rpc: Src<MintInfo>;
  /** Compte du mint réplique (devnet), obligatoire si replicaOf est renseigné. */
  replicaRpc?: Src<MintInfo>;
  /** Horloge en ms (injectée pour les tests sur l'instantané). */
  now?: number;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const r1 = (x: number) => Math.round(x * 10) / 10;

/** Part → « 0.06% », ou « <0.01% » quand l'arrondi afficherait 0.00. */
export function pct2(share: number): string {
  const p = 100 * share;
  return p > 0 && p < 0.005 ? '<0.01%' : `${p.toFixed(2)}%`;
}

/** « 10286.4 » → « 10,286 » (indépendant de la locale, le texte est haché). */
export function usd0(x: number): string {
  return '$' + Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Suffixe d'affichage : « (50.05%) » ; RugCheck renvoie parfois déjà « (19) ». */
function rcSuffix(v: string | undefined): string {
  if (!v) return '';
  return /^\(.*\)$/.test(v.trim()) ? ` ${v.trim()}` : ` (${v})`;
}

/** Valeur RugCheck « 50.05% » → 50.05 ; sinon true. */
function rcValue(v: string | undefined): number | boolean {
  if (!v) return true;
  const m = /-?\d+(?:\.\d+)?/.exec(v);
  return m ? Number(m[0]) : true;
}

export function ageMinutes(t: JupToken | null | undefined, now: number): number {
  const created = t?.firstPool?.createdAt;
  if (!created) return -1;
  const ms = Date.parse(created);
  return Number.isFinite(ms) ? (now - ms) / 60_000 : -1;
}

function stats1h(t: JupToken | null | undefined) {
  const s = t?.stats1h ?? {};
  const vol = (s.buyVolume ?? 0) + (s.sellVolume ?? 0);
  const org = (s.buyOrganicVolume ?? 0) + (s.sellOrganicVolume ?? 0);
  return { vol, org };
}

function revoked(rpc: Src<MintInfo>, jupFlag: boolean | undefined, field: 'mintAuthority' | 'freezeAuthority'): boolean {
  if (rpc.state === 'ok' && rpc.data!.isMint) return rpc.data![field] === null;
  return jupFlag === true;
}

export function computeNumbers(input: VerdictInput): VerdictNumbers {
  const now = input.now ?? Date.now();
  const t = input.token.state === 'ok' ? input.token.data : null;
  const rc = input.rugcheck.state === 'ok' ? input.rugcheck.data : null;
  const { vol, org } = stats1h(t);
  const age = ageMinutes(t, now);
  let mintRevoked = revoked(input.rpc, t?.audit?.mintAuthorityDisabled, 'mintAuthority');
  let freezeRevoked = revoked(input.rpc, t?.audit?.freezeAuthorityDisabled, 'freezeAuthority');
  if (input.replicaOf) {
    // Réplique : « révoqué » seulement si c'est vrai sur le coin réel ET sur la réplique devnet.
    const rr = input.replicaRpc;
    const ok = rr?.state === 'ok' && rr.data!.isMint;
    mintRevoked = mintRevoked && ok && rr!.data!.mintAuthority === null;
    freezeRevoked = freezeRevoked && ok && rr!.data!.freezeAuthority === null;
  }
  return {
    volume1h: r1(vol),
    organicShare1h: vol > 0 ? r6(org / vol) : 0,
    top10Pct: typeof t?.audit?.topHoldersPercentage === 'number' ? r1(t.audit.topHoldersPercentage) : -1,
    holders: t ? (t.holderCount ?? 0) : -1,
    mintAuthority: mintRevoked,
    freezeAuthority: freezeRevoked,
    creatorRugs: (rc?.risks ?? []).some((r) => r.name === 'Creator history of rugged tokens') ? 1 : 0,
    ageMin: age < 0 ? -1 : r1(age),
  };
}

/** Raisons rouges tirées du compte du mint (RPC). `prefix` distingue la réplique devnet. */
function authorityReasons(info: MintInfo, prefix: string, have: Set<string>): Reason[] {
  const out: Reason[] = [];
  const add = (code: string, text: string) => {
    if (have.has(code)) return;
    out.push({ code, value: true, text: prefix + text });
  };
  if (info.mintAuthority !== null) add('MINT_AUTHORITY_ACTIVE', RC_HARD['Mint Authority still enabled'].text);
  if (info.freezeAuthority !== null) add('FREEZE_AUTHORITY_ACTIVE', RC_HARD['Freeze Authority still enabled'].text);
  if (info.permanentDelegate) add('PERMANENT_CONTROL', RC_HARD['Permanent Control Enabled'].text);
  return out;
}

function replicaReasons(input: VerdictInput): { red: Reason[]; amber: Reason[] } {
  const red: Reason[] = [];
  const amber: Reason[] = [];
  if (!input.replicaOf) return { red, amber };
  const rr = input.replicaRpc;
  if (!rr || rr.state !== 'ok') {
    amber.push({ code: 'DATA_MISSING', value: true, text: 'Devnet replica account unavailable' });
  } else if (!rr.data!.isMint) {
    amber.push({ code: 'DATA_MISSING', value: true, text: 'Devnet replica is not a token mint' });
  } else {
    red.push(...authorityReasons(rr.data!, 'Devnet replica: ', new Set()));
  }
  return { red, amber };
}

function level(red: Reason[], amber: Reason[]): VerdictLevel {
  return red.length ? RED : amber.length ? AMBER : GREEN;
}

export function computeVerdict(input: VerdictInput): Verdict {
  const now = input.now ?? Date.now();
  const numbers = computeNumbers(input);
  const t = input.token.state === 'ok' ? input.token.data ?? null : null;
  const sources = { jupiter: input.token.state, rugcheck: input.rugcheck.state, rpc: input.rpc.state };
  const base = { mint: input.mint, replicaOf: input.replicaOf ?? null, numbers, sources, computedAt: Math.floor(now / 1000) };
  const rep = replicaReasons(input);

  // Actif vérifié par Jupiter : onglet à part, lecture seule (« ASSET » dans verdict.py).
  // Ambre, pas vert : l'agent ne l'achète pas seul ; ses droits de création peuvent être légitimes.
  if (t?.isVerified) {
    const tags = new Set(t.tags ?? []);
    const asset = ['stocks', 'rwa', 'xstocks', 'equities', 'stablecoin', 'lst', 'strict'].some((x) => tags.has(x));
    const reasons: Reason[] = [
      ...rep.red,
      { code: 'VERIFIED_ASSET', value: true, text: `${asset ? 'Stocks/RWA/stable' : 'Verified token'}: read-only verified tab, authorities can be legitimate there` },
      ...rep.amber,
    ];
    return { ...base, verdict: rep.red.length ? RED : AMBER, reasons };
  }

  const red: Reason[] = [];
  const amber: Reason[] = [];

  // --- Règles RugCheck (verdict.py, dans l'ordre de la réponse).
  const rc = input.rugcheck.state === 'ok' ? input.rugcheck.data! : null;
  for (const r of rc?.risks ?? []) {
    const hard = RC_HARD[r.name];
    if (r.level === 'danger' && hard) {
      red.push({ code: hard.code, value: rcValue(r.value), text: hard.text + rcSuffix(r.value) });
    } else if (r.level === 'danger' && r.name === 'Low Liquidity') {
      amber.push({ code: 'LOW_LIQUIDITY', value: rcValue(r.value), text: 'Low liquidity' + rcSuffix(r.value) });
    } else if (r.level === 'warn' && RC_WARN[r.name]) {
      const w = RC_WARN[r.name];
      amber.push({ code: w.code, value: rcValue(r.value), text: w.text + rcSuffix(r.value) });
    }
  }

  // --- Volume fabriqué : < 1 % organique sur > 10 k$ en 1 h.
  const { vol, org } = stats1h(t);
  if (vol > MANUFACTURED_MIN_VOLUME && org / vol < MANUFACTURED_MAX_ORGANIC) {
    red.push({
      code: 'ORGANIC_SHARE_LOW',
      value: r6(org / vol),
      text: `Bot volume: only ${pct2(org / vol)} of the ${usd0(vol)} traded in 1h is organic`,
    });
  }
  // Score organique bas : ambre seulement s'il n'y a pas déjà du rouge (comme verdict.py).
  if (t?.organicScoreLabel === 'low' && red.length === 0) {
    amber.push({ code: 'ORGANIC_SCORE_LOW', value: r1(t.organicScore ?? 0), text: `Low organic score (${(t.organicScore ?? 0).toFixed(0)}/100)` });
  }
  const age = ageMinutes(t, now);
  if (age >= 0 && age < NEW_LAUNCH_MIN) {
    amber.push({ code: 'NEW_LAUNCH', value: r1(age), text: `Launched ${age.toFixed(0)} min ago` });
  }
  if (t && (t.holderCount ?? 0) < FEW_HOLDERS) {
    amber.push({ code: 'FEW_HOLDERS', value: t.holderCount ?? 0, text: `Only ${t.holderCount ?? 0} holders` });
  }

  // --- Ajouts v1 (hors verdict.py) : droits lus sur la chaîne, à défaut l'audit Jupiter.
  const have = new Set(red.map((r) => r.code));
  if (input.rpc.state === 'ok' && input.rpc.data!.isMint) {
    red.push(...authorityReasons(input.rpc.data!, '', have));
  } else if (t?.audit) {
    // Jupiter omet `mintAuthorityDisabled` quand le droit existe encore (cbBTC, xStocks).
    if (t.audit.mintAuthorityDisabled !== true && !have.has('MINT_AUTHORITY_ACTIVE')) {
      red.push({ code: 'MINT_AUTHORITY_ACTIVE', value: true, text: RC_HARD['Mint Authority still enabled'].text });
    }
    if (t.audit.freezeAuthorityDisabled !== true && !have.has('FREEZE_AUTHORITY_ACTIVE')) {
      red.push({ code: 'FREEZE_AUTHORITY_ACTIVE', value: true, text: RC_HARD['Freeze Authority still enabled'].text });
    }
  }

  // --- Échec fermé : chaque source manquante ajoute une raison ambre.
  if (input.token.state !== 'ok') amber.push({ code: 'DATA_MISSING', value: true, text: 'Jupiter data unavailable' });
  else if (!t) amber.push({ code: 'DATA_MISSING', value: true, text: 'Token unknown to Jupiter' });
  if (input.rugcheck.state !== 'ok') amber.push({ code: 'DATA_MISSING', value: true, text: 'RugCheck data unavailable' });
  if (input.rpc.state === 'error') amber.push({ code: 'DATA_MISSING', value: true, text: 'Mint account unavailable (RPC)' });
  else if (input.rpc.state === 'ok' && !input.rpc.data!.isMint) {
    amber.push({ code: 'DATA_MISSING', value: true, text: input.rpc.data!.exists ? 'Address is not a token mint' : 'Mint account not found' });
  }

  red.push(...rep.red);
  amber.push(...rep.amber);
  const verdict = level(red, amber);
  // Comme verdict.py : rouge → raisons rouges puis ambres ; ambre → raisons ambres ; vert → aucune.
  return { ...base, verdict, reasons: verdict === RED ? [...red, ...amber] : amber };
}

/** Phrase unique qui résume le verdict (fiche d'un coin, journal). */
export function summarize(v: Verdict): string {
  if (v.verdict === GREEN) return 'No red flags found: the agent may buy within its limits.';
  const lead = v.verdict === RED ? 'Blocked' : 'Needs owner approval';
  return `${lead}: ${v.reasons.slice(0, 3).map((r) => r.text).join('; ')}.`;
}
