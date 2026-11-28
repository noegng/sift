// Simule un juré : crée un wallet de test (devnet), lui envoie un peu de SOL, crée son coffre avec la clé de
// l'agent et de l'oracle de démo (lues sur /health), comme le fait l'app. Usage : node scripts/judge-vault.mjs <url du service>
import { Keypair, LAMPORTS_PER_SOL, SystemProgram } from '@solana/web3.js';
import { initIx } from '../packages/guard-client/src/index.js';
import { conn, loadKey, send } from '../services/agent/src/chain.mjs';

const base = process.argv[2] ?? 'http://127.0.0.1:8797';
const h = await (await fetch(`${base}/health`)).json();
const payer = loadKey('payer', { create: false });
const judge = Keypair.generate();
let r = await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: judge.publicKey, lamports: 0.02 * LAMPORTS_PER_SOL })], [payer]);
console.log('SOL au juré', r.ok);
r = await send([initIx({ owner: judge.publicKey, bot: h.bot, oracle: h.oracle, collarBps: 500, maxBaseAtoms: 18446744073709551615n, dailyBudget: 100e6, refMantissa: 1, refExponent: 0, maxQuotePerTrade: 25e6 })], [judge]);
console.log('coffre du juré', r.ok, r.signature ?? r.error);
console.log(judge.publicKey.toBase58());
