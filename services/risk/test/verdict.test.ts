import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeVerdict, summarize, usd0, pct2 } from '../src/verdict.ts';
import { ok, fail, skipped } from '../src/http.ts';
import { parseMintAccount } from '../src/sources/rpc.ts';
import { LISTS, SNAPSHOT_NOW, bySymbol, rc, mintAccount } from './helpers.ts';
import type { JupToken } from '../src/sources/jupiter.ts';

const V = ['GREEN', 'AMBER', 'RED'] as const;

function verdictOf(t: JupToken, extra: Partial<Parameters<typeof computeVerdict>[0]> = {}) {
  return computeVerdict({ mint: t.id, token: ok(t), rugcheck: ok(rc(t.id)!), rpc: skipped(), now: SNAPSHOT_NOW, ...extra });
}

function counts(list: JupToken[], seen?: Set<string>) {
  const c = { ASSET: 0, RED: 0, AMBER: 0, GREEN: 0 };
  for (const t of list) {
    if (seen) { if (seen.has(t.id)) continue; seen.add(t.id); }
    const v = verdictOf(t);
    c[t.isVerified ? 'ASSET' : V[v.verdict]]++;
  }
  return c;
}

test('every fixture token has its RugCheck summary', () => {
  for (const l of Object.values(LISTS)) for (const t of l) assert.ok(rc(t.id), t.id);
});

test('30 latest launches: 12 red, 18 amber, 0 green (verdict.py)', () => {
  assert.equal(LISTS.recent.length, 30);
  assert.deepEqual(counts(LISTS.recent), { ASSET: 0, RED: 12, AMBER: 18, GREEN: 0 });
});

test('trending 1h: 38 verified apart, 3 red, 2 amber, 7 green (verdict.py)', () => {
  assert.equal(LISTS.trending1h.length, 50);
  assert.deepEqual(counts(LISTS.trending1h), { ASSET: 38, RED: 3, AMBER: 2, GREEN: 7 });
});

test('trending 5m after dedup with 1h (as verdict.py counts it): 23 verified, 0 red, 2 amber, 6 green', () => {
  const seen = new Set(LISTS.trending1h.map((t) => t.id));
  assert.deepEqual(counts(LISTS.trending5m, seen), { ASSET: 23, RED: 0, AMBER: 2, GREEN: 6 });
});

test('LMAO: creator rugged + one wallet at 50.05% → red, reasons in verdict.py order', () => {
  const v = verdictOf(bySymbol('LMAO'));
  assert.equal(v.verdict, 2);
  const codes = v.reasons.map((r) => r.code);
  assert.deepEqual(codes.slice(0, 2), ['CREATOR_RUGGED', 'SINGLE_HOLDER']);
  assert.ok(codes.includes('HOLDER_CONCENTRATION') && codes.includes('NEW_LAUNCH') && codes.includes('FEW_HOLDERS'));
  const single = v.reasons.find((r) => r.code === 'SINGLE_HOLDER')!;
  assert.equal(single.value, 50.05);
  assert.equal(v.numbers.creatorRugs, 1);
  for (const r of v.reasons) {
    assert.match(r.code, /^[A-Z0-9_]+$/);
    assert.ok(typeof r.value === 'number' || typeof r.value === 'boolean');
    assert.ok(r.text.length > 0);
  }
});

test('SHHFT: bot volume (0.06% organic of $10,286) → red ORGANIC_SHARE_LOW with a numeric share', () => {
  const v = verdictOf(bySymbol('SHHFT'));
  assert.equal(v.verdict, 2);
  const r = v.reasons.find((x) => x.code === 'ORGANIC_SHARE_LOW')!;
  assert.equal(typeof r.value, 'number');
  assert.ok((r.value as number) < 0.01);
  assert.match(r.text, /0\.06% of the \$10,286 traded in 1h/);
  assert.ok(v.numbers.volume1h > 10_000);
  assert.equal(v.numbers.organicShare1h, r.value);
});

test('green coin has no reasons and full numbers', () => {
  const v = verdictOf(bySymbol('Zhaki'));
  assert.equal(v.verdict, 0);
  assert.deepEqual(v.reasons, []);
  assert.equal(v.numbers.mintAuthority, true); // true = révoqué
  assert.equal(v.numbers.freezeAuthority, true);
  assert.equal(v.numbers.holders, 517);
  assert.ok(v.numbers.top10Pct > 0 && v.numbers.top10Pct < 100);
  assert.ok(v.numbers.ageMin > 30);
  assert.deepEqual(v.sources, { jupiter: 'ok', rugcheck: 'ok', rpc: 'skipped' });
  assert.match(summarize(v), /No red flags/);
});

test('verified asset → separate tab, amber VERIFIED_ASSET, never green', () => {
  const t = bySymbol('cbBTC');
  const v = computeVerdict({ mint: t.id, token: ok(t), rugcheck: skipped(), rpc: skipped(), now: SNAPSHOT_NOW });
  assert.equal(v.verdict, 1);
  assert.deepEqual(v.reasons.map((r) => r.code), ['VERIFIED_ASSET']);
});

test('fail closed: RugCheck in error → amber DATA_MISSING, never green', () => {
  const t = bySymbol('Zhaki');
  const v = verdictOf(t, { rugcheck: fail('HTTP 429') });
  assert.equal(v.verdict, 1);
  assert.ok(v.reasons.some((r) => r.code === 'DATA_MISSING'));
  assert.equal(v.sources.rugcheck, 'error');
});

test('fail closed: Jupiter in error or token unknown → amber', () => {
  const t = bySymbol('Zhaki');
  const a = verdictOf(t, { token: fail('timeout') });
  assert.equal(a.verdict, 1);
  assert.equal(a.numbers.holders, -1);
  const b = verdictOf(t, { token: ok(null) });
  assert.equal(b.verdict, 1);
  assert.ok(b.reasons.some((r) => r.text === 'Token unknown to Jupiter'));
  // Les rouges de RugCheck restent rouges même sans Jupiter.
  const lmao = bySymbol('LMAO');
  assert.equal(verdictOf(lmao, { token: fail('down') }).verdict, 2);
});

test('fail closed: every source down → amber, never green', () => {
  const v = computeVerdict({ mint: bySymbol('Zhaki').id, token: fail('x'), rugcheck: fail('x'), rpc: fail('x'), now: SNAPSHOT_NOW });
  assert.equal(v.verdict, 1);
  assert.equal(v.reasons.filter((r) => r.code === 'DATA_MISSING').length, 3);
});

test('RPC: active mint or freeze authority on a clean coin → red; RPC error → amber', () => {
  const t = bySymbol('Zhaki');
  const a = verdictOf(t, { rpc: ok(parseMintAccount(mintAccount({ mintAuthority: '5knHTGMqWZQBLQFXraSZuKhJhYvmkQ6QQd9DGXgJiLm4' }))) });
  assert.equal(a.verdict, 2);
  assert.deepEqual(a.reasons.map((r) => r.code), ['MINT_AUTHORITY_ACTIVE']);
  assert.equal(a.numbers.mintAuthority, false);
  const b = verdictOf(t, { rpc: ok(parseMintAccount(mintAccount({ freezeAuthority: '5knHTGMqWZQBLQFXraSZuKhJhYvmkQ6QQd9DGXgJiLm4' }))) });
  assert.deepEqual(b.reasons.map((r) => r.code), ['FREEZE_AUTHORITY_ACTIVE']);
  assert.equal(verdictOf(t, { rpc: ok(parseMintAccount(mintAccount())) }).verdict, 0);
  assert.equal(verdictOf(t, { rpc: fail('HTTP 429') }).verdict, 1);
  assert.equal(verdictOf(t, { rpc: ok(parseMintAccount(null)) }).verdict, 1); // compte introuvable
});

test('Jupiter audit without mintAuthorityDisabled on a memecoin → red (fallback when RPC is skipped)', () => {
  const t = structuredClone(bySymbol('Zhaki'));
  delete t.audit!.mintAuthorityDisabled;
  assert.deepEqual(verdictOf(t).reasons.map((r) => r.code), ['MINT_AUTHORITY_ACTIVE']);
});

test('replica: real coin verdict, replicaOf set, devnet authorities add red reasons', () => {
  const real = bySymbol('Zhaki');
  const dev = 'So11111111111111111111111111111111111111112';
  const clean = computeVerdict({
    mint: dev, replicaOf: real.id, token: ok(real), rugcheck: ok(rc(real.id)!), rpc: ok(parseMintAccount(mintAccount())),
    replicaRpc: ok(parseMintAccount(mintAccount())), now: SNAPSHOT_NOW,
  });
  assert.equal(clean.verdict, 0);
  assert.equal(clean.mint, dev);
  assert.equal(clean.replicaOf, real.id);
  const dirty = computeVerdict({
    mint: dev, replicaOf: real.id, token: ok(real), rugcheck: ok(rc(real.id)!), rpc: ok(parseMintAccount(mintAccount())),
    replicaRpc: ok(parseMintAccount(mintAccount({ mintAuthority: dev, freezeAuthority: dev }))), now: SNAPSHOT_NOW,
  });
  assert.equal(dirty.verdict, 2);
  assert.deepEqual(dirty.reasons.map((r) => r.code), ['MINT_AUTHORITY_ACTIVE', 'FREEZE_AUTHORITY_ACTIVE']);
  assert.match(dirty.reasons[0].text, /^Devnet replica: /);
  assert.equal(dirty.numbers.mintAuthority, false);
  const missing = computeVerdict({
    mint: dev, replicaOf: real.id, token: ok(real), rugcheck: ok(rc(real.id)!), rpc: skipped(), replicaRpc: fail('timeout'), now: SNAPSHOT_NOW,
  });
  assert.equal(missing.verdict, 1);
  // Réplique d'un coin rouge : reste rouge.
  const lmao = bySymbol('LMAO');
  const red = computeVerdict({ mint: dev, replicaOf: lmao.id, token: ok(lmao), rugcheck: ok(rc(lmao.id)!), rpc: skipped(), replicaRpc: ok(parseMintAccount(mintAccount())), now: SNAPSHOT_NOW });
  assert.equal(red.verdict, 2);
});

test('number formatting is locale independent', () => {
  assert.equal(usd0(10286.4), '$10,286');
  assert.equal(usd0(1234567.8), '$1,234,568');
  assert.equal(usd0(999), '$999');
  assert.equal(pct2(0.0006), '0.06%');
  assert.equal(pct2(0.00001), '<0.01%');
  assert.equal(pct2(0), '0.00%');
});
