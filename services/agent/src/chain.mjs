// Outils communs : connexion, clés (fichiers hors dépôt), envoi de transactions avec trace lisible.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Connection, Keypair, LAMPORTS_PER_SOL, Transaction } from '@solana/web3.js';
import { parseGuardError } from '../../../packages/guard-client/src/index.js';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const KEYS_DIR = process.env.KEYS_DIR ?? join(ROOT, 'keys');   // ignoré par git
export const RUN_DIR = process.env.RUN_DIR ?? join(ROOT, '.run');     // ignoré par git
export const RPC = process.env.RPC ?? 'http://127.0.0.1:8899';
export const IS_LOCAL = /127\.0\.0\.1|localhost/.test(RPC);
// RPC public du devnet : limites strictes (429), y compris sur les websockets. On espace les appels, on relance
// sur 429 avec un délai croissant, et on confirme par interrogation (pas de websocket).
const MIN_INTERVAL_MS = Number(process.env.RPC_MIN_INTERVAL_MS ?? (/127\.0\.0\.1|localhost/.test(RPC) ? 0 : 400));
let last = 0, chain = Promise.resolve();
async function throttledFetch(url, init) {
  const turn = chain.then(async () => {
    const wait = last + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
  });
  chain = turn.catch(() => {});
  await turn;
  for (let i = 0; ; i++) {
    const res = await fetch(url, init);
    if (res.status !== 429 || i >= 8) return res;
    await new Promise((r) => setTimeout(r, Math.min(500 * 2 ** i, 8000)));
  }
}
export const conn = new Connection(RPC, { commitment: 'confirmed', fetch: throttledFetch, disableRetryOnRateLimit: true });

/** Confirmation par interrogation (sans websocket). */
export async function confirm(signature, lastValidBlockHeight) {
  for (;;) {
    const { value } = await conn.getSignatureStatuses([signature]);
    const st = value[0];
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return st;
    if ((await conn.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error(`transaction expirée : ${signature}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** Charge une clé (format Solana, tableau JSON de 64 octets) ; la crée si `create` et absente. Jamais loguée. */
export function loadKey(name, { path, create = true } = {}) {
  // Déploiement : la clé peut venir d'une variable d'environnement SIFT_<NOM>_SECRET (tableau JSON), jamais d'un fichier versionné.
  const fromEnv = process.env[`SIFT_${name.toUpperCase()}_SECRET`];
  if (fromEnv) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fromEnv)));
  const p = path ?? join(KEYS_DIR, `${name}.json`);
  if (existsSync(p)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, 'utf8'))));
  if (!create) return null;
  mkdirSync(dirname(p), { recursive: true });
  const k = Keypair.generate();
  writeFileSync(p, JSON.stringify([...k.secretKey]), { mode: 0o600 });
  return k;
}

/** SOL de test : airdrop en local ; sur devnet, virement depuis le payeur (le faucet RPC est fermé). */
export async function ensureSol(pubkey, sol, payer) {
  const have = await conn.getBalance(pubkey);
  if (have >= sol * LAMPORTS_PER_SOL * 0.9) return;
  if (IS_LOCAL) {
    const sig = await conn.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
    await confirm(sig, (await conn.getBlockHeight('confirmed')) + 150);
    return;
  }
  if (!payer) throw new Error(`pas assez de SOL sur ${pubkey.toBase58()} et pas de payeur`);
  const { SystemProgram } = await import('@solana/web3.js');
  await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: pubkey, lamports: Math.round(sol * LAMPORTS_PER_SOL - have) })], [payer]);
}

/**
 * Envoie une transaction. `skipPreflight` : la transaction est incluse même si elle échoue, pour que le refus
 * du programme existe sur la chaîne (signature visible dans l'explorateur). Renvoie { ok, signature, error, cu }.
 */
export async function send(ixs, signers, { skipPreflight = false } = {}) {
  const tx = new Transaction().add(...ixs);
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = signers[0].publicKey;
  tx.sign(...signers);
  let signature;
  try {
    signature = await conn.sendRawTransaction(tx.serialize(), { skipPreflight, preflightCommitment: 'confirmed' });
  } catch (e) {
    return { ok: false, signature: null, error: parseGuardError(e) ?? { name: 'SendFailed', message: String(e.message).slice(0, 200) }, cu: null };
  }
  await confirm(signature, lastValidBlockHeight);
  const t = await conn.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  const meta = t?.meta;
  if (meta?.err) {
    const logs = meta.logMessages ?? [];
    // Cas fréquent du monde de démo : le coffre n'a pas (encore) de position sur ce marché.
    if (logs.some((l) => /Not enough base atoms/.test(l))) {
      return { ok: false, signature, error: { name: 'NoPosition', message: 'the vault has no base tokens on this market yet: buy first, then sell' }, cu: meta.computeUnitsConsumed ?? null };
    }
    const error = parseGuardError(logs) ?? parseGuardError({ err: meta.err }) ?? { name: 'Failed', message: JSON.stringify(meta.err) };
    return { ok: false, signature, error, cu: meta.computeUnitsConsumed ?? null };
  }
  return { ok: true, signature, error: null, cu: meta?.computeUnitsConsumed ?? null };
}

export const explorer = (sig) => {
  const cluster = IS_LOCAL ? `custom&customUrl=${encodeURIComponent(RPC)}` : 'devnet';
  return `https://explorer.solana.com/tx/${sig}?cluster=${cluster}`;
};

export function writeJson(name, obj) {
  mkdirSync(RUN_DIR, { recursive: true });
  const p = join(RUN_DIR, name);
  writeFileSync(p, JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n');
  return p;
}
export const readJson = (name) => JSON.parse(readFileSync(join(RUN_DIR, name), 'utf8'));

/** Prix Manifest (atomes de quote par atome de base) en mantisse u32 × 10^exposant, ~6 chiffres significatifs. */
export function priceToManifest(usdPrice, baseDecimals, quoteDecimals) {
  const p = usdPrice * 10 ** (quoteDecimals - baseDecimals);
  if (!(p > 0)) throw new Error(`prix invalide : ${usdPrice}`);
  let exponent = Math.floor(Math.log10(p)) - 5;
  let mantissa = Math.round(p / 10 ** exponent);
  while (mantissa >= 2 ** 32) { exponent += 1; mantissa = Math.round(p / 10 ** exponent); }
  return { mantissa, exponent };
}
