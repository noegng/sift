// Monde de démo : un « USDC » de test, des marchés Manifest « répliques » de vrais coins mainnet, un teneur de
// marché indépendant, et le coffre alimenté via `fund` (sans signature du propriétaire).
// Le verdict d'une réplique est celui du coin réel (serveur de risque) ; ses droits de création et de gel
// reproduisent ceux du coin réel, pour que le contrôle on-chain du programme joue aussi.
//
// Usage : RPC=http://127.0.0.1:8899 node src/world.mjs [world.config.json]
//   Sur devnet : RPC=https://api.devnet.solana.com PAYER_KEYPAIR=<chemin hors dépôt> node src/world.mjs …
//   OWNER_KEYPAIR absent et OWNER_PUBKEY donné : le coffre est créé par le téléphone (initIx via MWA).
// Sortie : .run/world.json (adresses, sans secret) et .run/replicas.json (registre pour le serveur de risque).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import {
  AuthorityType, MINT_SIZE, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createInitializeMint2Instruction,
  createMintToInstruction, createSetAuthorityInstruction, getAssociatedTokenAddressSync, getMinimumBalanceForRentExemptMint,
} from '@solana/spl-token';
import { configPda, decodeConfig, fundIx, initIx, vaultPda, MANIFEST_PROGRAM_ID } from '../../../packages/guard-client/src/index.js';
import { IS_LOCAL, RPC, conn, ensureSol, loadKey, priceToManifest, send, writeJson } from './chain.mjs';

const M = createRequire(import.meta.url)('@cks-systems/manifest-sdk');
const cfgPath = process.argv[2] ?? new URL('../world.config.json', import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const QUOTE_DECIMALS = 6;

const payer = process.env.PAYER_KEYPAIR ? loadKey('payer', { path: process.env.PAYER_KEYPAIR, create: false }) : loadKey('payer');
const maker = loadKey('maker');
const bot = loadKey('bot');
const ownerKey = process.env.OWNER_KEYPAIR ? loadKey('owner', { path: process.env.OWNER_KEYPAIR, create: false })
  : (process.env.OWNER_PUBKEY ? null : loadKey('owner'));
const owner = ownerKey ? ownerKey.publicKey : new PublicKey(process.env.OWNER_PUBKEY);
const oracle = new PublicKey(process.env.ORACLE_PUBKEY ?? cfg.oraclePubkey ?? (() => { throw new Error('ORACLE_PUBKEY manquant (clé publique du serveur de risque)'); })());
const config = configPda(owner), vault = vaultPda(owner);

const mintRent = await getMinimumBalanceForRentExemptMint(conn);
const newMintIxs = (mint, decimals, freeze) => [
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, space: MINT_SIZE, lamports: mintRent, programId: TOKEN_PROGRAM_ID }),
  createInitializeMint2Instruction(mint.publicKey, decimals, payer.publicKey, freeze),
];
const ataOf = (mint, owner) => getAssociatedTokenAddressSync(mint, owner, true);
const ataIx = (mint, owner) => createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ataOf(mint, owner), owner, mint);
const step = (label, r) => {
  console.log(`${r.ok ? 'OK  ' : 'ÉCHEC'} ${label}${r.cu ? `  (${r.cu} CU)` : ''}${r.ok ? '' : `  → ${r.error?.name}: ${r.error?.message}`}`);
  if (!r.ok) throw new Error(`étape échouée : ${label}`);
  return r;
};
const trimDeposit = (ix) => { ix.data = ix.data.subarray(0, ix.data.length - 1); return ix; }; // SDK 0.2.38 (spike B)
const depositIx = (payerPk, market, traderToken, mint, atoms) => trimDeposit(M.createDepositInstruction(
  { payer: payerPk, market, traderToken, vault: M.getVaultAddress(market, mint), mint },
  { params: { amountAtoms: atoms, traderIndexHint: null }, traderIndexHint: null },
));
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
/** BatchUpdate brut du teneur de marché : plusieurs ordres limites (format prouvé par la CPI du garde). */
function makerOrdersIx(market, orders) {
  const parts = [Buffer.from([6, 0]), u32(0), u32(orders.length)];
  for (const o of orders) parts.push(u64(o.baseAtoms), u32(o.mantissa), Buffer.from([o.exponent & 0xff, o.isBid ? 1 : 0]), u32(0), Buffer.from([0]));
  return new TransactionInstruction({ programId: MANIFEST_PROGRAM_ID, data: Buffer.concat(parts), keys: [
    { pubkey: maker.publicKey, isSigner: true, isWritable: true },
    { pubkey: market, isSigner: false, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ] });
}

console.log(`RPC ${RPC} | coffre ${config.toBase58()} (propriétaire ${owner.toBase58()}) | agent ${bot.publicKey.toBase58()} | oracle ${oracle.toBase58()}`);
await ensureSol(payer.publicKey, IS_LOCAL ? 50 : 0.5, null);
for (const k of [maker.publicKey, bot.publicKey]) await ensureSol(k, IS_LOCAL ? 5 : 0.2, payer);
if (ownerKey) await ensureSol(owner, IS_LOCAL ? 5 : 0.1, payer);

// 1. « USDC » de test : 6 décimales, autorité = payeur (sert à alimenter le teneur de marché et le coffre)
let quote;
if (cfg.quoteMint) quote = new PublicKey(cfg.quoteMint);
else {
  const q = Keypair.generate();
  step('USDC de test (mint)', await send(newMintIxs(q, QUOTE_DECIMALS, null), [payer, q]));
  quote = q.publicKey;
}
console.log(`USDC de test : ${quote.toBase58()}`);

// 2. Coffre : créé ici si on a la clé du propriétaire, sinon par le téléphone
if (!(await conn.getAccountInfo(config))) {
  if (!ownerKey) throw new Error(`coffre ${config.toBase58()} absent : le créer depuis l'app (Create vault), puis relancer`);
  const l = cfg.limits;
  step('init du coffre (limites du mandat)', await send([initIx({
    owner, bot: bot.publicKey, oracle, collarBps: l.collarBps, maxBaseAtoms: BigInt(l.maxBaseAtoms ?? '18446744073709551615'),
    dailyBudget: Math.round(l.dailyBudgetUsd * 10 ** QUOTE_DECIMALS), refMantissa: 1, refExponent: 0,
    maxQuotePerTrade: Math.round(l.maxPerTradeUsd * 10 ** QUOTE_DECIMALS),
  })], [ownerKey]));
}
const c = decodeConfig((await conn.getAccountInfo(config)).data);
if (!c.oracle.equals(oracle)) console.log(`ATTENTION : le coffre attend l'oracle ${c.oracle.toBase58()}, pas ${oracle.toBase58()}`);
await ensureSol(vault, IS_LOCAL ? 1 : 0.1, payer); // loyer des sièges Manifest payé par le coffre

// 3. Répliques
step('comptes USDC du coffre et du teneur de marché', await send([ataIx(quote, vault), ataIx(quote, maker.publicKey)], [payer]));
const vaultQuote = { address: ataOf(quote, vault) }, makerQuote = { address: ataOf(quote, maker.publicKey) };
const replicas = [];
for (const r of cfg.replicas) {
  const dec = r.decimals ?? 6;
  const mintKp = Keypair.generate();
  const mint = mintKp.publicKey;
  const { mantissa, exponent } = priceToManifest(r.priceUsd, dec, QUOTE_DECIMALS);
  // le teneur de marché reçoit de quoi vendre ~ inventoryUsd, puis le créateur renonce (sauf si le vrai coin ne l'a pas fait)
  const inventoryUsd = cfg.makerInventoryUsd ?? 2000;
  const baseInventory = BigInt(Math.round((inventoryUsd / r.priceUsd) * 10 ** dec));
  const makerBase = { address: ataOf(mint, maker.publicKey) };
  step(`${r.symbol} : mint réplique, inventaire du teneur de marché${r.mintAuthorityActive ? '' : ', le créateur renonce'}`, await send([
    ...newMintIxs(mintKp, dec, r.freezeAuthorityActive ? payer.publicKey : null),
    ataIx(mint, maker.publicKey),
    createMintToInstruction(mint, makerBase.address, payer.publicKey, baseInventory),
    ...(r.mintAuthorityActive ? [] : [createSetAuthorityInstruction(mint, payer.publicKey, AuthorityType.MintTokens, null)]),
    createMintToInstruction(quote, makerQuote.address, payer.publicKey, BigInt(inventoryUsd * 10 ** QUOTE_DECIMALS)),
  ], [payer, mintKp]));

  const mk = Keypair.generate();
  step(`${r.symbol} : marché Manifest (réplique de ${r.realMint.slice(0, 6)}…)`, await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mk.publicKey, space: 256, lamports: await conn.getMinimumBalanceForRentExemption(256), programId: MANIFEST_PROGRAM_ID }),
    M.ManifestClient['createMarketIx'](payer.publicKey, mint, quote, mk.publicKey),
  ], [payer, mk]));
  const market = mk.publicKey;
  step(`${r.symbol} : siège + dépôts du teneur de marché`, await send([
    M.createClaimSeatInstruction({ payer: maker.publicKey, market }),
    depositIx(maker.publicKey, market, makerBase.address, mint, baseInventory),
    depositIx(maker.publicKey, market, makerQuote.address, quote, BigInt(inventoryUsd * 10 ** QUOTE_DECIMALS)),
  ], [maker]));
  // échelle de prix : ventes à +0,2 %, +1 %, +3 % ; achats à -0,2 %, -1 %, -3 % (chaque niveau ~ 1/8 de l'inventaire)
  const lvl = baseInventory / 8n;
  const orders = [1.002, 1.01, 1.03].map((f) => ({ baseAtoms: lvl, mantissa: Math.round(mantissa * f), exponent, isBid: false }))
    .concat([0.998, 0.99, 0.97].map((f) => ({ baseAtoms: lvl / 2n, mantissa: Math.round(mantissa * f), exponent, isBid: true })));
  step(`${r.symbol} : échelle de prix du teneur de marché`, await send([makerOrdersIx(market, orders)], [maker]));

  // 4. Coffre : siège + dépôt de quote via `fund` (sans permission ; le payeur signe, pas le propriétaire)
  const perMarket = BigInt(Math.round((cfg.vaultUsdPerMarket ?? 100) * 10 ** QUOTE_DECIMALS));
  step(`${r.symbol} : fund ClaimSeat + Deposit ${cfg.vaultUsdPerMarket ?? 100} USDC (coffre)`, await send([
    createMintToInstruction(quote, vaultQuote.address, payer.publicKey, perMarket),
    fundIx({ payer: payer.publicKey, owner, manifestIx: M.createClaimSeatInstruction({ payer: vault, market }) }),
    fundIx({ payer: payer.publicKey, owner, manifestIx: depositIx(vault, market, vaultQuote.address, quote, perMarket) }),
  ], [payer]));

  replicas.push({
    symbol: r.symbol, devnetMint: mint.toBase58(), realMint: r.realMint, market: market.toBase58(), decimals: dec,
    priceUsd: r.priceUsd, mintAuthorityActive: !!r.mintAuthorityActive, freezeAuthorityActive: !!r.freezeAuthorityActive,
    description: r.description ?? '', staged: !!r.staged, createdAt: Math.floor(Date.now() / 1000),
  });
}

const world = { rpc: RPC, programId: '6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m', owner: owner.toBase58(), config: config.toBase58(),
  vault: vault.toBase58(), bot: bot.publicKey.toBase58(), oracle: oracle.toBase58(), maker: maker.publicKey.toBase58(), quote: quote.toBase58(), replicas };
console.log(`\nmonde écrit : ${writeJson('world.json', world)}`);
console.log(`registre des répliques : ${writeJson('replicas.json', replicas.map(({ devnetMint, realMint, symbol, market, description, staged, createdAt }) => ({ devnetMint, realMint, symbol, market, description, staged, createdAt })))}`);
