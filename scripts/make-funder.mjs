// Crée la clé « funder » du service public (keys/funder.json, hors dépôt) : 0,5 SOL de devnet et l'autorité du
// « USDC » de test, pour que le serveur n'ait jamais la clé qui a l'autorité de mise à jour du programme.
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram } from '@solana/web3.js';
import { AuthorityType, createSetAuthorityInstruction } from '@solana/spl-token';
import { loadKey, readJson, send } from '../services/agent/src/chain.mjs';

const world = readJson('world.json');
const deployer = loadKey('payer', { create: false });
const funder = loadKey('funder');
const quote = new PublicKey(world.quote);
const r = await send([
  SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: funder.publicKey, lamports: 0.5 * LAMPORTS_PER_SOL }),
  createSetAuthorityInstruction(quote, deployer.publicKey, AuthorityType.MintTokens, funder.publicKey),
], [deployer]);
console.log(r.ok ? `funder ${funder.publicKey.toBase58()} : 0,5 SOL + autorité du USDC de test ${quote.toBase58()}` : `échec : ${r.error?.message}`);
