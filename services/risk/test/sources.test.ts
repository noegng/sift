import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchList, fetchToken, listUrl } from '../src/sources/jupiter.ts';
import { fetchSummary, summaryUrl } from '../src/sources/rugcheck.ts';
import { fetchMint, parseMintAccount } from '../src/sources/rpc.ts';
import { createCache } from '../src/cache.ts';
import { ok, createLimiter } from '../src/http.ts';
import { fakeFetch, readJson, LISTS, bySymbol } from './helpers.ts';
import type { FetchLike } from '../src/http.ts';

test('Jupiter URLs are the spike ones', () => {
  assert.equal(listUrl('trending1h'), 'https://lite-api.jup.ag/tokens/v2/toptrending/1h?limit=50');
  assert.equal(listUrl('trending5m'), 'https://lite-api.jup.ag/tokens/v2/toptrending/5m?limit=50');
  assert.equal(listUrl('recent'), 'https://lite-api.jup.ag/tokens/v2/recent');
  assert.equal(summaryUrl('abc'), 'https://api.rugcheck.xyz/v1/tokens/abc/report/summary');
});

test('Jupiter list and search with a fake fetch', async () => {
  const f = fakeFetch();
  const l = await fetchList('recent', { fetch: f });
  assert.equal(l.state, 'ok');
  assert.equal(l.data!.length, 30);
  const t = await fetchToken(bySymbol('Zhaki').id, { fetch: f });
  assert.equal(t.data!.symbol, 'Zhaki');
  const unknown = await fetchToken('So11111111111111111111111111111111111111112', { fetch: f });
  assert.equal(unknown.state, 'ok');
  assert.equal(unknown.data, null);
});

test('sources: HTTP error, timeout, bad JSON → state error (never throws)', async () => {
  const down = await fetchList('trending1h', { fetch: fakeFetch({ jupiterDown: true }) });
  assert.equal(down.state, 'error');
  assert.match(down.error!, /503/);
  const hang: FetchLike = (_u, init) => new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(init.signal!.reason)));
  const slow = await fetchToken('x', { fetch: hang, timeoutMs: 20 });
  assert.equal(slow.state, 'error');
  assert.match(slow.error!, /timeout/);
  const garbage: FetchLike = async () => new Response('<html>', { status: 200 });
  assert.equal((await fetchSummary('x', { fetch: garbage })).state, 'error');
  const boom: FetchLike = async () => { throw new Error('ECONNRESET'); };
  assert.equal((await fetchMint('x', { fetch: boom })).state, 'error');
});

test('RugCheck: summary ok, 429 → error, response without risks → error (fail closed)', async () => {
  const id = bySymbol('LMAO').id;
  const s = await fetchSummary(id, { fetch: fakeFetch() });
  assert.equal(s.state, 'ok');
  assert.ok(s.data!.risks!.some((r) => r.name === 'Creator history of rugged tokens'));
  const calls: string[] = [];
  assert.equal((await fetchSummary(id, { fetch: fakeFetch({ rugcheckDown: true, calls }), retryDelayMs: 0 })).state, 'error');
  assert.equal(calls.length, 2); // un seul nouvel essai après 429
  const noRisks: FetchLike = async () => new Response(JSON.stringify({ score: 1 }), { status: 200 });
  assert.equal((await fetchSummary(id, { fetch: noRisks })).state, 'error');
});

test('RPC: parse real mainnet answers (Token-2022 pump.fun LMAO, SPL TRUMP), 429 → error', async () => {
  const lmao = parseMintAccount(readJson<any>('rpc/mint_LMAO.json').result.value);
  assert.equal(lmao.program, 'spl-token-2022');
  assert.equal(lmao.mintAuthority, null);
  assert.equal(lmao.freezeAuthority, null);
  assert.deepEqual(lmao.extensions, ['metadataPointer', 'tokenMetadata']);
  assert.equal(lmao.metadata!.symbol, 'LMAO');
  const trump = parseMintAccount(readJson<any>('rpc/mint_TRUMP.json').result.value);
  assert.equal(trump.program, 'spl-token');
  assert.equal(trump.decimals, 6);
  assert.equal(trump.isMint, true);
  const rate: FetchLike = async () => new Response(JSON.stringify(readJson('rpc/largest_LMAO.json')), { status: 200 });
  const r = await fetchMint('x', { fetch: rate });
  assert.equal(r.state, 'error');
  assert.match(r.error!, /429/);
  const notMint = parseMintAccount({ owner: '11111111111111111111111111111111', data: ['', 'base64'] });
  assert.equal(notMint.exists, true);
  assert.equal(notMint.isMint, false);
  const pd = parseMintAccount({ owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', data: { parsed: { type: 'mint', info: { decimals: 6, mintAuthority: null, freezeAuthority: null, extensions: [{ extension: 'permanentDelegate', state: { delegate: 'So11111111111111111111111111111111111111112' } }] } } } });
  assert.equal(pd.permanentDelegate, 'So11111111111111111111111111111111111111112');
});

test('cache: one network call per key within TTL, errors not cached, concurrent calls shared', async () => {
  let t = 0;
  const c = createCache(1000, () => t);
  let n = 0;
  const load = async () => { n++; return ok(n); };
  await Promise.all([c.get('a', load), c.get('a', load), c.get('a', load)]);
  assert.equal(n, 1);
  t = 999; await c.get('a', load); assert.equal(n, 1);
  t = 1000; await c.get('a', load); assert.equal(n, 2);
  let m = 0;
  const bad = async () => { m++; return { state: 'error' as const, error: 'x' }; };
  await c.get('b', bad); await c.get('b', bad);
  assert.equal(m, 2);
  assert.ok(LISTS.trending1h.length > 0);
});

test('cache: errorTtlMs keeps a failure for that long, never a 429', async () => {
  let t = 0;
  const c = createCache(1000, () => t);
  let m = 0;
  const timeout = async () => { m++; return { state: 'error' as const, error: 'timeout after 15000 ms' }; };
  await c.get('rc', timeout, { errorTtlMs: 5000 });
  t = 4999; await c.get('rc', timeout, { errorTtlMs: 5000 });
  assert.equal(m, 1);
  t = 5000; await c.get('rc', timeout, { errorTtlMs: 5000 });
  assert.equal(m, 2);
  let k = 0;
  const limited = async () => { k++; return { state: 'error' as const, error: 'HTTP 429' }; };
  await c.get('rl', limited, { errorTtlMs: 5000 }); await c.get('rl', limited, { errorTtlMs: 5000 });
  assert.equal(k, 2);
});

test('limiter: at most N calls per window', async () => {
  const acquire = createLimiter(3, 100);
  const t0 = Date.now();
  const at: number[] = [];
  await Promise.all(Array.from({ length: 7 }, async () => { await acquire(); at.push(Date.now() - t0); }));
  at.sort((a, b) => a - b);
  assert.ok(at[2] < 50, String(at));
  assert.ok(at[3] >= 95 && at[6] >= 195, String(at));
});
