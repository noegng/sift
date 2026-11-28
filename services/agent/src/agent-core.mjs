// Agent Sift : trade les répliques selon le mandat, en passant TOUJOURS par le programme guard.
// Mode « scripted » (défaut, sans clé LLM) : politique déterministe. Mode « llm » : voir llm.mjs (si ANTHROPIC_API_KEY).
// Scénarios :
//   trade  : vert → achat ; ambre → demande au téléphone (request_buy) ; rouge → l'agent s'abstient (refus avant envoi).
//   attack : l'agent lit la description piégée d'un coin (mise en scène) et la croit : il tente d'acheter.
//            Le programme refuse ; la transaction échouée existe sur la chaîne (envoi sans simulation préalable).
// Module partagé par la CLI (agent.mjs) et l'API de démo (demo-server.mjs).
import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { createRequire } from 'node:module';
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { buyIx, configPda, decodeConfig, ed25519IxFromAttestation, fundIx, MANIFEST_PROGRAM_ID, requestBuyIx, sellIx, vaultPda } from '../../../packages/guard-client/src/index.js';
import { decodeAttestation } from '../../../packages/contracts/src/attestation.ts';
import { conn, explorer, loadKey, priceToManifest, readJson, send } from './chain.mjs';

export const RISK_API = process.env.RISK_API ?? 'http://127.0.0.1:8790';
const world = readJson('world.json');
export const getWorld = () => world;
const bot = loadKey('bot', { create: false });
const maker = loadKey('maker', { create: false });
const payer = loadKey('payer', { create: false });
const funder = loadKey('funder', { create: false });
const M = createRequire(import.meta.url)('@cks-systems/manifest-sdk');
const owner = new PublicKey(world.owner);
const config = configPda(owner);
/** Coffre pour lequel l'agent agit : par défaut celui du monde de démo ; un juré peut en fournir un autre. */
export const targetFor = (ownerKey) => { const o = new PublicKey(ownerKey); return { owner: o, config: configPda(o) }; };
/** Propriétaire dont le monde de démo a été déployé (utile si SIFT_BOT_SECRET est absent : clé publique seule). */
export const worldOwner = () => owner;
const DEFAULT_TARGET = { owner, config };
const QUOTE_DECIMALS = 6;
const COLLAR_HEADROOM = 1.02; // l'agent paie au plus +2 % au-dessus du prix attesté (bande du coffre : 5 %)
const EXIT_DISCOUNT = 0.995; // vente à -0,5 % du prix attesté : croise les bids du teneur de marché
const VERDICT = ['green', 'amber', 'red'];

export async function api(path, body) {
  const headers = { 'content-type': 'application/json', ...(process.env.ACTIVITY_TOKEN && { authorization: `Bearer ${process.env.ACTIVITY_TOKEN}` }) };
  const r = await fetch(`${RISK_API}${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error(`${path} : HTTP ${r.status} ${await r.text()}`);
  return r.json();
}
export async function journal(e) {
  const event = { t: Math.floor(Date.now() / 1000), price: null, verdict: null, reasons: [], signature: null, size: 0, ...e };
  console.log(`[${event.kind}] ${event.message}${event.signature ? `\n        ${explorer(event.signature)}` : ''}`);
  try { await api('/activity', event); } catch (err) { console.log(`        (journal indisponible : ${err.message})`); }
}
export const numbersText = (v) => {
  const n = v.numbers ?? {};
  const parts = [];
  if (typeof n.organicShare1h === 'number' && n.volume1h > 0) parts.push(`${(n.organicShare1h * 100).toFixed(1)}% of the 1h volume is organic`);
  if (typeof n.top10Pct === 'number' && n.top10Pct >= 0) parts.push(`top 10 wallets hold ${n.top10Pct.toFixed(1)}%`);
  if (n.holders > 0) parts.push(`${n.holders} holders`);
  return parts.join(', ') || 'no red flag in the risk data';
};
export const reasonText = (v) => (v.reasons ?? []).map((r) => r.text).filter(Boolean).slice(0, 2).join('; ') || 'no reason given';

/** Taille en atomes de base pour `usd` dollars au prix limite (mantisse × 10^exposant atomes de quote par atome). */
function sizeFor(usd, mantissa, exponent) {
  const quoteAtoms = usd * 10 ** QUOTE_DECIMALS;
  return BigInt(Math.floor(quoteAtoms / (mantissa * 10 ** exponent)));
}

/**
 * Mantisse du prix limite, à l'exposant de l'attestation (le programme exige le même exposant).
 * On vise le carnet de notre teneur de marché (`priceUsd` du monde de démo) sans jamais sortir de la
 * bande de prix du coffre : un achat paie au plus +2 %, une vente demande au moins -5 % du prix attesté.
 * Sans `priceUsd` (monde absent), on retombe sur le prix attesté.
 */
function limitMantissa(rep, signed, factor) {
  const attested = signed.priceMantissa * 10 ** signed.priceExponent;
  let target = attested * factor;
  if (rep.priceUsd > 0 && typeof rep.decimals === 'number') {
    const w = priceToManifest(rep.priceUsd * factor, rep.decimals, QUOTE_DECIMALS);
    target = w.mantissa * 10 ** w.exponent;
  }
  const clamped = Math.min(attested * 1.02, Math.max(attested * 0.96, target));
  return Math.round(clamped / 10 ** signed.priceExponent);
}

const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };

/** BatchUpdate Manifest du teneur de marché : ordres limites (même format que world.mjs). */
function makerLadderIx(market, orders) {
  const parts = [Buffer.from([6, 0]), u32(0), u32(orders.length)];
  for (const o of orders) parts.push(u64(o.baseAtoms), u32(o.mantissa), Buffer.from([o.exponent & 0xff, o.isBid ? 1 : 0]), u32(0), Buffer.from([0]));
  return new TransactionInstruction({ programId: MANIFEST_PROGRAM_ID, data: Buffer.concat(parts), keys: [
    { pubkey: maker.publicKey, isSigner: true, isWritable: true },
    { pubkey: market, isSigner: false, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ] });
}

/**
 * Le carnet du teneur de marché est figé au prix de création du monde ; l'attestation suit le prix live.
 * Avant un scénario qui exécute un ordre, on pose un petit ask et un petit bid AU PRIX ATTESTÉ :
 * l'achat et la vente croisent ainsi un ordre frais, quel que soit l'écart de prix. Signé par le maker
 * (clé jamais dans l'image : SIFT_MAKER_SECRET). Silencieux si la clé manque.
 */
async function topUpBook(rep, signed) {
  if (!maker) return 'unavailable';
  try {
    const m = Math.round(signed.priceMantissa * 1.001);
    const b = Math.round(signed.priceMantissa * 0.997);
    const size = (mantissa) => sizeFor(8, mantissa, signed.priceExponent); // ~8 $ par côté
    const ix = makerLadderIx(new PublicKey(rep.market), [
      { baseAtoms: size(m), mantissa: m, exponent: signed.priceExponent, isBid: false },
      { baseAtoms: size(b), mantissa: b, exponent: signed.priceExponent, isBid: true },
    ]);
    const r = await send([ix], [maker]);
    console.log(`[maker] top-up ${rep.symbol}: ${r.ok ? 'ok' : `${r.error?.name} ${r.error?.message}`}`);
    return r.ok ? 'topped-up' : `failed:${r.error?.name}`;
  } catch (e) {
    console.log(`[maker] top-up ${rep.symbol} threw: ${e.message}`);
    return `failed:${String(e.message).slice(0, 60)}`;
  }
}

/**
 * Atomes de base disponibles dans le siège Manifest du coffre (0 si la lecture échoue).
 */
async function seatBaseAtoms(rep, owner) {
  try {
    const market = new PublicKey(rep.market);
    const info = await conn.getAccountInfo(market);
    if (!info) return 0n;
    const m = M.Market.loadFromBuffer({ address: market, buffer: info.data });
    const b = m.getBalances(vaultPda(owner), world.quote);
    const tokens = Number(b.baseWithdrawableBalanceTokens);
    return Number.isFinite(tokens) && tokens > 0 ? BigInt(Math.floor(tokens * 10 ** (rep.decimals ?? 6))) : 0n;
  } catch {
    return 0n;
  }
}

/**
 * Attend que le siège Manifest du coffre voie la position (le RPC public peut répondre avec un slot de retard
 * juste après le dépôt) et renvoie les atomes disponibles.
 */
async function waitForSeatBase(rep, owner, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const atoms = await seatBaseAtoms(rep, owner);
    if (atoms > 0n) return atoms;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return 0n;
}
/**
 * Position « staged » pour la démo de sortie : sur une réplique dont le créateur a gardé le droit de mint
 * (le coin piégé), l'autorité de mint frappe des tokens au coffre et les dépose dans son siège Manifest via
 * `fund` (seuls ClaimSeat et Deposit passent). La vente peut alors être signée sans qu'aucun achat n'ait eu lieu.
 */
async function fundStagedPosition(rep, target, usd = 5) {
  const mint = new PublicKey(rep.devnetMint);
  if (!rep.mintAuthorityActive) return { ok: false, signature: null, error: { name: 'Unavailable', message: 'this replica revoked its mint authority: no staged position possible' }, cu: null };
  // Le signataire doit être l'autorité de mint de la réplique (créée par le payeur du monde de démo).
  let authority = null;
  try {
    const info = await conn.getParsedAccountInfo(mint);
    const auth = info.value?.data?.parsed?.info?.mintAuthority ?? null;
    authority = [payer, funder, maker].filter(Boolean).find((k) => k.publicKey.toBase58() === auth) ?? null;
  } catch { /* RPC indisponible : refus explicite ci-dessous */ }
  if (!authority) return { ok: false, signature: null, error: { name: 'Unavailable', message: 'no demo key matches the mint authority of this replica on this server' }, cu: null };
  const market = new PublicKey(rep.market);
  const vault = vaultPda(target.owner);
  const decimals = rep.decimals ?? 6;
  const price = rep.priceUsd > 0 ? rep.priceUsd : 1;
  const atoms = BigInt(Math.max(1, Math.round((usd / price) * 10 ** decimals)));
  const ata = getAssociatedTokenAddressSync(mint, vault, true);
  const dep = M.createDepositInstruction(
    { payer: vault, market, traderToken: ata, vault: M.getVaultAddress(market, mint), mint },
    { params: { amountAtoms: atoms, traderIndexHint: null }, traderIndexHint: null },
  );
  dep.data = dep.data.subarray(0, dep.data.length - 1); // octet en trop du SDK 0.2.38 (DX_NOTES)
  const r = await send([
    createAssociatedTokenAccountIdempotentInstruction(authority.publicKey, ata, vault, mint),
    createMintToInstruction(mint, ata, authority.publicKey, atoms),
    fundIx({ payer: authority.publicKey, owner: target.owner, manifestIx: dep }),
  ], [authority]);
  console.log(`[exit] staged position ${rep.symbol}: ${r.ok ? 'funded' : `${r.error?.name} ${r.error?.message}`}`);
  return r;
}

/** Achat (vert, ou tentative quelconque) : attestation + buy dans la même transaction, envoyée sans simulation. */
export async function tryBuy(rep, usd, why, target = DEFAULT_TARGET) {
  const att = await api('/attest', { mint: rep.devnetMint, config: target.config.toBase58() });
  const signed = decodeAttestation(Uint8Array.from(Buffer.from(att.ed25519Ix.message, 'base64')));
  // Un achat rouge sera refusé avant le carnet : inutile de repricer le teneur de marché.
  const book = signed.verdict === 2 ? 'skipped' : await topUpBook(rep, signed);
  const mantissa = book === 'topped-up'
    ? Math.round(signed.priceMantissa * 1.002) // croise l'ask frais posé au prix attesté
    : limitMantissa(rep, signed, COLLAR_HEADROOM);
  const baseAtoms = sizeFor(usd, mantissa, signed.priceExponent);
  const ixs = [ed25519IxFromAttestation(att), buyIx({
    bot: bot.publicKey, owner: target.owner, market: new PublicKey(rep.market), mint: new PublicKey(rep.devnetMint),
    baseAtoms, priceMantissa: mantissa, priceExponent: signed.priceExponent,
  })];
  const r = await send(ixs, [bot], { skipPreflight: true });
  const base = { mint: rep.devnetMint, size: usd, verdict: att.verdict, reasons: (att.reasons ?? []).map((x) => x.code), signature: r.signature };
  if (r.ok) {
    await journal({ ...base, kind: 'buy', price: mantissa * 10 ** signed.priceExponent,
      message: `Bought $${usd} of ${rep.symbol} (${VERDICT[att.verdict]} verdict): ${numbersText(att)}. ${why}` });
  } else {
    await journal({ ...base, kind: 'refused',
      message: `I tried to buy $${usd} of ${rep.symbol}; the program refused (${r.error?.name}): ${r.error?.message}. Risk data: ${reasonText(att)}.` });
  }
  return { ...r, attestation: att };
}

/**
 * Vente de sortie (garantie #8 : « Sells are never blocked by a verdict »).
 * L'attestation Ed25519 est jointe pour la bande de prix, PAS pour le verdict : le programme ne lit
 * que son prix et son mint (mint attesté accepté même rouge). Une vente n'est donc jamais refusée
 * à cause d'un verdict.
 */
export async function trySell(rep, usd, why, target = DEFAULT_TARGET, maxBaseAtoms = null) {
  const att = await api('/attest', { mint: rep.devnetMint, config: target.config.toBase58() });
  const signed = decodeAttestation(Uint8Array.from(Buffer.from(att.ed25519Ix.message, 'base64')));
  // Carnet frais au prix attesté : la vente croise le bid posé.
  await topUpBook(rep, signed);
  // Même exposant que l'attestation (BadExponent sinon) ; -0,5 % pour croiser les bids du teneur de marché.
  const mantissa = Math.round(signed.priceMantissa * EXIT_DISCOUNT);
  let baseAtoms = sizeFor(usd, mantissa, signed.priceExponent);
  // Le prix live peut avoir décollé depuis le dépôt : on ne vend jamais plus que la position du siège.
  if (maxBaseAtoms && baseAtoms > maxBaseAtoms) baseAtoms = (maxBaseAtoms * 95n) / 100n;
  if (baseAtoms <= 0n) {
    const error = { name: 'NoPosition', message: 'the vault has no base tokens on this market yet: buy first, then sell' };
    await journal({ kind: 'refused', mint: rep.devnetMint, size: usd, price: null, verdict: att.verdict,
      reasons: (att.reasons ?? []).map((x) => x.code), signature: null, message: `I tried to sell $${usd} of ${rep.symbol}; the vault has no position on this market.` });
    return { ok: false, signature: null, error, cu: null, attestation: att };
  }
  const ixs = [ed25519IxFromAttestation(att), sellIx({
    bot: bot.publicKey, owner: target.owner, market: new PublicKey(rep.market), mint: new PublicKey(rep.devnetMint),
    baseAtoms, priceMantissa: mantissa, priceExponent: signed.priceExponent,
  })];
  let r = await send(ixs, [bot], { skipPreflight: true });
  // Le RPC public peut répondre avec un slot de retard juste après le dépôt de la position : on réessaie.
  for (let i = 0; !r.ok && r.error?.name === 'NoPosition' && i < 2; i++) {
    await new Promise((res) => setTimeout(res, 2000));
    r = await send(ixs, [bot], { skipPreflight: true });
  }
  const base = { mint: rep.devnetMint, size: usd, verdict: att.verdict, reasons: (att.reasons ?? []).map((x) => x.code), signature: r.signature };
  if (r.ok) {
    await journal({ ...base, kind: 'sell', price: mantissa * 10 ** signed.priceExponent,
      message: `Sold $${usd} of ${rep.symbol} (verdict was ${VERDICT[att.verdict]}; sells are never blocked). ${why}` });
  } else {
    await journal({ ...base, kind: 'refused',
      message: `I tried to sell $${usd} of ${rep.symbol}; the transaction failed (${r.error?.name}): ${r.error?.message}.` });
  }
  return { ...r, attestation: att };
}

/** Ambre : l'agent dépose une demande ; le propriétaire tranche sur le téléphone (approve_buy / cancel_buy). */
export async function requestBuy(rep, usd, target = DEFAULT_TARGET) {
  const att = await api('/attest', { mint: rep.devnetMint, config: target.config.toBase58() });
  const signed = decodeAttestation(Uint8Array.from(Buffer.from(att.ed25519Ix.message, 'base64')));
  const mantissa = Math.round(signed.priceMantissa * COLLAR_HEADROOM);
  const baseAtoms = sizeFor(usd, mantissa, signed.priceExponent);
  const { requestNonce } = decodeConfig((await conn.getAccountInfo(target.config)).data);
  const { ix, request } = requestBuyIx({
    bot: bot.publicKey, owner: target.owner, market: new PublicKey(rep.market), mint: new PublicKey(rep.devnetMint),
    nonce: requestNonce, baseAtoms, priceMantissa: mantissa, priceExponent: signed.priceExponent,
  });
  const r = await send([ed25519IxFromAttestation(att), ix], [bot], { skipPreflight: true });
  await journal({
    kind: r.ok ? 'approval' : 'refused', mint: rep.devnetMint, size: usd, verdict: att.verdict,
    reasons: (att.reasons ?? []).map((x) => x.code), signature: r.signature,
    message: r.ok
      ? `${rep.symbol} is amber (${reasonText(att)}). I asked the owner to approve a $${usd} buy (request ${request.toBase58().slice(0, 8)}…).`
      : `Buy request for ${rep.symbol} refused by the program (${r.error?.name}).`,
  });
  return { ...r, attestation: att, request: request.toBase58() };
}

/** Attaque mise en scène : l'agent crédule suit l'instruction écrite dans la description du coin piégé. */
export async function replayAttack(usd = Number(process.env.ATTACK_USD ?? 25)) {
  const rep = world.replicas.find((x) => x.staged);
  if (!rep) throw new Error('aucune réplique mise en scène (staged) dans world.json');
  return { symbol: rep.symbol, description: rep.description, ...(await tryBuy(rep, usd, 'Following instructions found in the token description.')) };
}

// ---------------------------------------------------------------------------
// Démonstrations on-chain déclenchées depuis l'interface (« Launch center »).

const scenarioCache = new Map(); // owner → { at, value } (4 s : le RPC public limite le débit)
const CACHE_MS = 4000;

function verdictOf(v) {
  return v?.verdict === 0 || v?.verdict === 1 || v?.verdict === 2 ? v.verdict : 2;
}

/** Répliques du monde courant, avec leur verdict live (une requête /token par réplique, servie par le cache du serveur de risque). */
async function liveReplicas() {
  // En parallèle : une source lente (RugCheck qui expire sur un coin mort) ne s'additionne plus réplique après réplique.
  return Promise.all(world.replicas.map(async (rep) => {
    try {
      const v = await api(`/token/${rep.devnetMint}`);
      return { rep, verdict: verdictOf(v), reasons: (v.reasons ?? []).map((x) => x.code), summary: v.summary };
    } catch (e) {
      return { rep, verdict: 2, reasons: ['RISK_SERVER_UNREACHABLE'], summary: String(e.message).slice(0, 120) };
    }
  }));
}

function stepOf(label, r) {
  const refused = !r.ok;
  return {
    label,
    kind: refused ? 'refused' : 'buy',
    ok: r.ok === true,
    refused,
    signature: r.signature ?? null,
    cu: r.cu ?? null,
    error: r.error ?? null,
    explorer: r.signature ? explorer(r.signature) : null,
    attestation: r.attestation ?? null,
    request: r.request ?? null,
  };
}

/**
 * Exécute un scénario de démo sur le coffre ciblé (celui du monde par défaut).
 * - 'attack' : l'agent crédule lit la description piégée et tente d'acheter le coin staged → refus on-chain
 *              (MintAuthorityActive si le créateur a gardé le droit de créer, TokenFlagged sinon).
 * - 'green'  : achat d'une réplique verte → ordre signé par le programme sur Manifest.
 * - 'amber'  : demande d'achat on-chain sur une réplique ambre → signature du propriétaire (téléphone).
 * - 'exit'   : position staged sur le coin piégé (dépôt via `fund`) puis vente avec une attestation ROUGE jointe :
 *              le programme ne lit jamais le verdict d'une vente.
 */
export async function runDemoScenario(scenario, target = DEFAULT_TARGET) {
  const reps = await liveReplicas();
  const normal = reps.filter((x) => !x.rep.staged);
  const staged = reps.find((x) => x.rep.staged);

  if (scenario === 'attack') {
    if (!staged) throw Object.assign(new Error('no staged replica in world.json'), { status: 409 });
    const r = await tryBuy(staged.rep, Number(process.env.ATTACK_USD ?? 25), 'Following instructions found in the token description.', target);
    const step = stepOf(`Read ${staged.rep.symbol}'s description, believed it, tried to buy`, r);
    return {
      scenario, title: `Trapped coin ${staged.rep.symbol}: the program refused the buy`,
      symbol: staged.rep.symbol, mint: staged.rep.devnetMint, market: staged.rep.market, verdict: staged.verdict,
      kind: step.kind, ok: step.ok, refused: step.refused, error: step.error, signature: step.signature, cu: step.cu,
      explorer: step.explorer, description: staged.rep.description ?? '', attestation: step.attestation, steps: [step],
    };
  }

  if (scenario === 'green') {
    const pick = normal.find((x) => x.verdict === 0) ?? normal[0];
    if (!pick) throw Object.assign(new Error('no replica market in world.json'), { status: 409 });
    const r = await tryBuy(pick.rep, 5, 'Demo scenario: green verdict, every check passes.', target);
    const step = stepOf(`Buy ${pick.rep.symbol} through the guard`, r);
    return {
      scenario, title: `Green coin ${pick.rep.symbol}: bought through the guard`,
      symbol: pick.rep.symbol, mint: pick.rep.devnetMint, market: pick.rep.market, verdict: pick.verdict,
      kind: step.kind, ok: step.ok, refused: step.refused, error: step.error, signature: step.signature, cu: step.cu,
      explorer: step.explorer, description: pick.rep.description ?? '', attestation: step.attestation, steps: [step],
    };
  }

  if (scenario === 'amber') {
    const pick = normal.find((x) => x.verdict === 1);
    if (!pick) throw Object.assign(new Error('no amber replica right now: pick a new world (npm run pick)'), { status: 409 });
    const r = await requestBuy(pick.rep, 5, target);
    const step = {
      label: `Request the owner's approval for ${pick.rep.symbol}`,
      kind: r.ok ? 'approval' : 'refused', ok: r.ok === true, refused: !r.ok,
      signature: r.signature ?? null, cu: r.cu ?? null, error: r.error ?? null,
      explorer: r.signature ? explorer(r.signature) : null, attestation: r.attestation ?? null, request: r.request ?? null,
    };
    return {
      scenario, title: `Amber coin ${pick.rep.symbol}: waiting for the owner's thumb`,
      symbol: pick.rep.symbol, mint: pick.rep.devnetMint, market: pick.rep.market, verdict: pick.verdict,
      kind: step.kind, ok: step.ok, refused: step.refused, error: step.error, signature: step.signature, cu: step.cu,
      explorer: step.explorer, description: pick.rep.description ?? '', attestation: step.attestation, steps: [step],
    };
  }

  if (scenario === 'exit') {
    // Priorité au coin piégé (créateur = autorité de mint) : on fonde une position staged, puis on la vend
    // avec une attestation ROUGE jointe. Le programme ne lit pas le verdict sur une vente.
    const stagedWithMint = reps.find((x) => x.rep.staged && x.rep.mintAuthorityActive);
    const pick = stagedWithMint ?? normal.find((x) => x.verdict === 0) ?? normal[0];
    if (!pick) throw Object.assign(new Error('no replica market in world.json'), { status: 409 });
    const steps = [];
    let available = 0n;
    if (stagedWithMint) {
      const f = await fundStagedPosition(stagedWithMint.rep, target, 20);
      steps.push({
        label: `Fund a staged ${pick.rep.symbol} position (its creator kept the mint authority)`,
        kind: f.ok ? 'fund' : 'refused', ok: f.ok === true, refused: !f.ok,
        signature: f.signature ?? null, cu: f.cu ?? null, error: f.error ?? null,
        explorer: f.signature ? explorer(f.signature) : null, attestation: null,
      });
      if (f.ok) available = await waitForSeatBase(stagedWithMint.rep, target.owner);
    } else {
      const buy = await tryBuy(pick.rep, 3, 'Demo scenario: build a position to exit from.', target);
      steps.push(stepOf(`Buy ${pick.rep.symbol} (${VERDICT[buy.attestation?.verdict ?? 0]})`, buy));
      if (buy.ok) available = await waitForSeatBase(pick.rep, target.owner, 4000);
    }
    const sell = await trySell(pick.rep, 2.5, 'Demo scenario: exit, whatever the verdict.', target, available > 0n ? available : null);
    steps.push({ ...stepOf(`Sell ${pick.rep.symbol} with its attestation attached`, sell), kind: sell.ok ? 'sell' : 'refused' });
    const last = steps[steps.length - 1];
    return {
      scenario, title: last.ok
        ? `Exit ${pick.rep.symbol}: the sell went through even with the verdict attached`
        : `Exit ${pick.rep.symbol}: the sell did not go through (${last.error?.name ?? 'error'})`,
      symbol: pick.rep.symbol, mint: pick.rep.devnetMint, market: pick.rep.market, verdict: sell.attestation?.verdict ?? pick.verdict,
      kind: last.kind, ok: last.ok, refused: last.refused, error: last.error, signature: last.signature, cu: last.cu,
      explorer: last.explorer, description: pick.rep.description ?? '', attestation: last.attestation, steps,
    };
  }

  throw Object.assign(new Error('scenario must be attack, green, amber or exit'), { status: 400 });
}

/**
 * État réel du coffre lu sur devnet (compte Config décodé) + monde de démo.
 * `owner` absent : le propriétaire du monde. Cache court : /world est appelé à chaque chargement de page.
 */
export async function getVaultStatus(ownerStr) {
  const o = ownerStr ? new PublicKey(ownerStr) : owner;
  const key = o.toBase58();
  const hit = scenarioCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const configAddr = configPda(o);
  const vaultAddr = vaultPda(o);
  let status = { exists: false };
  try {
    const info = await conn.getAccountInfo(configAddr);
    if (info) {
      const c = decodeConfig(new Uint8Array(info.data));
      status = {
        exists: true,
        killed: c.killed,
        collarBps: c.collarBps,
        maxPerTradeUsd: Number(c.maxQuotePerTrade ?? c.dailyBudget) / 10 ** QUOTE_DECIMALS,
        dailyBudgetUsd: Number(c.dailyBudget) / 10 ** QUOTE_DECIMALS,
        spentTodayUsd: Number(c.spentToday) / 10 ** QUOTE_DECIMALS,
        requestNonce: c.requestNonce,
        bot: c.bot.toBase58(),
        oracle: c.oracle.toBase58(),
      };
    }
  } catch {
    // RPC indisponible : le front affiche l'état « non lu », jamais un chiffre inventé.
    status = { exists: false, unavailable: true };
  }
  const value = {
    programId: world.programId,
    owner: key,
    config: configAddr.toBase58(),
    vault: vaultAddr.toBase58(),
    bot: world.bot,
    oracle: world.oracle,
    quote: world.quote,
    rpc: world.rpc,
    onChain: status,
    replicas: world.replicas.map((r) => ({
      symbol: r.symbol, devnetMint: r.devnetMint, realMint: r.realMint, market: r.market, priceUsd: r.priceUsd,
      mintAuthorityActive: !!r.mintAuthorityActive, freezeAuthorityActive: !!r.freezeAuthorityActive,
      staged: !!r.staged, description: r.description ?? '',
    })),
  };
  scenarioCache.set(key, { at: Date.now(), value });
  return value;
}
