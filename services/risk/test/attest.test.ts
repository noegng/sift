import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { encodeAttestation, decodeAttestation, base58Decode } from '../../../packages/contracts/src/attestation.ts';
import {
  attest, buildEd25519Ix, ephemeralOracle, loadOracleKeypair, priceToManifest, manifestToNumber, reasonsHash,
  ED25519_PROGRAM_ID, MAX_TTL_S,
} from '../src/attest.ts';
import { verifyIx } from './helpers.ts';
import type { Verdict } from '../src/types.ts';

const fixture = JSON.parse(readFileSync(new URL('../../../packages/contracts/fixtures/attestation-v1.json', import.meta.url), 'utf8'));

test('contract fixture: encodeAttestation gives exactly messageHex, reasons hash gives reasonsHash', () => {
  const f = fixture.fields;
  const h = reasonsHash(fixture.reasons);
  assert.equal(Buffer.from(h).toString('hex'), f.reasonsHash);
  const msg = encodeAttestation({ ...f, reasonsHash: h });
  assert.equal(msg.length, 115);
  assert.equal(Buffer.from(msg).toString('hex'), fixture.messageHex);
});

function sampleVerdict(): Verdict {
  return {
    mint: fixture.fields.mint, replicaOf: null, verdict: 2, reasons: fixture.reasons,
    numbers: { volume1h: 0, organicShare1h: 0, top10Pct: -1, holders: 0, mintAuthority: false, freezeAuthority: false, creatorRugs: 0, ageMin: -1 },
    sources: { jupiter: 'ok', rugcheck: 'ok', rpc: 'ok' }, computedAt: 1764270000,
  };
}

test('attest(): fixture fields → same 115 bytes, signed, full Ed25519 instruction with web3.js offsets', () => {
  const oracle = ephemeralOracle();
  const f = fixture.fields;
  const out = attest({ verdict: sampleVerdict(), config: f.config, price: { mantissa: f.priceMantissa, exponent: f.priceExponent }, oracle, now: f.expiresAt - 120 });
  assert.equal(out.expiresAt, f.expiresAt);
  assert.equal(Buffer.from(out.ed25519Ix.message, 'base64').toString('hex'), fixture.messageHex);
  assert.equal(out.ed25519Ix.programId, ED25519_PROGRAM_ID);
  const ix = verifyIx(out.ed25519Ix.data);
  assert.deepEqual(ix.header, { num: 1, pad: 0, sigOff: 48, sigIx: 0xffff, pkOff: 16, pkIx: 0xffff, msgOff: 112, msgLen: 115, msgIx: 0xffff });
  assert.equal(ix.length, 16 + 32 + 64 + 115);
  assert.deepEqual(new Uint8Array(ix.pk), base58Decode(oracle.publicKey));
  assert.equal(ix.msg.toString('hex'), fixture.messageHex);
  assert.ok(ix.valid, 'signature must verify with node:crypto');
  // Toute modification après signature casse la vérification (cas 14b du programme).
  const tampered = Buffer.from(out.ed25519Ix.data, 'base64');
  tampered[112 + 69] = 0; // rouge → vert
  assert.equal(verifyIx(tampered.toString('base64')).valid, false);
});

test('attest(): expiresAt is at most now + 120 s, even if a longer TTL is asked', () => {
  const oracle = ephemeralOracle();
  const out = attest({ verdict: sampleVerdict(), config: fixture.fields.config, price: { mantissa: 1, exponent: 0 }, oracle, now: 1000, ttlS: 3600 });
  assert.equal(out.expiresAt, 1000 + MAX_TTL_S);
  const d = decodeAttestation(new Uint8Array(Buffer.from(out.ed25519Ix.message, 'base64')));
  assert.equal(d.expiresAt, 1120);
  assert.equal(d.verdict, 2);
  assert.equal(d.config, fixture.fields.config);
});

test('attest(): rejects non-u32 mantissa and non-i8 exponent', () => {
  const oracle = ephemeralOracle();
  const base = { verdict: sampleVerdict(), config: fixture.fields.config, oracle };
  assert.throws(() => attest({ ...base, price: { mantissa: 2 ** 32, exponent: 0 } }));
  assert.throws(() => attest({ ...base, price: { mantissa: 1, exponent: -129 } }));
});

test('buildEd25519Ix rejects wrong lengths', () => {
  assert.throws(() => buildEd25519Ix(new Uint8Array(31), new Uint8Array(64), new Uint8Array(115)));
  assert.throws(() => buildEd25519Ix(new Uint8Array(32), new Uint8Array(63), new Uint8Array(115)));
});

test('loadOracleKeypair: Solana 64-byte JSON array, public half checked, secret never in errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sift-key-'));
  try {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const seed = Buffer.from((privateKey.export({ format: 'jwk' }) as { d: string }).d, 'base64url');
    const pub = Buffer.from((publicKey.export({ format: 'jwk' }) as { x: string }).x, 'base64url');
    const file = join(dir, 'oracle.json');
    writeFileSync(file, JSON.stringify([...seed, ...pub]));
    const o = loadOracleKeypair(file);
    assert.deepEqual(Buffer.from(base58Decode(o.publicKey)), pub);
    const out = attest({ verdict: sampleVerdict(), config: fixture.fields.config, price: { mantissa: 1, exponent: 0 }, oracle: o });
    assert.ok(verifyIx(out.ed25519Ix.data).valid);
    // Moitié publique incohérente → refus.
    const bad = join(dir, 'bad.json');
    const other = Buffer.from((createPublicKey(generateKeyPairSync('ed25519').privateKey).export({ format: 'jwk' }) as { x: string }).x, 'base64url');
    writeFileSync(bad, JSON.stringify([...seed, ...other]));
    assert.throws(() => loadOracleKeypair(bad), /inconsistent/);
    // Fichier mal formé : l'erreur ne recopie pas le contenu.
    const junk = join(dir, 'junk.json');
    writeFileSync(junk, `[${[...seed].join(',')}`);
    assert.throws(() => loadOracleKeypair(junk), (e: Error) => !e.message.includes(String(seed[0]) + ',' + String(seed[1])));
    writeFileSync(junk, JSON.stringify([1, 2, 3]));
    assert.throws(() => loadOracleKeypair(junk), /64 bytes/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('priceToManifest: quote atoms per base atom, 6 significant digits, mantissa < 2^32', () => {
  // Memecoin à 3,7377e-6 $, base 6 décimales, quote 6 décimales.
  assert.deepEqual(priceToManifest(3.7377176148860096e-6, 6, 6), { mantissa: 373772, exponent: -11 });
  // SOL à 214 $ (9 décimales) contre USDC (6) : 214 × 10^-3 atomes de quote par atome de base.
  const sol = priceToManifest(214, 9, 6);
  assert.deepEqual(sol, { mantissa: 214000, exponent: -6 });
  assert.ok(Math.abs(manifestToNumber(sol) - 0.214) < 1e-12);
  for (const p of [1e-12, 0.000123456789, 1, 99999.99, 1e9]) {
    const m = priceToManifest(p, 6, 6);
    assert.ok(m.mantissa >= 100000 && m.mantissa < 2 ** 32);
    assert.ok(Math.abs(manifestToNumber(m) / p - 1) < 1e-5, String(p));
  }
  assert.throws(() => priceToManifest(0, 6, 6));
  assert.throws(() => priceToManifest(NaN, 6, 6));
});
