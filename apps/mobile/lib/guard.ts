// Lecture du programme guard sur devnet + envoi des transactions signées au téléphone (MWA).
// Les instructions viennent TOUTES du client partagé @sift/guard-client (packages/guard-client).
import {
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import {
  GUARD_PROGRAM_ID,
  MANIFEST_PROGRAM_ID,
  configPda,
  decodeConfig,
  parseGuardError,
  type GuardConfig,
} from '@sift/guard-client'

export { configPda, vaultPda } from '@sift/guard-client'
export type { GuardConfig } from '@sift/guard-client'

/** Coffre lu sur devnet ; null = pas encore créé pour ce propriétaire. */
export async function fetchVault(connection: Connection, owner: PublicKey): Promise<GuardConfig | null> {
  const info = await connection.getAccountInfo(configPda(owner), 'confirmed')
  if (!info) return null
  if (!info.owner.equals(GUARD_PROGRAM_ID)) throw new Error('Config account is not owned by the Sift guard program')
  return decodeConfig(new Uint8Array(info.data))
}

// ---- demandes d'achat ambre (compte BuyRequest, ordre des champs de lib.rs)
// 8 (discriminant) + config 32 + mint 32 + base_atoms 8 + price_mantissa 4 + price_exponent 1 + verdict 1
// + reasons_hash 32 + expires_at 8 + created_at 8 + nonce 8 + bump 1 = 143 octets.
const BUY_REQUEST_SIZE = 143
/** sha256("account:BuyRequest")[0..8], précalculé. */
const BUY_REQUEST_DISC = [175, 29, 113, 183, 180, 108, 205, 201]

export interface BuyRequest {
  address: PublicKey
  config: PublicKey
  mint: PublicKey
  baseAtoms: bigint
  priceMantissa: number
  priceExponent: number
  verdict: number
  expiresAt: number
  createdAt: number
  nonce: number
}

export function decodeBuyRequest(address: PublicKey, d: Uint8Array): BuyRequest | null {
  if (d.length < BUY_REQUEST_SIZE || BUY_REQUEST_DISC.some((b, i) => d[i] !== b)) return null
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  return {
    address,
    config: new PublicKey(d.subarray(8, 40)),
    mint: new PublicKey(d.subarray(40, 72)),
    baseAtoms: dv.getBigUint64(72, true),
    priceMantissa: dv.getUint32(80, true),
    priceExponent: dv.getInt8(84),
    verdict: d[85],
    expiresAt: Number(dv.getBigInt64(118, true)),
    createdAt: Number(dv.getBigInt64(126, true)),
    nonce: Number(dv.getBigUint64(134, true)),
  }
}

/** Demandes en attente pour ce coffre : getProgramAccounts filtré sur la taille et sur `config`. */
export async function fetchBuyRequests(connection: Connection, owner: PublicKey): Promise<BuyRequest[]> {
  const config = configPda(owner)
  const accounts = await connection.getProgramAccounts(GUARD_PROGRAM_ID, {
    commitment: 'confirmed',
    filters: [{ dataSize: BUY_REQUEST_SIZE }, { memcmp: { offset: 8, bytes: config.toBase58() } }],
  })
  return accounts
    .map((a) => decodeBuyRequest(a.pubkey, new Uint8Array(a.account.data)))
    .filter((r): r is BuyRequest => r !== null)
    .sort((a, b) => b.createdAt - a.createdAt)
}

// ---- marchés Manifest : le mint de base est à l'octet 16 du compte de marché (MARKET_BASE_MINT_OFFSET).
const MARKET_BASE_MINT_OFFSET = 16

export async function findMarketsForMint(connection: Connection, mint: PublicKey): Promise<PublicKey[]> {
  const accounts = await connection.getProgramAccounts(MANIFEST_PROGRAM_ID, {
    commitment: 'confirmed',
    dataSlice: { offset: 0, length: 0 },
    filters: [{ memcmp: { offset: MARKET_BASE_MINT_OFFSET, bytes: mint.toBase58() } }],
  })
  return accounts.map((a) => a.pubkey)
}

// ---- envoi via Mobile Wallet Adapter

export type SignAndSend = (tx: VersionedTransaction, minContextSlot: number) => Promise<string>

export class GuardTxError extends Error {
  logs: string[]
  signature: string | null
  constructor(message: string, logs: string[] = [], signature: string | null = null) {
    super(message)
    this.logs = logs
    this.signature = signature
  }
}

function readable(errOrLogs: unknown, fallback: string) {
  const g = parseGuardError(errOrLogs)
  return g ? `${g.name}: ${g.message}` : fallback
}

/**
 * Construit la transaction, la simule (erreur lisible AVANT d'ouvrir le wallet),
 * la fait signer et envoyer par le wallet (MWA), puis attend la confirmation.
 */
/** Réessaie une opération réseau : au retour du wallet (MWA), Android peut couper le réseau de l'app un court instant
 *  (vu en test : UnknownHostException juste après la signature). Une transaction signée reste valide jusqu'à
 *  l'expiration de son blockhash : la renvoyer est sans risque (même signature). */
export async function withNetworkRetry<T>(fn: () => Promise<T>, tries = 6, delayMs = 1500): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      const msg = e instanceof Error ? e.message : String(e)
      if (!/UnknownHost|Network request failed|fetch failed|timed? ?out|ECONN|429/i.test(msg)) throw e
      await new Promise((r) => setTimeout(r, delayMs))
    }
  }
  throw last
}

export async function sendWithWallet(
  connection: Connection,
  payer: PublicKey,
  instructions: TransactionInstruction[],
  signAndSend: SignAndSend,
): Promise<string> {
  const {
    context: { slot: minContextSlot },
    value: latest,
  } = await connection.getLatestBlockhashAndContext('confirmed')
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: latest.blockhash,
    instructions,
  }).compileToLegacyMessage()
  const tx = new VersionedTransaction(message)

  const sim = await connection.simulateTransaction(tx, { sigVerify: false, commitment: 'confirmed' })
  if (sim.value.err) {
    const logs = sim.value.logs ?? []
    throw new GuardTxError(
      readable(logs.length ? logs : sim.value.err, `Simulation failed: ${JSON.stringify(sim.value.err)}`),
      logs,
    )
  }

  let signature: string
  try {
    signature = await signAndSend(tx, minContextSlot)
  } catch (e) {
    throw new GuardTxError(readable(e, e instanceof Error ? e.message : String(e)))
  }
  // Confirmation par interrogation (pas de websocket : le RPC public du devnet les limite aussi).
  for (;;) {
    const st = (await withNetworkRetry(() => connection.getSignatureStatuses([signature]))).value[0]
    if (st?.err) {
      throw new GuardTxError(readable(st.err, `Transaction failed: ${JSON.stringify(st.err)}`), [], signature)
    }
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return signature
    if ((await withNetworkRetry(() => connection.getBlockHeight('confirmed'))) > latest.lastValidBlockHeight) {
      throw new GuardTxError('The transaction expired before confirmation. Try again.', [], signature)
    }
    await new Promise((r) => setTimeout(r, 1500))
  }
}

export function isPubkey(s: string): boolean {
  try {
    new PublicKey(s.trim())
    return s.trim().length >= 32
  } catch {
    return false
  }
}
