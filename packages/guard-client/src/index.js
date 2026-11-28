// Client du programme guard (Sift) : PDA, instructions, décodage du coffre, erreurs lisibles.
// JavaScript simple (ESM) pour servir tel quel à Node (agent, scripts), au web et à React Native.
// Seule dépendance : @solana/web3.js (fournie par le paquet qui importe ce client).
import { PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY, TransactionInstruction } from '@solana/web3.js';

export const GUARD_PROGRAM_ID = new PublicKey('6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m');
export const MANIFEST_PROGRAM_ID = new PublicKey('MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms');
export const ED25519_PROGRAM_ID = new PublicKey('Ed25519SigVerify111111111111111111111111111');

// Discriminants Anchor = sha256("global:<nom>")[0..8], précalculés pour ne pas dépendre de node:crypto (React Native).
const DISC = {
  init: [220, 59, 207, 236, 108, 250, 47, 100],
  buy: [102, 6, 61, 18, 1, 218, 235, 234],
  sell: [51, 230, 133, 164, 1, 127, 131, 173],
  request_buy: [193, 121, 33, 50, 5, 139, 217, 133],
  approve_buy: [219, 79, 87, 30, 229, 174, 203, 209],
  cancel_buy: [238, 76, 36, 218, 132, 177, 224, 233],
  kill: [46, 229, 132, 89, 87, 194, 20, 217],
  unkill: [45, 90, 54, 93, 174, 13, 157, 221],
  set_oracle: [186, 128, 81, 104, 74, 79, 18, 224],
  fund: [218, 188, 111, 221, 152, 113, 174, 7],
  forward: [45, 165, 201, 116, 206, 225, 241, 18],
};

/** Codes d'erreur du programme (6000 + index de l'enum G). Ne jamais renuméroter. */
export const GUARD_ERRORS = [
  ['Killed', 'kill switch is active'],
  ['TooBig', 'order size is above the per-trade cap'],
  ['BadExponent', 'price exponent differs from the reference price'],
  ['OutsideCollar', 'price is outside the price collar'],
  ['NoAttestation', 'no risk attestation before the buy'],
  ['BadAttestation', 'attestation is malformed or points at another instruction'],
  ['WrongOracle', 'attestation was signed by a key that is not the configured oracle'],
  ['AttestationMintMismatch', 'attestation is for another mint'],
  ['AttestationExpired', 'attestation has expired'],
  ['TokenFlagged', 'mint is flagged (red verdict): buying is forbidden'],
  ['NeedsOwnerApproval', 'amber verdict: the owner must sign the buy'],
  ['MintAuthorityActive', 'the mint authority is still active'],
  ['FreezeAuthorityActive', 'the freeze authority is still active'],
  ['NotATokenMint', 'account is not an SPL Token or Token-2022 mint'],
  ['MintMarketMismatch', 'mint is not the base mint of this market'],
  ['NotAManifestMarket', 'account is not a Manifest market'],
  ['AttestationConfigMismatch', 'attestation was issued for another vault'],
  ['DailyBudgetExceeded', 'daily budget exceeded'],
  ['NotAmberVerdict', 'only an amber verdict can become a buy request'],
  ['PriceOverflow', 'price or budget arithmetic overflowed'],
  ['WrongRequestConfig', 'buy request belongs to another config'],
  ['BudgetOverflow', 'daily budget accounting overflowed'],
  ['NonceOverflow', 'buy request nonce overflowed'],
  ['FundOpNotAllowed', 'fund only accepts Manifest ClaimSeat and Deposit'],
  ['ApprovalWindowClosed', 'the approval window (10 minutes after the request) is closed'],
  ['PermanentDelegate', 'Token-2022 permanent delegate: the creator can take tokens from your wallet'],
  ['TransferHook', "Token-2022 transfer hook: the creator's program can block your sells"],
  ['NonTransferable', 'Token-2022 non-transferable token: you could never sell it'],
  ['DefaultFrozen', 'Token-2022 accounts are frozen by default'],
  ['HighTransferFee', 'Token-2022 transfer fee above 5%'],
].map(([name, message], i) => ({ code: 6000 + i, name, message }));

const enc = new TextEncoder();
const bytes = (...parts) => {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const le = (n, size, signed = false) => {
  const b = new Uint8Array(size);
  const dv = new DataView(b.buffer);
  if (size === 1) signed ? dv.setInt8(0, n) : dv.setUint8(0, n);
  else if (size === 2) dv.setUint16(0, n, true);
  else if (size === 4) dv.setUint32(0, n, true);
  else if (size === 8) signed ? dv.setBigInt64(0, BigInt(n), true) : dv.setBigUint64(0, BigInt(n), true);
  return b;
};
const u8 = (n) => le(n, 1), i8 = (n) => le(n, 1, true), u16 = (n) => le(n, 2), u32 = (n) => le(n, 4), u64 = (n) => le(n, 8);
const data = (name, ...args) => toBuffer(bytes(Uint8Array.from(DISC[name]), ...args));
const toBuffer = (b) => (typeof Buffer !== 'undefined' ? Buffer.from(b) : b);
const key = (pubkey, isSigner = false, isWritable = false) => ({ pubkey: new PublicKey(pubkey), isSigner, isWritable });
const ix = (keys, d) => new TransactionInstruction({ programId: GUARD_PROGRAM_ID, keys, data: d });

// ---- PDA
export const configPda = (owner) => PublicKey.findProgramAddressSync([enc.encode('cfg'), new PublicKey(owner).toBytes()], GUARD_PROGRAM_ID)[0];
export const vaultPda = (owner) => PublicKey.findProgramAddressSync([enc.encode('vault'), new PublicKey(owner).toBytes()], GUARD_PROGRAM_ID)[0];
export const requestPda = (config, mint, nonce) => PublicKey.findProgramAddressSync(
  [enc.encode('req'), new PublicKey(config).toBytes(), new PublicKey(mint).toBytes(), u64(nonce)], GUARD_PROGRAM_ID)[0];

// ---- instructions
/** Création du coffre et des limites, signée par le propriétaire (le téléphone). */
export function initIx({ owner, bot, oracle, collarBps, maxBaseAtoms, dailyBudget, refMantissa, refExponent, maxQuotePerTrade = dailyBudget }) {
  return ix([key(owner, true, true), key(configPda(owner), false, true), key(vaultPda(owner)), key(SystemProgram.programId)],
    data('init', new PublicKey(bot).toBytes(), new PublicKey(oracle).toBytes(), u16(collarBps), u64(maxBaseAtoms), u64(dailyBudget), u32(refMantissa), i8(refExponent), u64(maxQuotePerTrade)));
}

function tradeKeys({ bot, owner, market, mint, approver }) {
  return [
    key(bot, true), key(configPda(owner), false, true), key(vaultPda(owner), false, true), key(market, false, true), key(mint),
    key(SYSVAR_INSTRUCTIONS_PUBKEY), key(SystemProgram.programId), key(MANIFEST_PROGRAM_ID),
    approver ? key(approver, true) : key(GUARD_PROGRAM_ID), // compte optionnel Anchor : absent = id du programme
  ];
}
/** Achat de l'agent ; à placer JUSTE APRÈS l'instruction Ed25519 de l'attestation. */
export const buyIx = (p) => ix(tradeKeys(p), data('buy', u64(p.baseAtoms), u32(p.priceMantissa), i8(p.priceExponent)));
/** Vente de l'agent : sans attestation (jamais bloquée par le verdict). */
export const sellIx = (p) => ix(tradeKeys(p), data('sell', u64(p.baseAtoms), u32(p.priceMantissa), i8(p.priceExponent)));

/** Demande d'achat ambre ; `nonce` = `request_nonce` lu dans le coffre (decodeConfig). */
export function requestBuyIx({ bot, owner, market, mint, nonce, baseAtoms, priceMantissa, priceExponent }) {
  const config = configPda(owner);
  const request = requestPda(config, mint, nonce);
  return { request, ix: ix([
    key(bot, true, true), key(config, false, true), key(request, false, true), key(market), key(mint),
    key(SYSVAR_INSTRUCTIONS_PUBKEY), key(SystemProgram.programId),
  ], data('request_buy', u64(baseAtoms), u32(priceMantissa), i8(priceExponent))) };
}
export const approveBuyIx = ({ owner, market, mint, request }) => ix([
  key(owner, true, true), key(configPda(owner), false, true), key(vaultPda(owner), false, true), key(market, false, true), key(mint),
  key(request, false, true), key(SystemProgram.programId), key(MANIFEST_PROGRAM_ID),
], data('approve_buy'));
export const cancelBuyIx = ({ owner, request }) => ix([key(owner, true, true), key(configPda(owner)), key(request, false, true)], data('cancel_buy'));
/** Kill : bloque l'agent et annule les ordres donnés (numéros de séquence Manifest du coffre).
 *  Sans marché ni ordre : le programme pose seulement le drapeau (le compte marché est ignoré). */
export const killIx = ({ owner, market = configPda(owner), orderSeqNumbers = [] }) => ix([
  key(owner, true), key(configPda(owner), false, true), key(vaultPda(owner), false, true), key(market, false, true),
  key(SystemProgram.programId), key(MANIFEST_PROGRAM_ID),
], data('kill', u32(orderSeqNumbers.length), ...orderSeqNumbers.map((s) => u64(s))));
export const unkillIx = ({ owner }) => ix([key(owner, true), key(configPda(owner), false, true)], data('unkill'));
export const setOracleIx = ({ owner, oracle }) => ix([key(owner, true), key(configPda(owner), false, true)], data('set_oracle', new PublicKey(oracle).toBytes()));
/** Alimentation sans permission (n'importe quel payeur) : ClaimSeat ou Deposit Manifest au nom du coffre. */
export function fundIx({ payer, owner, manifestIx }) {
  const d = manifestIx.data;
  return ix([
    key(payer, true), key(configPda(owner)), key(vaultPda(owner), false, true),
    ...manifestIx.keys.map((k) => ({ ...k, isSigner: false })), key(MANIFEST_PROGRAM_ID),
  ], data('fund', u32(d.length), Uint8Array.from(d)));
}
/** Le propriétaire fait passer une instruction Manifest signée par le coffre (siège, dépôt, retrait). */
export function forwardIx({ owner, manifestIx }) {
  const d = manifestIx.data;
  return ix([
    key(owner, true), key(configPda(owner)), key(vaultPda(owner), false, true),
    ...manifestIx.keys.map((k) => ({ ...k, isSigner: false })), key(MANIFEST_PROGRAM_ID),
  ], data('forward', u32(d.length), Uint8Array.from(d)));
}

/** Instruction Ed25519 de l'attestation, telle que renvoyée par POST /attest (champ ed25519Ix, base64). */
export function ed25519IxFromAttestation(att) {
  const raw = typeof Buffer !== 'undefined'
    ? Buffer.from(att.ed25519Ix.data, 'base64')
    : Uint8Array.from(atob(att.ed25519Ix.data), (c) => c.charCodeAt(0));
  return new TransactionInstruction({ programId: ED25519_PROGRAM_ID, keys: [], data: toBuffer(raw) });
}

// ---- lecture du coffre (compte Config, 161 octets ; ordre des champs de lib.rs)
export function decodeConfig(d) {
  const b = d instanceof Uint8Array ? d : Uint8Array.from(d);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const pk = (o) => new PublicKey(b.subarray(o, o + 32));
  return {
    owner: pk(8), bot: pk(40), oracle: pk(72),
    collarBps: dv.getUint16(104, true),
    maxBaseAtoms: dv.getBigUint64(106, true),
    dailyBudget: dv.getBigUint64(114, true),
    spentToday: dv.getBigUint64(122, true),
    dayStartTs: Number(dv.getBigInt64(130, true)),
    refMantissa: dv.getUint32(138, true),
    refExponent: dv.getInt8(142),
    killed: b[143] === 1,
    vaultBump: b[144],
    requestNonce: Number(dv.getBigUint64(145, true)),
    maxQuotePerTrade: b.length >= 161 ? dv.getBigUint64(153, true) : null,
  };
}

/** Erreur lisible depuis une exception web3.js, des logs, ou un `err` de transaction confirmée. */
export function parseGuardError(errOrLogs) {
  const text = Array.isArray(errOrLogs) ? errOrLogs.join('\n') : JSON.stringify(errOrLogs?.logs ?? errOrLogs?.transactionLogs ?? '') + String(errOrLogs?.message ?? '') + JSON.stringify(errOrLogs?.err ?? errOrLogs ?? '');
  const named = text.match(/Error Code: (\w+)/);
  if (named) return GUARD_ERRORS.find((e) => e.name === named[1]) ?? { code: null, name: named[1], message: named[1] };
  const hex = text.match(/custom program error: 0x([0-9a-f]+)/i);
  const custom = hex ? parseInt(hex[1], 16) : (text.match(/"Custom":(\d+)/) ? Number(text.match(/"Custom":(\d+)/)[1]) : null);
  if (custom !== null) return GUARD_ERRORS.find((e) => e.code === custom) ?? { code: custom, name: `Custom${custom}`, message: `program error ${custom}` };
  return null;
}
