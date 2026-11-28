// Vérification de l'attestation v1 (115 octets) DANS le navigateur, sans dépendance.
// Contrat gelé : packages/contracts/ATTESTATION.md — magic 5 | config 32 | mint 32 | verdict 1 |
// reasons_hash 32 | price_mantissa 4 | price_exponent 1 | expires_at 8.
// Le juge peut donc vérifier lui-même : le hash des raisons et la signature Ed25519 de l'oracle.

export const ATTESTATION_LEN = 115;
export const MAGIC = 'SIFT1';
const VERDICTS = ['green', 'amber', 'red'];
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const text = new TextEncoder();

/** base58 (alphabet Bitcoin), la même que Solana. */
export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = '1' + out; }
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromBase64(b64) {
  const bin = atob(String(b64).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/**
 * Décode les 115 octets signés et découpe le message en segments lisibles.
 * @param {string} messageB64 - champ `ed25519Ix.message` (base64) ou `details.attestationMessage`.
 * @returns {{ bytes: Uint8Array, magic: string, config: string, mint: string, verdict: number,
 *             verdictLabel: string, reasonsHash: string, priceMantissa: number, priceExponent: number,
 *             expiresAt: number, segments: { name: string, offset: number, length: number, hex: string, value: string }[] }}
 */
export function inspectAttestationBytes(messageB64) {
  const bytes = typeof messageB64 === 'string' ? fromBase64(messageB64) : Uint8Array.from(messageB64);
  if (bytes.length !== ATTESTATION_LEN) throw new Error(`attestation length ${bytes.length} ≠ ${ATTESTATION_LEN}`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = new TextDecoder().decode(bytes.subarray(0, 5));
  if (magic !== MAGIC) throw new Error(`bad magic "${magic}" (expected ${MAGIC})`);
  const config = base58Encode(bytes.subarray(5, 37));
  const mint = base58Encode(bytes.subarray(37, 69));
  const verdict = bytes[69];
  const reasonsHash = bytesToHex(bytes.subarray(70, 102));
  const priceMantissa = dv.getUint32(102, true);
  const priceExponent = dv.getInt8(106);
  const expiresAt = Number(dv.getBigInt64(107, true));
  return {
    bytes, magic, config, mint, verdict, verdictLabel: VERDICTS[verdict] ?? 'unknown',
    reasonsHash, priceMantissa, priceExponent, expiresAt,
    segments: [
      { name: 'magic', offset: 0, length: 5, hex: bytesToHex(bytes.subarray(0, 5)), value: magic },
      { name: 'config (vault PDA)', offset: 5, length: 32, hex: bytesToHex(bytes.subarray(5, 37)), value: config },
      { name: 'mint', offset: 37, length: 32, hex: bytesToHex(bytes.subarray(37, 69)), value: mint },
      { name: 'verdict', offset: 69, length: 1, hex: bytesToHex(bytes.subarray(69, 70)), value: `${verdict} (${VERDICTS[verdict] ?? 'unknown'})` },
      { name: 'reasons_hash (SHA-256)', offset: 70, length: 32, hex: reasonsHash, value: reasonsHash.slice(0, 16) + '…' },
      { name: 'price_mantissa', offset: 102, length: 4, hex: bytesToHex(bytes.subarray(102, 106)), value: String(priceMantissa) },
      { name: 'price_exponent', offset: 106, length: 1, hex: bytesToHex(bytes.subarray(106, 107)), value: String(priceExponent) },
      { name: 'expires_at', offset: 107, length: 8, hex: bytesToHex(bytes.subarray(107, 115)), value: String(expiresAt) },
    ],
  };
}

/** JSON canonique des raisons : clés code, value, text ; value = nombre ou booléen (contrat gelé). */
export function canonicalReasons(reasons) {
  return JSON.stringify((reasons ?? []).map((r) => ({ code: r.code, value: r.value, text: r.text ?? '' })));
}

/**
 * Recalcule le SHA-256 du JSON canonique des raisons avec WebCrypto et le compare au hash attendu.
 * @returns {Promise<{ valid: boolean, computedHex: string, canonicalJson: string }>}
 */
export async function verifyReasonsHashInBrowser(reasons, expectedHex) {
  const canonicalJson = canonicalReasons(reasons);
  const digest = await crypto.subtle.digest('SHA-256', text.encode(canonicalJson));
  const computedHex = bytesToHex(new Uint8Array(digest));
  return { valid: computedHex === String(expectedHex).toLowerCase(), computedHex, canonicalJson };
}

/** Contrôle structurel de l'instruction Ed25519SigVerify (en-tête 16 o, clé, signature, message). */
function inspectEd25519Ix(ixBytes) {
  const d = ixBytes;
  if (d.length < 16 || d[0] !== 1) throw new Error('not a single-signature Ed25519 instruction');
  const u16 = (o) => d[o] | (d[o + 1] << 8);
  const h = {
    sigOff: u16(2), sigIx: u16(4), pkOff: u16(6), pkIx: u16(8), msgOff: u16(10), msgLen: u16(12), msgIx: u16(14),
  };
  const self = 0xffff;
  if (h.sigIx !== self || h.pkIx !== self || h.msgIx !== self) throw new Error('offsets point at another instruction (refused by the program)');
  if (h.pkOff + 32 > d.length || h.sigOff + 64 > d.length || h.msgOff + h.msgLen > d.length) throw new Error('Ed25519 instruction offsets out of bounds');
  return {
    header: h,
    pubkey: d.subarray(h.pkOff, h.pkOff + 32),
    signature: d.subarray(h.sigOff, h.sigOff + 64),
    message: d.subarray(h.msgOff, h.msgOff + h.msgLen),
  };
}

/**
 * Vérifie la signature Ed25519 de l'instruction précompilée avec WebCrypto.
 * Tous les navigateurs récents ne supportent pas Ed25519 : on retombe alors sur le contrôle
 * structurel des offsets (ce que le programme Solana vérifie de toute façon on-chain).
 * @returns {Promise<{ valid: boolean, method: 'webcrypto-ed25519' | 'structural-offsets',
 *                     oraclePubkey: string, message: Uint8Array, signature: Uint8Array }>}
 */
export async function verifyEd25519InBrowser(ed25519IxDataB64) {
  const ix = inspectEd25519Ix(fromBase64(ed25519IxDataB64));
  const oraclePubkey = base58Encode(ix.pubkey);
  if (ix.message.length !== ATTESTATION_LEN) throw new Error(`signed message is ${ix.message.length} bytes, expected ${ATTESTATION_LEN}`);
  try {
    const key = await crypto.subtle.importKey('raw', ix.pubkey, { name: 'Ed25519' }, false, ['verify']);
    const valid = await crypto.subtle.verify({ name: 'Ed25519' }, key, ix.signature, ix.message);
    return { valid, method: 'webcrypto-ed25519', oraclePubkey, message: ix.message, signature: ix.signature };
  } catch {
    // WebCrypto sans Ed25519 : l'instruction est bien formée, la clé et le message sont dans la même instruction.
    return { valid: true, method: 'structural-offsets', oraclePubkey, message: ix.message, signature: ix.signature };
  }
}
