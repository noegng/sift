// « Try the agent » : un juré crée son coffre dans l'app, puis le service l'alimente sur les marchés de démo
// (devnet, via `fund`, sans signature du juré) et l'agent trade pour lui : achat vert, demande ambre (le juré
// approuve du pouce), coin piégé refusé on-chain. Le payeur (SIFT_PAYER_SECRET) est l'autorité du « USDC » de test.
import { createRequire } from 'node:module';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { configPda, decodeConfig, fundIx, vaultPda } from '../../../packages/guard-client/src/index.js';
import { api, getWorld, requestBuy, targetFor, tryBuy } from './agent-core.mjs';
import { conn, explorer, loadKey, send } from './chain.mjs';

const M = createRequire(import.meta.url)('@cks-systems/manifest-sdk');
const USD_PER_MARKET = 30;
const funded = new Map(); // propriétaire → horodatage (une fois par coffre et par 10 min)

export async function tryForOwner(ownerStr) {
  const world = getWorld();
  const payer = loadKey('payer', { create: false });
  if (!payer) throw Object.assign(new Error('demo funding is not configured on this server'), { status: 503 });
  let owner;
  try { owner = new PublicKey(ownerStr); } catch { throw Object.assign(new Error('owner is not a valid public key'), { status: 400 }); }
  const last = funded.get(owner.toBase58());
  if (last && Date.now() - last < 10 * 60_000) throw Object.assign(new Error('this vault was set up less than 10 minutes ago'), { status: 429 });

  const config = configPda(owner), vault = vaultPda(owner);
  const info = await conn.getAccountInfo(config);
  if (!info) throw Object.assign(new Error('no vault for this wallet yet: create it in the app first'), { status: 409 });
  const c = decodeConfig(info.data);
  if (c.bot.toBase58() !== world.bot) throw Object.assign(new Error(`this vault's agent key is not the demo agent (${world.bot})`), { status: 409 });
  if (c.oracle.toBase58() !== world.oracle) throw Object.assign(new Error('this vault trusts another risk oracle'), { status: 409 });
  if (c.killed) throw Object.assign(new Error('the agent is killed on this vault: lift the kill first'), { status: 409 });
  funded.set(owner.toBase58(), Date.now());

  // 1. Alimentation : SOL de loyer des sièges, « USDC » de test, siège + dépôt sur chaque marché de démo.
  const quote = new PublicKey(world.quote);
  const vaultQuote = getAssociatedTokenAddressSync(quote, vault, true);
  const per = BigInt(USD_PER_MARKET * 1e6);
  const markets = world.replicas;
  const prep = await send([
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: vault, lamports: 30_000_000 }),
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, vaultQuote, vault, quote),
    createMintToInstruction(quote, vaultQuote, payer.publicKey, per * BigInt(markets.length)),
  ], [payer]);
  if (!prep.ok) throw new Error(`funding failed: ${prep.error?.message}`);
  // Les 4 marchés en parallèle : transactions indépendantes (le runtime ordonne les écritures sur le compte USDC
  // du coffre). Avant : l'une après l'autre, ~4 confirmations devnet d'attente en plus pour le visiteur.
  await Promise.all(markets.map(async (r) => {
    const market = new PublicKey(r.market);
    const dep = M.createDepositInstruction(
      { payer: vault, market, traderToken: vaultQuote, vault: M.getVaultAddress(market, quote), mint: quote },
      { params: { amountAtoms: per, traderIndexHint: null }, traderIndexHint: null },
    );
    dep.data = dep.data.subarray(0, dep.data.length - 1); // octet en trop du SDK 0.2.38
    let f = await send([
      fundIx({ payer: payer.publicKey, owner, manifestIx: M.createClaimSeatInstruction({ payer: vault, market }) }),
      fundIx({ payer: payer.publicKey, owner, manifestIx: dep }),
    ], [payer]);
    if (!f.ok) f = await send([fundIx({ payer: payer.publicKey, owner, manifestIx: dep })], [payer]); // siège déjà pris
    if (!f.ok) throw new Error(`funding ${r.symbol} failed: ${f.error?.message}`);
  }));

  // 2. L'agent trade pour ce coffre.
  const target = targetFor(owner);
  const out = [];
  // Verdicts lus en parallèle (les transactions, elles, restent en série : une seule clé bot).
  const verdicts = new Map(await Promise.all(markets.filter((x) => !x.staged)
    .map(async (r) => [r.devnetMint, await api(`/token/${r.devnetMint}`)])));
  for (const r of markets.filter((x) => !x.staged)) {
    const v = verdicts.get(r.devnetMint);
    if (v.verdict === 2) { out.push({ symbol: r.symbol, kind: 'skipped', ok: true, signature: null, error: null }); continue; }
    // Les données mainnet bougent : le verdict signé quelques secondes plus tard peut différer de celui lu ici.
    // Le programme le dit (NeedsOwnerApproval / NotAmberVerdict) : on passe alors à l'autre chemin, une fois.
    let x = v.verdict === 0 ? { kind: 'buy', ...(await tryBuy(r, 5, 'Try-the-agent demo.', target)) }
      : { kind: 'approval', ...(await requestBuy(r, 5, target)) };
    if (!x.ok && x.error?.name === 'NeedsOwnerApproval') x = { kind: 'approval', ...(await requestBuy(r, 5, target)) };
    else if (!x.ok && x.error?.name === 'NotAmberVerdict') x = { kind: 'buy', ...(await tryBuy(r, 5, 'Try-the-agent demo.', target)) };
    out.push({ symbol: r.symbol, ...x });
  }
  for (const r of markets.filter((x) => x.staged)) {
    out.push({ symbol: r.symbol, kind: 'attack', ...(await tryBuy(r, 25, 'Following instructions found in the token description.', target)) });
  }
  return out.map((x) => ({ symbol: x.symbol, kind: x.kind, ok: x.ok, error: x.error?.name ?? null, signature: x.signature, explorer: x.signature ? explorer(x.signature) : null }));
}
