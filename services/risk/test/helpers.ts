// Fixtures (instantané Jupiter + RugCheck du 27/11 19:58 Paris) et fetch simulé.
import { readFileSync, existsSync } from 'node:fs';
import { createPublicKey, verify } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { JupToken } from '../src/sources/jupiter.ts';
import type { RcSummary } from '../src/sources/rugcheck.ts';
import type { FetchLike } from '../src/http.ts';

export const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url));
/** verdict.py a tourné ~3 min après l'instantané (« launched 3 min ago » pour 18:58:27Z). */
export const SNAPSHOT_NOW = Date.parse('2026-11-27T19:01:30Z');

export const readJson = <T = unknown>(p: string): T => JSON.parse(readFileSync(FIX + p, 'utf8')) as T;
export const LISTS = {
  trending1h: readJson<JupToken[]>('jup_trending_1h.json'),
  trending5m: readJson<JupToken[]>('jup_trending_5m.json'),
  recent: readJson<JupToken[]>('jup_recent.json'),
};
export function rc(mint: string): RcSummary | null {
  const p = `${FIX}rc/${mint}.json`;
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as RcSummary) : null;
}
export function bySymbol(sym: string): JupToken {
  for (const l of Object.values(LISTS)) {
    const t = l.find((x) => x.symbol === sym);
    if (t) return t;
  }
  throw new Error(`no fixture token ${sym}`);
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export interface FakeOpts {
  /** mint → valeur `result.value` de getAccountInfo, par cluster. */
  mainnet?: Record<string, unknown>;
  devnet?: Record<string, unknown>;
  jupiterDown?: boolean;
  rugcheckDown?: boolean;
  rpcDown?: boolean;
  calls?: string[];
}

/** Compte de mint jsonParsed minimal. */
export function mintAccount(o: { mintAuthority?: string | null; freezeAuthority?: string | null; decimals?: number; program?: 'spl-token' | 'spl-token-2022' } = {}) {
  const program = o.program ?? 'spl-token';
  return {
    owner: program === 'spl-token' ? 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' : 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
    data: { program, parsed: { type: 'mint', info: { decimals: o.decimals ?? 6, isInitialized: true, supply: '1000000000', mintAuthority: o.mintAuthority ?? null, freezeAuthority: o.freezeAuthority ?? null } } },
  };
}

export function fakeFetch(o: FakeOpts = {}): FetchLike {
  const all = [...LISTS.trending1h, ...LISTS.trending5m, ...LISTS.recent];
  return async (url, init) => {
    o.calls?.push(url);
    const u = new URL(url);
    if (u.host === 'lite-api.jup.ag') {
      if (o.jupiterDown) return json({ error: 'down' }, 503);
      if (u.pathname.endsWith('/toptrending/1h')) return json(LISTS.trending1h);
      if (u.pathname.endsWith('/toptrending/5m')) return json(LISTS.trending5m);
      if (u.pathname.endsWith('/recent')) return json(LISTS.recent);
      if (u.pathname.endsWith('/search')) {
        const q = u.searchParams.get('query');
        return json(all.filter((t) => t.id === q).slice(0, 1));
      }
      return json({ error: 'not found' }, 404);
    }
    if (u.host === 'api.rugcheck.xyz') {
      if (o.rugcheckDown) return json({ error: 'rate limited' }, 429);
      const m = /\/tokens\/([^/]+)\/report\/summary$/.exec(u.pathname);
      const r = m ? rc(m[1]) : null;
      return r ? json(r) : json({ error: 'not found' }, 400);
    }
    if (u.host.includes('mainnet') || u.host.includes('devnet')) {
      if (o.rpcDown) return json({ jsonrpc: '2.0', error: { code: 429, message: 'Too many requests' }, id: 1 });
      const body = JSON.parse(String(init?.body));
      const mint = body.params[0];
      const map = u.host.includes('devnet') ? o.devnet ?? {} : o.mainnet ?? {};
      // Par défaut sur mainnet : un mint SPL sans droits (les coins des fixtures ont leurs droits révoqués).
      const value = mint in map ? map[mint] : u.host.includes('devnet') ? null : mintAccount();
      return json({ jsonrpc: '2.0', result: { context: { slot: 1 }, value }, id: 1 });
    }
    throw new Error(`unexpected URL in test: ${url}`);
  };
}

/** Vérifie une instruction Ed25519 (base64) avec node:crypto. */
export function verifyIx(dataB64: string) {
  const d = Buffer.from(dataB64, 'base64');
  const u16 = (o: number) => d.readUInt16LE(o);
  const header = { num: d[0], pad: d[1], sigOff: u16(2), sigIx: u16(4), pkOff: u16(6), pkIx: u16(8), msgOff: u16(10), msgLen: u16(12), msgIx: u16(14) };
  const pk = d.subarray(header.pkOff, header.pkOff + 32);
  const sig = d.subarray(header.sigOff, header.sigOff + 64);
  const msg = d.subarray(header.msgOff, header.msgOff + header.msgLen);
  const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pk.toString('base64url') }, format: 'jwk' });
  return { header, pk, sig, msg, valid: verify(null, msg, key, sig), length: d.length };
}
