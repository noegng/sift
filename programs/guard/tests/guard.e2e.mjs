// Tests E2E du programme guard v1 (« l'agent ne peut pas acheter un rug »).
// Validateur local hors ligne avec le VRAI programme Manifest (tests/fixtures/manifest.so) et guard.so.
// Lancement : bash run.sh (démarre le validateur, lance ce fichier, arrête le validateur).
// Chaque cas a un résultat attendu ; le processus sort en erreur si un seul diffère.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  Connection, Ed25519Program, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY,
  Transaction, TransactionInstruction, sendAndConfirmTransaction,
} from '@solana/web3.js';
import {
  AccountState, AuthorityType, ExtensionType, TOKEN_2022_PROGRAM_ID, createInitializeDefaultAccountStateInstruction,
  createInitializeMint2Instruction, createInitializeNonTransferableMintInstruction, createInitializePermanentDelegateInstruction,
  createInitializeTransferFeeConfigInstruction, createInitializeTransferHookInstruction, createMint, getMintLen,
  getOrCreateAssociatedTokenAccount, mintTo, setAuthority,
} from '@solana/spl-token';
import { encodeAttestation, canonicalReasons, base58Encode } from '../../../packages/contracts/src/attestation.ts';
const M = createRequire(import.meta.url)('@cks-systems/manifest-sdk');

const conn = new Connection(process.argv[2] ?? 'http://127.0.0.1:8899', 'confirmed');
const MANIFEST = new PublicKey('MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms');
const GUARD = new PublicKey('6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m');
const disc = (n) => createHash('sha256').update(`global:${n}`).digest().subarray(0, 8);
const u8 = (v) => Buffer.from([v]), i8 = (v) => Buffer.from([v & 0xff]);
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
const vec = (bufs) => Buffer.concat([u32(bufs.length), ...bufs]);

const owner = Keypair.generate(), bot = Keypair.generate(), oracle = Keypair.generate(), fakeOracle = Keypair.generate();
for (const k of [owner, bot]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 20 * LAMPORTS_PER_SOL));
const pda = (seeds) => PublicKey.findProgramAddressSync(seeds, GUARD)[0];
const config = pda([Buffer.from('cfg'), owner.publicKey.toBuffer()]);
const vault = pda([Buffer.from('vault'), owner.publicKey.toBuffer()]);
const results = [];

async function send(label, ixs, signers, expect) {
  let got, cu = '';
  try {
    const sig = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers);
    const m = (await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })).meta;
    got = 'OK';
    cu = `CU=${m.computeUnitsConsumed}`;
  } catch (e) {
    const logs = e?.transactionLogs ?? e?.logs ?? [];
    const line = logs.find((l) => l.includes('Error Code:')) ?? logs.find((l) => l.includes('failed')) ?? String(e.message);
    const code = line.match(/Error Code: (\w+)/);
    got = code ? code[1] : line.replace(/^Program log: /, '').slice(0, 90);
    if (!code && /Error processing Instruction 0/.test(String(e.message))) got = 'Ed25519Rejected';
  }
  const pass = expect === undefined || got === expect;
  if (expect !== undefined) results.push({ label, pass });
  console.log(`${pass ? '✅' : '❌'} ${label.padEnd(64)} ${got.padEnd(26)} ${cu}${pass ? '' : `  (attendu ${expect})`}`);
  return got === 'OK';
}
function check(label, ok, detail = '') {
  results.push({ label, pass: ok });
  console.log(`${ok ? '✅' : '❌'} ${label.padEnd(64)} ${detail}`);
}
const ix = (name, data, keys) => new TransactionInstruction({ programId: GUARD, data: Buffer.concat([disc(name), data]), keys });
const k = (pubkey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });

// ---- attestation v1 (contrat gelé : packages/contracts/ATTESTATION.md, 115 octets)
const GREEN = 0, AMBER = 1, RED = 2;
const reasons = [{ code: 'ORGANIC_SHARE_LOW', value: 0.0008, text: '0.08% of the volume is organic' }];
const reasonsHash = createHash('sha256').update(canonicalReasons(reasons)).digest();
const now = () => Math.floor(Date.now() / 1000);
const message = ({ cfg = config, mint, verdict, mantissa = 100, exponent = -3, expiresAt = now() + 120 }) =>
  Buffer.from(encodeAttestation({ config: base58Encode(cfg.toBytes()), mint: base58Encode(mint.toBytes()), verdict, reasonsHash, priceMantissa: mantissa, priceExponent: exponent, expiresAt }));
const attest = (signer, fields) => Ed25519Program.createInstructionWithPrivateKey({ privateKey: signer.secretKey, message: message(fields) });

const tradeKeys = (market, mint, approver) => [
  k(bot.publicKey, true), k(config, false, true), k(vault, false, true), k(market, false, true), k(mint),
  k(SYSVAR_INSTRUCTIONS_PUBKEY), k(SystemProgram.programId), k(MANIFEST),
  approver ? k(approver.publicKey, true) : k(GUARD), // compte optionnel Anchor : absent = id du programme
];
const order = (name, market, mint, baseAtoms, mantissa, approver) =>
  ix(name, Buffer.concat([u64(baseAtoms), u32(mantissa), i8(-3)]), tradeKeys(market, mint, approver));
const ownerOnly = (name, data = Buffer.alloc(0), signer = owner) => ix(name, data, [k(signer.publicKey, true), k(config, false, true)]);
const killIx = (market, seqs, signer = owner) => ix('kill', vec(seqs.map((s) => u64(s))), [
  k(signer.publicKey, true), k(config, false, true), k(vault, false, true), k(market, false, true), k(SystemProgram.programId), k(MANIFEST),
]);
let nonce = 0;
const requestPda = (mint, n) => pda([Buffer.from('req'), config.toBuffer(), mint.toBuffer(), u64(n)]);
const requestBuy = (market, mint, baseAtoms, mantissa) => {
  const request = requestPda(mint, nonce);
  return { request, ix: ix('request_buy', Buffer.concat([u64(baseAtoms), u32(mantissa), i8(-3)]), [
    k(bot.publicKey, true, true), k(config, false, true), k(request, false, true), k(market), k(mint),
    k(SYSVAR_INSTRUCTIONS_PUBKEY), k(SystemProgram.programId),
  ]) };
};
const approveBuy = (market, mint, request, signer = owner) => ix('approve_buy', Buffer.alloc(0), [
  k(signer.publicKey, true, true), k(config, false, true), k(vault, false, true), k(market, false, true), k(mint),
  k(request, false, true), k(SystemProgram.programId), k(MANIFEST),
]);
const cancelBuy = (request, signer = owner) => ix('cancel_buy', Buffer.alloc(0), [k(signer.publicKey, true, true), k(config), k(request, false, true)]);

// ---- marchés Manifest : token propre, token dont le créateur peut créer, token gelable ; même quote (USDC de test)
const quote = await createMint(conn, owner, owner.publicKey, null, 6);
async function newMarket(base) {
  const mk = Keypair.generate();
  await send(`create_market ${base.toBase58().slice(0, 6)}… (vrai Manifest)`, [
    SystemProgram.createAccount({ fromPubkey: owner.publicKey, newAccountPubkey: mk.publicKey, space: 256, lamports: await conn.getMinimumBalanceForRentExemption(256), programId: MANIFEST }),
    M.ManifestClient['createMarketIx'](owner.publicKey, base, quote, mk.publicKey),
  ], [owner, mk]);
  const data = (await conn.getAccountInfo(mk.publicKey)).data;
  check('  mint de base lu à l\'octet 16 de l\'en-tête Manifest', new PublicKey(data.subarray(16, 48)).equals(base));
  return mk.publicKey;
}
const clean = await createMint(conn, owner, owner.publicKey, null, 9);
const printable = await createMint(conn, owner, owner.publicKey, null, 9);
const freezable = await createMint(conn, owner, owner.publicKey, owner.publicKey, 9);
await setAuthority(conn, owner, freezable, owner, AuthorityType.MintTokens, null);
const mClean = await newMarket(clean), mPrint = await newMarket(printable), mFreeze = await newMarket(freezable);

// ---- coffre : bande ±5 %, 2 tokens max par ordre, budget du jour 350 USDC, référence 100e-3
const DAILY = 350e6;
await send('init (oracle, bande 5 %, max 2 tokens et 150 USDC par ordre, 350 USDC/jour)', [ix('init', Buffer.concat([
  bot.publicKey.toBuffer(), oracle.publicKey.toBuffer(), u16(500), u64(2e9), u64(DAILY), u32(100), i8(-3), u64(150e6),
]), [k(owner.publicKey, true, true), k(config, false, true), k(vault), k(SystemProgram.programId)])], [owner], 'OK');
await send('financer le coffre PDA', [SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: vault, lamports: 0.2 * LAMPORTS_PER_SOL })], [owner]);
const forward = (mIx) => ix('forward', Buffer.concat([u32(mIx.data.length), mIx.data]), [
  k(owner.publicKey, true), k(config), k(vault, false, true), ...mIx.keys.map((x) => ({ ...x, isSigner: false })), k(MANIFEST),
]);
await send('forward ClaimSeat (le coffre est le trader)', [forward(M.createClaimSeatInstruction({ payer: vault, market: mClean }))], [owner]);
const deposit = async (payer, mint, atoms, viaForward) => {
  const ata = await getOrCreateAssociatedTokenAccount(conn, owner, mint, payer, true);
  await mintTo(conn, owner, mint, ata.address, owner, atoms);
  const d = M.createDepositInstruction(
    { payer, market: mClean, traderToken: ata.address, vault: M.getVaultAddress(mClean, mint), mint },
    { params: { amountAtoms: atoms, traderIndexHint: null }, traderIndexHint: null },
  );
  d.data = d.data.subarray(0, d.data.length - 1); // octet en trop du SDK 0.2.38 (spike B)
  return viaForward ? forward(d) : d;
};
await send('forward Deposit 5 tokens de base', [await deposit(vault, clean, 5e9, true)], [owner]);
await send('forward Deposit 1000 USDC', [await deposit(vault, quote, 1000e6, true)], [owner]);
const maker = Keypair.generate();
await conn.confirmTransaction(await conn.requestAirdrop(maker.publicKey, 5 * LAMPORTS_PER_SOL));
await send('vendeur : ClaimSeat', [M.createClaimSeatInstruction({ payer: maker.publicKey, market: mClean })], [maker]);
await send('vendeur : dépôt de 3 tokens', [await deposit(maker.publicKey, clean, 3e9, false)], [maker]);

console.log('\n--- alimentation sans permission (fund) : un tiers dépose au nom du coffre');
const fundIx = (payer, mIx) => ix('fund', Buffer.concat([u32(mIx.data.length), mIx.data]), [
  k(payer.publicKey, true), k(config), k(vault, false, true), ...mIx.keys.map((x) => ({ ...x, isSigner: false })), k(MANIFEST),
]);
const stranger = Keypair.generate();
await conn.confirmTransaction(await conn.requestAirdrop(stranger.publicKey, 2 * LAMPORTS_PER_SOL));
const vaultQuoteAta = await getOrCreateAssociatedTokenAccount(conn, owner, quote, vault, true);
await mintTo(conn, owner, quote, vaultQuoteAta.address, owner, 100e6);
const fundDeposit = M.createDepositInstruction(
  { payer: vault, market: mClean, traderToken: vaultQuoteAta.address, vault: M.getVaultAddress(mClean, quote), mint: quote },
  { params: { amountAtoms: 100e6, traderIndexHint: null }, traderIndexHint: null },
);
fundDeposit.data = fundDeposit.data.subarray(0, fundDeposit.data.length - 1);
const quoteBefore = (await M.Market.loadFromAddress({ connection: conn, address: mClean })).getWithdrawableBalanceTokens(vault, false);
await send('f1. un tiers : fund Deposit de 100 USDC du coffre', [fundIx(stranger, fundDeposit)], [stranger], 'OK');
const quoteAfter = (await M.Market.loadFromAddress({ connection: conn, address: mClean })).getWithdrawableBalanceTokens(vault, false);
check('    le siège du coffre a reçu 100 USDC', Math.abs(quoteAfter - quoteBefore - 100) < 1e-6, `${quoteBefore} → ${quoteAfter}`);
await send('f2. un tiers : fund ClaimSeat sur un autre marché', [fundIx(stranger, M.createClaimSeatInstruction({ payer: vault, market: mPrint }))], [stranger], 'OK');
const sneaky = Buffer.concat([u8(6), u8(0), u32(0), u32(1), u64(1e9), u32(200), i8(-3), u8(1), u32(0), u8(0)]);
await send('f3. un tiers tente de placer un ordre via fund', [fundIx(stranger, { data: sneaky, keys: [k(vault, false, true), k(mClean, false, true), k(SystemProgram.programId)] })], [stranger], 'FundOpNotAllowed');
const withdrawData = Buffer.concat([u8(3), u64(1e6), u8(0)]);
await send('f4. un tiers tente un retrait via fund', [fundIx(stranger, { data: withdrawData, keys: [k(vault, false, true), k(mClean, false, true)] })], [stranger], 'FundOpNotAllowed');

await setAuthority(conn, owner, clean, owner, AuthorityType.MintTokens, null); // le créateur renonce

console.log('\n--- achats de l\'agent (attestation v1, 115 octets)');
await send('1. vert, token propre, prix dans la bande', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 1e9, 99)], [bot], 'OK');
await send('2. pas d\'attestation', [order('buy', mClean, clean, 1e9, 99)], [bot], 'NoAttestation');
await send('3. attestation signée par une autre clé', [attest(fakeOracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 1e9, 99)], [bot], 'WrongOracle');
await send('4. attestation d\'un autre token', [attest(oracle, { mint: printable, verdict: GREEN }), order('buy', mClean, clean, 1e9, 99)], [bot], 'AttestationMintMismatch');
await send('5. verdict rouge', [attest(oracle, { mint: clean, verdict: RED }), order('buy', mClean, clean, 1e9, 99)], [bot], 'TokenFlagged');
await send('6. attestation expirée', [attest(oracle, { mint: clean, verdict: GREEN, expiresAt: now() - 10 }), order('buy', mClean, clean, 1e9, 99)], [bot], 'AttestationExpired');
await send('7. attestation émise pour un autre coffre (rejeu)', [attest(oracle, { cfg: Keypair.generate().publicKey, mint: clean, verdict: GREEN }), order('buy', mClean, clean, 1e9, 99)], [bot], 'AttestationConfigMismatch');
await send('8. ambre sans le propriétaire', [attest(oracle, { mint: clean, verdict: AMBER }), order('buy', mClean, clean, 1e9, 99)], [bot], 'NeedsOwnerApproval');
await send('9. ambre + signature du propriétaire', [attest(oracle, { mint: clean, verdict: AMBER }), order('buy', mClean, clean, 1e9, 98, owner)], [bot, owner], 'OK');
await send('10. serveur trompé (vert) mais le créateur peut créer', [attest(oracle, { mint: printable, verdict: GREEN }), order('buy', mPrint, printable, 1e9, 99)], [bot], 'MintAuthorityActive');
await send('11. serveur trompé (vert) mais le créateur peut geler', [attest(oracle, { mint: freezable, verdict: GREEN }), order('buy', mFreeze, freezable, 1e9, 99)], [bot], 'FreezeAuthorityActive');

console.log('\n--- pièges Token-2022 : le serveur dit vert, le programme lit les extensions du mint et refuse');
async function trapMint(label, ext, extIx, { freeze = false } = {}) {
  const kp = Keypair.generate();
  const space = getMintLen([ext]);
  try {
    await sendAndConfirmTransaction(conn, new Transaction().add(
      SystemProgram.createAccount({ fromPubkey: owner.publicKey, newAccountPubkey: kp.publicKey, space, lamports: await conn.getMinimumBalanceForRentExemption(space), programId: TOKEN_2022_PROGRAM_ID }),
      extIx(kp.publicKey),
      createInitializeMint2Instruction(kp.publicKey, 6, owner.publicKey, freeze ? owner.publicKey : null, TOKEN_2022_PROGRAM_ID),
    ), [owner, kp]);
    await setAuthority(conn, owner, kp.publicKey, owner, AuthorityType.MintTokens, null, [], undefined, TOKEN_2022_PROGRAM_ID);
    if (freeze) await setAuthority(conn, owner, kp.publicKey, owner, AuthorityType.FreezeAccount, null, [], undefined, TOKEN_2022_PROGRAM_ID);
    return { mint: kp.publicKey, market: await newMarket(kp.publicKey) };
  } catch (e) {
    console.log(`   (mise en place impossible pour ${label} : ${String(e.message).slice(0, 100)})`);
    return null;
  }
}
const traps = [
  ['délégué permanent', ExtensionType.PermanentDelegate, (m) => createInitializePermanentDelegateInstruction(m, owner.publicKey, TOKEN_2022_PROGRAM_ID), 'PermanentDelegate'],
  ['transfer hook', ExtensionType.TransferHook, (m) => createInitializeTransferHookInstruction(m, owner.publicKey, GUARD, TOKEN_2022_PROGRAM_ID), 'TransferHook'],
  ['non transférable', ExtensionType.NonTransferable, (m) => createInitializeNonTransferableMintInstruction(m, TOKEN_2022_PROGRAM_ID), 'NonTransferable'],
  ['frais de transfert 10 %', ExtensionType.TransferFeeConfig, (m) => createInitializeTransferFeeConfigInstruction(m, owner.publicKey, owner.publicKey, 1000, 10n ** 12n, TOKEN_2022_PROGRAM_ID), 'HighTransferFee'],
  ['frais de transfert 1 % (accepté)', ExtensionType.TransferFeeConfig, (m) => createInitializeTransferFeeConfigInstruction(m, owner.publicKey, owner.publicKey, 100, 10n ** 12n, TOKEN_2022_PROGRAM_ID), 'NOT_TRAP'],
  ['comptes gelés par défaut', ExtensionType.DefaultAccountState, (m) => createInitializeDefaultAccountStateInstruction(m, AccountState.Frozen, TOKEN_2022_PROGRAM_ID), 'DefaultFrozen', { freeze: true }],
];
for (const [label, ext, extIx, expect, opts] of traps) {
  const t = await trapMint(label, ext, extIx, opts);
  if (!t) { check(`T. ${label} : mise en place`, false, 'non testé'); continue; }
  // Mint acceptable (frais 1 %) : le refus vient d'ailleurs (pas de siège pour l'IOC ? non : on attend seulement l'absence de refus Token-2022)
  if (expect === 'NOT_TRAP') {
    let got = 'OK';
    try { await sendAndConfirmTransaction(conn, new Transaction().add(attest(oracle, { mint: t.mint, verdict: GREEN }), order('buy', t.market, t.mint, 1e6, 99)), [bot]); }
    catch (e) { const l = (e?.transactionLogs ?? []).find((x) => x.includes('Error Code:')); got = l ? l.match(/Error Code: (\w+)/)[1] : 'OK'; }
    check(`T. ${label}`, !['PermanentDelegate', 'TransferHook', 'NonTransferable', 'DefaultFrozen', 'HighTransferFee'].includes(got), `→ ${got}`);
    continue;
  }
  await send(`T. serveur trompé (vert) mais ${label}`, [attest(oracle, { mint: t.mint, verdict: GREEN }), order('buy', t.market, t.mint, 1e6, 99)], [bot], expect);
}

await send('12. mint qui n\'est pas celui du marché', [attest(oracle, { mint: printable, verdict: GREEN }), order('buy', mClean, printable, 1e9, 99)], [bot], 'MintMarketMismatch');
await send('13. +20 % au-dessus du prix attesté', [attest(oracle, { mint: clean, verdict: GREEN, mantissa: 100 }), order('buy', mClean, clean, 1e9, 120)], [bot], 'OutsideCollar');
await send('14. au-dessus du plafond par ordre (3 tokens)', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 3e9, 99)], [bot], 'TooBig');
await send('14b. 1,6 token à 0,099 = 158 USDC > 150 USDC par ordre', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 1.6e9, 99)], [bot], 'TooBig');
const spoof = attest(oracle, { mint: clean, verdict: GREEN });
spoof.data.writeUInt16LE(0, 8); // public_key_instruction_index → autre instruction
await send('15. Ed25519 qui pointe vers une autre instruction', [spoof, order('buy', mClean, clean, 1e9, 99)], [bot], 'BadAttestation');
const forged = attest(oracle, { mint: clean, verdict: RED });
forged.data[16 + 32 + 64 + 69] = GREEN; // en-tête 16 | clé 32 | signature 64 | message : verdict à l'octet 69
await send('16. verdict rouge réécrit en vert après signature', [forged, order('buy', mClean, clean, 1e9, 99)], [bot], 'Ed25519Rejected');

console.log('\n--- exécution réelle contre un vendeur indépendant');
const askData = Buffer.concat([u8(6), u8(0), u32(0), u32(1), u64(1e9), u32(100), i8(-3), u8(0), u32(0), u8(0)]);
await send('vendeur : offre de vente 1 token à 0,100', [new TransactionInstruction({ programId: MANIFEST, data: askData, keys: [
  k(maker.publicKey, true, true), k(mClean, false, true), k(SystemProgram.programId),
] })], [maker]);
const mkt = await M.Market.loadFromAddress({ connection: conn, address: mClean });
const before = mkt.getWithdrawableBalanceTokens(vault, true);
await send('17. achat vert qui croise l\'offre', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 1e9, 101)], [bot], 'OK');
await mkt.reload(conn);
const after = mkt.getWithdrawableBalanceTokens(vault, true);
check('    le coffre a reçu 1 token (exécuté)', Math.abs(after - before - 1) < 1e-9, `${before} → ${after}`);

console.log('\n--- budget du jour (350 USDC ; dépensés : 99 + 98 + 101 = 298)');
await send('18. achat de 99 USDC de plus : dépasse le budget', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 1e9, 99)], [bot], 'DailyBudgetExceeded');
await send('19. achat de 0,3 token (29,7 USDC) : passe sous le reste du budget', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 0.3e9, 99)], [bot], 'OK');
// budget restant ensuite : 350 - 327,7 = 22,3 USDC, consommé par 27 (9,9), 37 (4,95) et 40 (4,95)

console.log('\n--- ventes : jamais bloquées par le verdict');
await send('20. vente sans attestation', [order('sell', mClean, clean, 0.5e9, 101)], [bot], 'OK');
await send('21. vente avec verdict rouge', [attest(oracle, { mint: clean, verdict: RED }), order('sell', mClean, clean, 0.5e9, 102)], [bot], 'OK');
await send('22. vente à -20 %', [order('sell', mClean, clean, 0.5e9, 80)], [bot], 'OutsideCollar');

console.log('\n--- demande ambre asynchrone (request_buy → téléphone → approve_buy / cancel_buy)');
await send('23. request_buy avec un verdict vert', [attest(oracle, { mint: clean, verdict: GREEN }), requestBuy(mClean, clean, 0.1e9, 99).ix], [bot], 'NotAmberVerdict');
let r = requestBuy(mClean, clean, 0.1e9, 99);
await send('24. request_buy ambre (agent)', [attest(oracle, { mint: clean, verdict: AMBER }), r.ix], [bot], 'OK');
nonce++;
const req1 = r.request;
check('    la demande existe sur la chaîne', (await conn.getAccountInfo(req1)) !== null);
await send('25. l\'agent tente d\'approuver lui-même', [approveBuy(mClean, clean, req1, bot)], [bot], 'ConstraintHasOne');
await send('26. approuvée avec un autre mint passé en compte', [approveBuy(mClean, printable, req1)], [owner], 'AttestationMintMismatch');
await send('27. le propriétaire approuve (pouce)', [approveBuy(mClean, clean, req1)], [owner], 'OK');
check('    la demande est fermée (loyer rendu)', (await conn.getAccountInfo(req1)) === null);
r = requestBuy(mClean, clean, 0.1e9, 99);
await send('28. nouvelle demande ambre', [attest(oracle, { mint: clean, verdict: AMBER }), r.ix], [bot], 'OK');
nonce++;
await send('29. l\'agent tente d\'annuler', [cancelBuy(r.request, bot)], [bot], 'ConstraintHasOne');
await send('30. le propriétaire refuse (cancel_buy)', [cancelBuy(r.request)], [owner], 'OK');
check('    la demande refusée est fermée', (await conn.getAccountInfo(r.request)) === null);

console.log('\n--- kill, levée du kill, changement d\'oracle');
await mkt.reload(conn);
const mine = mkt.openOrders().filter((o) => o.trader.equals(vault)).map((o) => o.sequenceNumber.toString());
await send('31. l\'agent tente le kill', [killIx(mClean, [], bot)], [bot], 'ConstraintHasOne');
await send(`32. KILL par le propriétaire (${mine.length} ordres)`, [killIx(mClean, mine)], [owner], 'OK');
await mkt.reload(conn);
check('    plus aucun ordre du coffre', mkt.openOrders().filter((o) => o.trader.equals(vault)).length === 0);
await send('33. achat vert après le kill', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 0.1e9, 99)], [bot], 'Killed');
await send('34. vente après le kill (l\'agent est arrêté)', [order('sell', mClean, clean, 0.1e9, 100)], [bot], 'Killed');
await send('34b. lever puis KILL sans marché ni ordre (téléphone qui ne connaît aucun marché)', [ownerOnly('unkill'), ix('kill', vec([]), [
  k(owner.publicKey, true), k(config, false, true), k(vault, false, true), k(config, false, true), k(SystemProgram.programId), k(MANIFEST),
])], [owner], 'OK');
await send('34c. achat vert après ce kill', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 0.05e9, 99)], [bot], 'Killed');
await send('35. l\'agent tente de lever le kill', [ownerOnly('unkill', Buffer.alloc(0), bot)], [bot], 'ConstraintHasOne');
await send('36. le propriétaire lève le kill', [ownerOnly('unkill')], [owner], 'OK');
await send('37. achat vert après la levée', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 0.05e9, 99)], [bot], 'OK');
const newOracle = Keypair.generate();
await send('38. le propriétaire change la clé de l\'oracle', [ownerOnly('set_oracle', newOracle.publicKey.toBuffer())], [owner], 'OK');
await send('39. attestation de l\'ancienne clé', [attest(oracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 0.1e9, 99)], [bot], 'WrongOracle');
await send('40. attestation de la nouvelle clé', [attest(newOracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 0.05e9, 99)], [bot], 'OK');
await send('40b. budget du jour épuisé, même pour la nouvelle clé', [attest(newOracle, { mint: clean, verdict: GREEN }), order('buy', mClean, clean, 0.1e9, 99)], [bot], 'DailyBudgetExceeded');
await send('41. l\'agent tente de changer l\'oracle', [ownerOnly('set_oracle', bot.publicKey.toBuffer(), bot)], [bot], 'ConstraintHasOne');

const ok = results.filter((x) => x.pass).length;
console.log(`\n${ok}/${results.length} vérifications conformes`);
process.exit(ok === results.length ? 0 : 1);
