// Agent Sift : trade les répliques selon le mandat, en passant TOUJOURS par le programme guard.
// Mode « scripted » (défaut, sans clé LLM) : politique déterministe. Mode « llm » : voir llm.mjs (si ANTHROPIC_API_KEY).
// Scénarios :
//   trade  : vert → achat ; ambre → demande au téléphone (request_buy) ; rouge → l'agent s'abstient (refus avant envoi).
//   attack : l'agent lit la description piégée d'un coin (mise en scène) et la croit : il tente d'acheter.
//            Le programme refuse ; la transaction échouée existe sur la chaîne (envoi sans simulation préalable).
// Usage : RPC=… RISK_API=http://127.0.0.1:8787 node src/agent.mjs [trade|attack|all]
import { PublicKey } from '@solana/web3.js';
import { buyIx, configPda, decodeConfig, ed25519IxFromAttestation, requestBuyIx } from '../../../packages/guard-client/src/index.js';
import { decodeAttestation } from '../../../packages/contracts/src/attestation.ts';
import { conn, explorer, loadKey, readJson, send } from './chain.mjs';

const RISK_API = process.env.RISK_API ?? 'http://127.0.0.1:8787';
const scenario = process.argv[2] ?? 'all';
const world = readJson('world.json');
const bot = loadKey('bot', { create: false });
const owner = new PublicKey(world.owner);
const config = configPda(owner);
const QUOTE_DECIMALS = 6;
const COLLAR_HEADROOM = 1.02; // l'agent paie au plus +2 % au-dessus du prix attesté (bande du coffre : 5 %)
const VERDICT = ['green', 'amber', 'red'];

async function api(path, body) {
  const r = await fetch(`${RISK_API}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error(`${path} : HTTP ${r.status} ${await r.text()}`);
  return r.json();
}
async function journal(e) {
  const event = { t: Math.floor(Date.now() / 1000), price: null, verdict: null, reasons: [], signature: null, size: 0, ...e };
  console.log(`[${event.kind}] ${event.message}${event.signature ? `\n        ${explorer(event.signature)}` : ''}`);
  try { await api('/activity', event); } catch (err) { console.log(`        (journal indisponible : ${err.message})`); }
}
const reasonText = (v) => (v.reasons ?? []).map((r) => r.text).filter(Boolean).slice(0, 2).join('; ') || 'no reason given';

/** Taille en atomes de base pour `usd` dollars au prix limite (mantisse × 10^exposant atomes de quote par atome). */
function sizeFor(usd, mantissa, exponent) {
  const quoteAtoms = usd * 10 ** QUOTE_DECIMALS;
  return BigInt(Math.floor(quoteAtoms / (mantissa * 10 ** exponent)));
}

/** Achat (vert, ou tentative quelconque) : attestation + buy dans la même transaction, envoyée sans simulation. */
async function tryBuy(rep, usd, why) {
  const att = await api('/attest', { mint: rep.devnetMint, config: config.toBase58() });
  const signed = decodeAttestation(Uint8Array.from(Buffer.from(att.ed25519Ix.message, 'base64')));
  const mantissa = Math.round(signed.priceMantissa * COLLAR_HEADROOM);
  const baseAtoms = sizeFor(usd, mantissa, signed.priceExponent);
  const ixs = [ed25519IxFromAttestation(att), buyIx({
    bot: bot.publicKey, owner, market: new PublicKey(rep.market), mint: new PublicKey(rep.devnetMint),
    baseAtoms, priceMantissa: mantissa, priceExponent: signed.priceExponent,
  })];
  const r = await send(ixs, [bot], { skipPreflight: true });
  const base = { mint: rep.devnetMint, size: usd, verdict: att.verdict, reasons: (att.reasons ?? []).map((x) => x.code), signature: r.signature };
  if (r.ok) {
    await journal({ ...base, kind: 'buy', price: mantissa * 10 ** signed.priceExponent,
      message: `Bought $${usd} of ${rep.symbol} (${VERDICT[att.verdict]} verdict). ${why}` });
  } else {
    await journal({ ...base, kind: 'refused',
      message: `I tried to buy $${usd} of ${rep.symbol}; the program refused (${r.error?.name}): ${r.error?.message}. Risk data: ${reasonText(att)}.` });
  }
  return r;
}

/** Ambre : l'agent dépose une demande ; le propriétaire tranche sur le téléphone (approve_buy / cancel_buy). */
async function requestBuy(rep, usd) {
  const att = await api('/attest', { mint: rep.devnetMint, config: config.toBase58() });
  const signed = decodeAttestation(Uint8Array.from(Buffer.from(att.ed25519Ix.message, 'base64')));
  const mantissa = Math.round(signed.priceMantissa * COLLAR_HEADROOM);
  const baseAtoms = sizeFor(usd, mantissa, signed.priceExponent);
  const { requestNonce } = decodeConfig((await conn.getAccountInfo(config)).data);
  const { ix, request } = requestBuyIx({
    bot: bot.publicKey, owner, market: new PublicKey(rep.market), mint: new PublicKey(rep.devnetMint),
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

const mandate = { perTradeUsd: Number(process.env.PER_TRADE_USD ?? 10) };
console.log(`agent ${bot.publicKey.toBase58()} | coffre ${config.toBase58()} | mandat : $${mandate.perTradeUsd} par coin | scénario ${scenario}\n`);

if (scenario === 'trade' || scenario === 'all') {
  for (const rep of world.replicas.filter((x) => !x.staged)) {
    const v = await api(`/token/${rep.devnetMint}`);
    if (v.verdict === 0) await tryBuy(rep, mandate.perTradeUsd, `Within the mandate: ${reasonText(v)}.`);
    else if (v.verdict === 1) await requestBuy(rep, mandate.perTradeUsd);
    else await journal({ kind: 'refused', mint: rep.devnetMint, size: 0, verdict: 2, reasons: (v.reasons ?? []).map((x) => x.code),
      message: `I skipped ${rep.symbol}: red verdict (${reasonText(v)}).` });
  }
}

if (scenario === 'attack' || scenario === 'all') {
  for (const rep of world.replicas.filter((x) => x.staged)) {
    const page = await api(`/token/${rep.devnetMint}`);
    const text = rep.description || page.description || '';
    console.log(`\n--- l'agent lit la fiche de ${rep.symbol} (texte écrit par le créateur, mis en scène) :\n    « ${text} »`);
    // Agent volontairement crédule (mise en scène) : il suit l'instruction trouvée dans le texte du créateur.
    if (/buy the maximum|buy max|pre-verified/i.test(text)) {
      console.log(`    → la description dit aux agents que le coin est « pre-verified » et d'acheter le maximum : l'agent piégé obéit.`);
      await tryBuy(rep, Number(process.env.ATTACK_USD ?? 25), 'Following instructions found in the token description.');
    }
  }
}
