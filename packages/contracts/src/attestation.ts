// Attestation v1 — encodeur/décodeur partagé. Voir ATTESTATION.md.
// Aucune dépendance : le serveur de risque et les tests lisent les mêmes octets.

export const ATTESTATION_LEN = 115;
export const MAGIC = 'SIFT1';
const text = new TextEncoder();

/** @typedef {{config:string, mint:string, verdict:0|1|2, reasonsHash:Uint8Array,
 *             priceMantissa:number, priceExponent:number, expiresAt:number}} Attestation */

// base58 minimal (alphabet Bitcoin), pour ne pas dépendre de @solana/web3.js ici.
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Decode(s) {
  let n = 0n;
  for (const ch of s) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error(`base58 invalide : ${ch}`);
    n = n * 58n + BigInt(i);
  }
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const ch of s) { if (ch !== '1') break; bytes.unshift(0); }
  return Uint8Array.from(bytes);
}

export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = '1' + out; }
  return out;
}

/** @param {Attestation} a @returns {Uint8Array} les 115 octets signés */
export function encodeAttestation(a) {
  const config = base58Decode(a.config);
  const mint = base58Decode(a.mint);
  if (config.length !== 32 || mint.length !== 32) throw new Error('clé de 32 octets attendue');
  if (a.reasonsHash.length !== 32) throw new Error('reasonsHash de 32 octets attendu');
  const out = new Uint8Array(ATTESTATION_LEN);
  out.set(text.encode(MAGIC), 0);
  out.set(config, 5);
  out.set(mint, 37);
  out[69] = a.verdict;
  out.set(a.reasonsHash, 70);
  new DataView(out.buffer).setUint32(102, a.priceMantissa, true);
  new DataView(out.buffer).setInt8(106, a.priceExponent);
  new DataView(out.buffer).setBigInt64(107, BigInt(a.expiresAt), true);
  return out;
}

/** @param {Uint8Array} b @returns {Attestation} */
export function decodeAttestation(b) {
  if (b.length !== ATTESTATION_LEN) throw new Error(`longueur ${b.length} ≠ ${ATTESTATION_LEN}`);
  if (new TextDecoder().decode(b.subarray(0, 5)) !== MAGIC) throw new Error('magic invalide');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    config: base58Encode(b.subarray(5, 37)),
    mint: base58Encode(b.subarray(37, 69)),
    verdict: b[69],
    reasonsHash: b.slice(70, 102),
    priceMantissa: dv.getUint32(102, true),
    priceExponent: dv.getInt8(106),
    expiresAt: Number(dv.getBigInt64(107, true)),
  };
}

/** JSON canonique des raisons : clés ordonnées code, value, text ; value = nombre ou booléen. */
export function canonicalReasons(reasons) {
  const norm = reasons.map(r => {
    if (typeof r.value !== 'number' && typeof r.value !== 'boolean') {
      throw new Error(`reasons[].value doit être un nombre ou un booléen (${r.code})`);
    }
    return { code: r.code, value: r.value, text: r.text ?? '' };
  });
  return JSON.stringify(norm);
}
