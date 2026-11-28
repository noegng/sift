// Vérification navigateur de l'attestation v1 : le module apps/web/crypto-verify.js est testé
// contre la fixture gelée (packages/contracts) et contre une vraie signature Ed25519.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  inspectAttestationBytes, verifyEd25519InBrowser, verifyReasonsHashInBrowser, base58Encode,
} from '../../../apps/web/crypto-verify.js';
import { encodeAttestation, canonicalReasons } from '../../contracts/src/attestation.ts';

const FIXTURE = JSON.parse(readFileSync(new URL('../../contracts/fixtures/attestation-v1.json', import.meta.url), 'utf8'));
const b64 = (hex) => Buffer.from(hex, 'hex').toString('base64');

test('le message de 115 octets de la fixture se décode champ par champ', () => {
  const ins = inspectAttestationBytes(b64(FIXTURE.messageHex));
  assert.equal(ins.bytes.length, 115);
  assert.equal(ins.magic, 'SIFT1');
  assert.equal(ins.config, FIXTURE.fields.config);
  assert.equal(ins.mint, FIXTURE.fields.mint);
  assert.equal(ins.verdict, FIXTURE.fields.verdict);
  assert.equal(ins.reasonsHash, FIXTURE.fields.reasonsHash);
  assert.equal(ins.priceMantissa, FIXTURE.fields.priceMantissa);
  assert.equal(ins.priceExponent, FIXTURE.fields.priceExponent);
  assert.equal(ins.expiresAt, FIXTURE.fields.expiresAt);
  // Les segments couvrent exactement les 115 octets, dans l'ordre du contrat.
  let offset = 0;
  for (const s of ins.segments) {
    assert.equal(s.offset, offset);
    offset += s.length;
  }
  assert.equal(offset, 115);
  assert.equal(ins.segments.map((s) => s.name).join('|'),
    'magic|config (vault PDA)|mint|verdict|reasons_hash (SHA-256)|price_mantissa|price_exponent|expires_at');
});

test('le hash des raisons se recalcule dans le navigateur (SHA-256 du JSON canonique)', async () => {
  const h = await verifyReasonsHashInBrowser(FIXTURE.reasons, FIXTURE.fields.reasonsHash);
  assert.equal(h.valid, true);
  assert.equal(h.canonicalJson, FIXTURE.canonicalReasons);
  assert.equal(h.canonicalJson, canonicalReasons(FIXTURE.reasons));
  const bad = await verifyReasonsHashInBrowser(FIXTURE.reasons, '00'.repeat(32));
  assert.equal(bad.valid, false);
});

// Reconstruit l'instruction Ed25519SigVerify exactement comme services/risk/src/attest.ts.
function buildEd25519Ix(pubkey, signature, message) {
  const data = Buffer.alloc(112 + message.length);
  data[0] = 1;
  data.writeUInt16LE(48, 2); data.writeUInt16LE(0xffff, 4);
  data.writeUInt16LE(16, 6); data.writeUInt16LE(0xffff, 8);
  data.writeUInt16LE(112, 10); data.writeUInt16LE(message.length, 12); data.writeUInt16LE(0xffff, 14);
  pubkey.copy(data, 16);
  signature.copy(data, 48);
  message.copy(data, 112);
  return data;
}

test('la signature Ed25519 se vérifie (WebCrypto) et une altération est détectée', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const jwk = publicKey.export({ format: 'jwk' });
  const pk = Buffer.from(jwk.x, 'base64url');
  const message = Buffer.from(encodeAttestation({
    config: FIXTURE.fields.config,
    mint: FIXTURE.fields.mint,
    verdict: 2,
    reasonsHash: createHash('sha256').update(FIXTURE.canonicalReasons).digest(),
    priceMantissa: 1,
    priceExponent: 0,
    expiresAt: 1_800_000_000,
  }));
  const signature = sign(null, message, privateKey);
  const ix = buildEd25519Ix(pk, signature, message);

  const ok = await verifyEd25519InBrowser(ix.toString('base64'));
  assert.equal(ok.valid, true);
  assert.equal(ok.oraclePubkey, base58Encode(pk));
  assert.equal(ok.message.length, 115);

  if (ok.method === 'webcrypto-ed25519') {
    const tampered = Buffer.from(ix);
    tampered[48] ^= 0x01; // un bit de la signature
    const ko = await verifyEd25519InBrowser(tampered.toString('base64'));
    assert.equal(ko.valid, false);
  }

  // Une instruction qui pointe vers une autre instruction est refusée (le programme refuse aussi).
  const bad = Buffer.from(ix);
  bad.writeUInt16LE(0, 4);
  await assert.rejects(() => verifyEd25519InBrowser(bad.toString('base64')), /another instruction/);
});
