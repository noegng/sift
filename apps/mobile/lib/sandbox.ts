// Transactions signées par la clé de bac à sable (devnet uniquement), sans passer par un wallet.
// Le même chemin que le wallet MWA : simulation, signature locale, envoi avec les essais réseau existants.
import type { Connection, Keypair, TransactionInstruction } from '@solana/web3.js'
import { initIx } from '@sift/guard-client'
import { sendWithWallet, withNetworkRetry } from '@/lib/guard'

const USDC = 1_000_000

export async function signAndSendWithKeypair(
  connection: Connection,
  keypair: Keypair,
  ixs: TransactionInstruction[],
): Promise<string> {
  return sendWithWallet(connection, keypair.publicKey, ixs, async (tx) => {
    tx.sign([keypair])
    return withNetworkRetry(() => connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 }))
  })
}

/** Crée le coffre du bac à sable avec les limites de la démo (25 USDC par ordre, 100 USDC par jour, ±5 %). */
export async function createSandboxVault({
  connection,
  keypair,
  bot,
  oracle,
  collarBps = 500,
  perTradeUsd = 25,
  dailyUsd = 100,
}: {
  connection: Connection
  keypair: Keypair
  bot: string
  oracle: string
  collarBps?: number
  perTradeUsd?: number
  dailyUsd?: number
}): Promise<string> {
  const U64_MAX = BigInt('18446744073709551615')
  return signAndSendWithKeypair(connection, keypair, [
    initIx({
      owner: keypair.publicKey,
      bot,
      oracle,
      collarBps,
      maxBaseAtoms: U64_MAX,
      maxQuotePerTrade: BigInt(perTradeUsd) * BigInt(USDC),
      dailyBudget: BigInt(dailyUsd) * BigInt(USDC),
      refMantissa: 1,
      refExponent: 0,
    }),
  ])
}
