// Agent Sift : trade les répliques selon le mandat, en passant TOUJOURS par le programme guard.
// Mode « scripted » (défaut, sans clé LLM) : politique déterministe. Mode « llm » : voir llm.mjs (si ANTHROPIC_API_KEY).
// Scénarios :
//   trade  : vert → achat ; ambre → demande au téléphone (request_buy) ; rouge → l'agent s'abstient (refus avant envoi).
//   attack : l'agent lit la description piégée d'un coin (mise en scène) et la croit : il tente d'acheter.
//            Le programme refuse ; la transaction échouée existe sur la chaîne (envoi sans simulation préalable).
// Module partagé par la CLI (agent.mjs) et l'API de démo (demo-server.mjs).
import { PublicKey } from '@solana/web3.js';
import { buyIx, configPda, decodeConfig, ed25519IxFromAttestation, requestBuyIx } from '../../../packages/guard-client/src/index.js';
import { decodeAttestation } from '../../../packages/contracts/src/attestation.ts';
import { conn, explorer, loadKey, readJson, send } from './chain.mjs';

export const RISK_API = process.env.RISK_API ?? 'http://127.0.0.1:8790';
const world = readJson('world.json');
export const getWorld = () => world;
const bot = loadKey('bot', { create: false });
const owner = new PublicKey(world.owner);
const config = configPda(owner);
/** Coffre pour lequel l'agent agit : par défaut celui du monde de démo ; un juré peut en fournir un autre. */
export const targetFor = (ownerKey) => { const o = new PublicKey(ownerKey); return { owner: o, config: configPda(o) }; };
const DEFAULT_TARGET = { owner, config };
const QUOTE_DECIMALS = 6;
const COLLAR_HEADROOM = 1.02; // l'agent paie au plus +2 % au-dessus du prix attesté (bande du coffre : 5 %)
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

/** Achat (vert, ou tentative quelconque) : attestation + buy dans la même transaction, envoyée sans simulation. */
export async function tryBuy(rep, usd, why, target = DEFAULT_TARGET) {
  const att = await api('/attest', { mint: rep.devnetMint, config: target.config.toBase58() });
  const signed = decodeAttestation(Uint8Array.from(Buffer.from(att.ed25519Ix.message, 'base64')));
  const mantissa = Math.round(signed.priceMantissa * COLLAR_HEADROOM);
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
  return r;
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
  return r;
}

/** Attaque mise en scène : l'agent crédule suit l'instruction écrite dans la description du coin piégé. */
export async function replayAttack(usd = Number(process.env.ATTACK_USD ?? 25)) {
  const rep = world.replicas.find((x) => x.staged);
  if (!rep) throw new Error('aucune réplique mise en scène (staged) dans world.json');
  return { symbol: rep.symbol, description: rep.description, ...(await tryBuy(rep, usd, 'Following instructions found in the token description.')) };
}
