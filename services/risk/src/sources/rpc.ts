// RPC Solana : compte du mint en jsonParsed (autorités de création et de gel, programme SPL ou Token-2022).
import { fetchJson, fail, ok, type HttpOpts, type Src } from '../http.ts';

export const MAINNET_RPC = 'https://api.mainnet-beta.solana.com';
export const DEVNET_RPC = 'https://api.devnet.solana.com';
export const SPL_TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export interface MintInfo {
  /** false : aucun compte à cette adresse sur ce cluster. */
  exists: boolean;
  /** false : le compte existe mais ce n'est pas un mint SPL / Token-2022. */
  isMint: boolean;
  program: 'spl-token' | 'spl-token-2022' | 'other' | null;
  owner: string | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number | null;
  supply: string | null;
  /** Noms des extensions Token-2022 (metadataPointer, tokenMetadata, permanentDelegate, …). */
  extensions: string[];
  /** Délégué permanent Token-2022 : peut déplacer les tokens de n'importe quel wallet. */
  permanentDelegate: string | null;
  /** Métadonnées Token-2022 écrites par le créateur (vecteur d'injection pour les agents). */
  metadata: { name: string; symbol: string; uri: string } | null;
}

export interface RpcOpts extends HttpOpts {
  url?: string;
}

interface ParsedExt { extension: string; state?: Record<string, unknown> }

export function parseMintAccount(value: unknown): MintInfo {
  const empty: MintInfo = {
    exists: false, isMint: false, program: null, owner: null, mintAuthority: null, freezeAuthority: null,
    decimals: null, supply: null, extensions: [], permanentDelegate: null, metadata: null,
  };
  if (value == null) return empty;
  const v = value as { owner?: string; data?: { program?: string; parsed?: { type?: string; info?: Record<string, unknown> } } };
  const owner = v.owner ?? null;
  const program = owner === SPL_TOKEN ? 'spl-token' : owner === TOKEN_2022 ? 'spl-token-2022' : 'other';
  const parsed = v.data && typeof v.data === 'object' ? v.data.parsed : undefined;
  if (program === 'other' || !parsed || parsed.type !== 'mint' || !parsed.info) {
    return { ...empty, exists: true, owner, program };
  }
  const info = parsed.info;
  const exts = (Array.isArray(info.extensions) ? info.extensions : []) as ParsedExt[];
  const pd = exts.find((e) => e.extension === 'permanentDelegate');
  const md = exts.find((e) => e.extension === 'tokenMetadata')?.state;
  return {
    exists: true,
    isMint: true,
    program,
    owner,
    mintAuthority: (info.mintAuthority as string | null) ?? null,
    freezeAuthority: (info.freezeAuthority as string | null) ?? null,
    decimals: typeof info.decimals === 'number' ? info.decimals : null,
    supply: typeof info.supply === 'string' ? info.supply : null,
    extensions: exts.map((e) => e.extension),
    permanentDelegate: (pd?.state?.delegate as string | null | undefined) ?? null,
    metadata: md ? { name: String(md.name ?? ''), symbol: String(md.symbol ?? ''), uri: String(md.uri ?? '') } : null,
  };
}

export async function fetchMint(mint: string, opts: RpcOpts = {}): Promise<Src<MintInfo>> {
  const r = await fetchJson<{ result?: { value?: unknown }; error?: { code?: number; message?: string } }>(opts.url ?? MAINNET_RPC, {
    ...opts,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }] }),
    },
  });
  if (r.state !== 'ok') return r as Src<MintInfo>;
  const body = r.data!;
  if (body.error) return fail(`RPC error ${body.error.code ?? ''}: ${body.error.message ?? 'unknown'}`.trim());
  if (!body.result || !('value' in body.result)) return fail('unexpected RPC response');
  return ok(parseMintAccount(body.result.value));
}
