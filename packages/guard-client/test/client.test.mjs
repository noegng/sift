// Vérifie le client contre le programme : discriminants, disposition des données, PDA, décodage, erreurs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Keypair, PublicKey } from '@solana/web3.js';
import {
  GUARD_ERRORS, GUARD_PROGRAM_ID, buyIx, configPda, decodeConfig, initIx, killIx, parseGuardError, requestBuyIx, vaultPda,
} from '../src/index.js';

const disc = (n) => createHash('sha256').update(`global:${n}`).digest().subarray(0, 8);

test('discriminants = sha256("global:<nom>")', () => {
  const owner = Keypair.generate().publicKey, bot = Keypair.generate().publicKey;
  assert.deepEqual(Buffer.from(initIx({ owner, bot, oracle: bot, collarBps: 500, maxBaseAtoms: 1, dailyBudget: 2, refMantissa: 3, refExponent: -3 }).data.subarray(0, 8)), disc('init'));
  assert.deepEqual(Buffer.from(buyIx({ bot, owner, market: bot, mint: bot, baseAtoms: 1, priceMantissa: 2, priceExponent: -3 }).data.subarray(0, 8)), disc('buy'));
  assert.deepEqual(Buffer.from(killIx({ owner, market: bot, orderSeqNumbers: [1n, 2n] }).data.subarray(0, 8)), disc('kill'));
});

test('arguments de buy : u64 | u32 | i8 little-endian, 9 comptes', () => {
  const k = Keypair.generate().publicKey;
  const i = buyIx({ bot: k, owner: k, market: k, mint: k, baseAtoms: 1_000_000_000, priceMantissa: 101, priceExponent: -3 });
  assert.equal(i.data.length, 8 + 8 + 4 + 1);
  assert.equal(Buffer.from(i.data).readBigUInt64LE(8), 1_000_000_000n);
  assert.equal(Buffer.from(i.data).readUInt32LE(16), 101);
  assert.equal(Buffer.from(i.data).readInt8(20), -3);
  assert.equal(i.keys.length, 9);
  assert.ok(i.keys[8].pubkey.equals(GUARD_PROGRAM_ID), 'approbateur absent = id du programme');
});

test('PDA et demande ambre', () => {
  const owner = Keypair.generate().publicKey;
  const [cfg] = PublicKey.findProgramAddressSync([Buffer.from('cfg'), owner.toBuffer()], GUARD_PROGRAM_ID);
  assert.ok(configPda(owner).equals(cfg));
  const [v] = PublicKey.findProgramAddressSync([Buffer.from('vault'), owner.toBuffer()], GUARD_PROGRAM_ID);
  assert.ok(vaultPda(owner).equals(v));
  const mint = Keypair.generate().publicKey;
  const { request } = requestBuyIx({ bot: owner, owner, market: mint, mint, nonce: 3, baseAtoms: 1, priceMantissa: 1, priceExponent: 0 });
  const n = Buffer.alloc(8); n.writeBigUInt64LE(3n);
  const [r] = PublicKey.findProgramAddressSync([Buffer.from('req'), cfg.toBuffer(), mint.toBuffer(), n], GUARD_PROGRAM_ID);
  assert.ok(request.equals(r));
});

test('decodeConfig relit les champs aux bons offsets (161 octets)', () => {
  const b = Buffer.alloc(161);
  const owner = Keypair.generate().publicKey;
  owner.toBuffer().copy(b, 8);
  b.writeUInt16LE(500, 104); b.writeBigUInt64LE(2_000_000_000n, 106); b.writeBigUInt64LE(350_000_000n, 114);
  b.writeBigUInt64LE(12n, 122); b.writeBigInt64LE(86_400n, 130); b.writeUInt32LE(100, 138); b.writeInt8(-3, 142);
  b[143] = 1; b[144] = 254; b.writeBigUInt64LE(7n, 145); b.writeBigUInt64LE(150_000_000n, 153);
  const c = decodeConfig(b);
  assert.ok(c.owner.equals(owner));
  assert.equal(c.maxQuotePerTrade, 150_000_000n);
  assert.deepEqual([c.collarBps, c.maxBaseAtoms, c.dailyBudget, c.spentToday, c.dayStartTs, c.refMantissa, c.refExponent, c.killed, c.vaultBump, c.requestNonce],
    [500, 2_000_000_000n, 350_000_000n, 12n, 86_400, 100, -3, true, 254, 7]);
});

test('erreurs : nom Anchor, code hexadécimal, Custom', () => {
  assert.equal(parseGuardError(['Program log: AnchorError ... Error Code: TokenFlagged. Error Number: 6009.']).name, 'TokenFlagged');
  assert.equal(parseGuardError({ message: 'custom program error: 0x1779' }).name, 'TokenFlagged');
  assert.equal(parseGuardError({ err: { InstructionError: [1, { Custom: 6017 }] } }).name, 'DailyBudgetExceeded');
  assert.equal(GUARD_ERRORS[9].code, 6009);
});
