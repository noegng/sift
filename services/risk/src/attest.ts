// Attestation v1 : message de 115 octets (contrat gelé), signature Ed25519, instruction précompilée complète.
// La clé de l'oracle ne quitte jamais ce module : ni log, ni réponse, ni fichier.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { base58Decode, base58Encode, canonicalReasons, encodeAttestation, ATTESTATION_LEN } from '../../../packages/contracts/src/attestation.ts';
import type { AttestationResponse, Ed25519Ix, Reason, Verdict } from './types.ts';

export const ED25519_PROGRAM_ID = 'Ed25519SigVerify111111111111111111111111111';
/** Durée de validité maximale imposée par le contrat. */
export const MAX_TTL_S = 120;

// Disposition de Ed25519Program.createInstructionWithPublicKey (@solana/web3.js).
export const IX_HEADER_LEN = 16;
export const IX_PUBKEY_OFFSET = 16;
export const IX_SIGNATURE_OFFSET = 48;
export const IX_MESSAGE_OFFSET = 112;
const SELF = 0xffff; // u16::MAX : les données sont dans cette même instruction

export interface Oracle {
  /** Clé publique base58 (publique : peut être affichée, c'est elle que set_oracle enregistre). */
  publicKey: string;
  sign(message: Uint8Array): Uint8Array;
}

function oracleFromSeed(seed: Uint8Array, expectedPub?: Uint8Array): Oracle {
  if (seed.length !== 32) throw new Error('oracle seed must be 32 bytes');
  // PKCS#8 DER d'une clé Ed25519 = préfixe fixe de 16 octets + seed de 32 octets.
  const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(seed)]);
  const key: KeyObject = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  der.fill(0);
  return finish(key, expectedPub);
}

function finish(key: KeyObject, expectedPub?: Uint8Array): Oracle {
  const jwk = createPublicKey(key).export({ format: 'jwk' }) as { x: string };
  const pub = new Uint8Array(Buffer.from(jwk.x, 'base64url'));
  if (expectedPub && Buffer.compare(Buffer.from(pub), Buffer.from(expectedPub)) !== 0) {
    throw new Error('oracle keypair file is inconsistent (public half does not match the seed)');
  }
  return {
    publicKey: base58Encode(pub),
    sign: (message) => new Uint8Array(sign(null, message, key)),
  };
}

/** Fichier au format Solana : tableau JSON de 64 octets (32 de seed + 32 de clé publique). */
export function loadOracleKeypair(path: string): Oracle {
  let bytes: unknown;
  try {
    bytes = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    // Ne pas recopier le contenu du fichier dans l'erreur.
    throw new Error('cannot read ORACLE_KEYPAIR (expected a JSON array of 64 bytes)');
  }
  if (!Array.isArray(bytes) || bytes.length !== 64 || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) {
    throw new Error('ORACLE_KEYPAIR must be a JSON array of 64 bytes');
  }
  const u = Uint8Array.from(bytes as number[]);
  return oracleFromSeed(u.subarray(0, 32), u.subarray(32, 64));
}

/** Clé éphémère en mémoire (tests, mode démo hors ligne). */
export function ephemeralOracle(): Oracle {
  const { privateKey } = generateKeyPairSync('ed25519');
  return finish(privateKey);
}

/** SHA-256 du JSON canonique des raisons (ATTESTATION.md). */
export function reasonsHash(reasons: Reason[]): Uint8Array {
  return new Uint8Array(createHash('sha256').update(canonicalReasons(reasons)).digest());
}

/** Instruction Ed25519SigVerify complète : en-tête 16 o, clé 32, signature 64, message. */
export function buildEd25519Ix(pubkey: Uint8Array, signature: Uint8Array, message: Uint8Array): Uint8Array {
  if (pubkey.length !== 32 || signature.length !== 64) throw new Error('bad key or signature length');
  const data = new Uint8Array(IX_MESSAGE_OFFSET + message.length);
  const dv = new DataView(data.buffer);
  data[0] = 1; // num_signatures
  data[1] = 0; // padding
  dv.setUint16(2, IX_SIGNATURE_OFFSET, true);
  dv.setUint16(4, SELF, true);
  dv.setUint16(6, IX_PUBKEY_OFFSET, true);
  dv.setUint16(8, SELF, true);
  dv.setUint16(10, IX_MESSAGE_OFFSET, true);
  dv.setUint16(12, message.length, true);
  dv.setUint16(14, SELF, true);
  data.set(pubkey, IX_PUBKEY_OFFSET);
  data.set(signature, IX_SIGNATURE_OFFSET);
  data.set(message, IX_MESSAGE_OFFSET);
  return data;
}

export interface PriceManifest {
  mantissa: number;
  exponent: number;
}

/**
 * Prix Manifest = atomes de quote par atome de base = usdPrice × 10^(quoteDec − baseDec),
 * écrit mantisse × 10^exposant avec 6 chiffres significatifs (mantisse u32, exposant i8).
 * Attention : le programme exige que l'ordre utilise le MÊME exposant que l'attestation (BadExponent).
 */
export function priceToManifest(usdPrice: number, baseDecimals: number, quoteDecimals: number): PriceManifest {
  if (!Number.isFinite(usdPrice) || usdPrice <= 0) throw new Error('price must be a positive number');
  // toExponential travaille en décimal : pas d'erreur d'arrondi binaire sur 10^-n.
  const [digits, exp] = usdPrice.toExponential(5).split('e');
  const mantissa = Number(digits.replace('.', '')); // 6 chiffres, 100000..999999
  const exponent = Number(exp) - 5 + (quoteDecimals - baseDecimals);
  if (exponent < -128 || exponent > 127) throw new Error('price exponent out of i8 range');
  return { mantissa, exponent };
}

/** Valeur décimale d'un prix Manifest (pour l'affichage et les tests). */
export function manifestToNumber(p: PriceManifest): number {
  return p.mantissa * 10 ** p.exponent;
}

export interface AttestArgs {
  verdict: Verdict;
  /** PDA `cfg` du coffre, base58. */
  config: string;
  price: PriceManifest;
  oracle: Oracle;
  /** Unix secondes (injectable). */
  now?: number;
  ttlS?: number;
}

export function attest(a: AttestArgs): AttestationResponse {
  const now = a.now ?? Math.floor(Date.now() / 1000);
  const ttl = Math.min(Math.max(1, a.ttlS ?? MAX_TTL_S), MAX_TTL_S);
  const expiresAt = now + ttl;
  const { mantissa, exponent } = a.price;
  if (!Number.isInteger(mantissa) || mantissa < 0 || mantissa > 0xffffffff) throw new Error('priceMantissa must be a u32');
  if (!Number.isInteger(exponent) || exponent < -128 || exponent > 127) throw new Error('priceExponent must be an i8');
  const message = encodeAttestation({
    config: a.config,
    mint: a.verdict.mint,
    verdict: a.verdict.verdict,
    reasonsHash: reasonsHash(a.verdict.reasons),
    priceMantissa: mantissa,
    priceExponent: exponent,
    expiresAt,
  });
  if (message.length !== ATTESTATION_LEN) throw new Error('attestation length mismatch');
  const signature = a.oracle.sign(message);
  const data = buildEd25519Ix(base58Decode(a.oracle.publicKey), signature, message);
  const ed25519Ix: Ed25519Ix = {
    programId: ED25519_PROGRAM_ID,
    data: Buffer.from(data).toString('base64'),
    message: Buffer.from(message).toString('base64'),
  };
  return { ...a.verdict, expiresAt, ed25519Ix };
}

/** Vrai si la chaîne est une clé publique base58 de 32 octets. */
export function isPubkey(s: unknown): s is string {
  if (typeof s !== 'string' || s.length < 32 || s.length > 44) return false;
  try {
    return base58Decode(s).length === 32;
  } catch {
    return false;
  }
}
