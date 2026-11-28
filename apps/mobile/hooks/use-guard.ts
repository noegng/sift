// Hooks du coffre : lecture (devnet) et actions du propriétaire signées au téléphone via MWA.
// Le téléphone ne signe que : init (création du coffre), approve/cancel (ambre), kill/unkill.
import { PublicKey, TransactionInstruction } from '@solana/web3.js'
import { approveBuyIx, cancelBuyIx, initIx, killIx, unkillIx } from '@sift/guard-client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useCallback } from 'react'
import { AppConfig } from '@/constants/app-config'
import { api } from '@/lib/api'
import {
  BuyRequest,
  GuardTxError,
  fetchBuyRequests,
  fetchVault,
  findMarketsForMint,
  isPubkey,
  sendWithWallet,
  withNetworkRetry,
} from '@/lib/guard'
import { useJournal } from '@/providers/journal-provider'
import { accountKey } from '@/lib/account-key'
import { useSettings } from '@/providers/settings-provider'
import { useSandbox } from '@/providers/sandbox-provider'
import { OwnerKind, canSignWith } from '@/lib/signer'

export function useOwnerKind(): OwnerKind {
  const { account } = useMobileWallet()
  const { keypair } = useSandbox()
  const { demoOwner } = useSettings()
  if (accountKey(account)) return 'mwa'
  if (keypair) return 'sandbox'
  if (demoOwner && isPubkey(demoOwner)) return 'readonly'
  return 'readonly'
}

export function useOwner(): PublicKey | null {
  const { account } = useMobileWallet()
  const { keypair } = useSandbox()
  const { demoOwner } = useSettings()
  const walletKey = accountKey(account)
  if (walletKey) return walletKey
  if (keypair) return keypair.publicKey
  if (demoOwner && isPubkey(demoOwner)) return new PublicKey(demoOwner.trim())
  return null
}

/** Vrai quand l'utilisateur inspecte le coffre de démo sans pouvoir signer (ni MWA ni bac à sable). */
export function useIsDemoOwner(): boolean {
  const owner = useOwner()
  const kind = useOwnerKind()
  return kind === 'readonly' && !!owner
}

/** Le propriétaire peut-il signer (wallet MWA ou clé de bac à sable) ? */
export function useCanSign(): boolean {
  return canSignWith(useOwnerKind())
}

export function useVault() {
  const { connection } = useMobileWallet()
  const owner = useOwner()
  return useQuery({
    queryKey: ['vault', owner?.toBase58() ?? null],
    queryFn: () => (owner ? fetchVault(connection, owner) : Promise.resolve(null)),
    enabled: !!owner,
    refetchInterval: 5000,
  })
}

export function useBuyRequests() {
  const { connection } = useMobileWallet()
  const owner = useOwner()
  return useQuery({
    queryKey: ['requests', owner?.toBase58() ?? null],
    queryFn: () => (owner ? fetchBuyRequests(connection, owner) : Promise.resolve([] as BuyRequest[])),
    enabled: !!owner,
    refetchInterval: AppConfig.approvalsPollMs,
  })
}

export function useHealth() {
  const { apiUrl } = useSettings()
  return useQuery({
    queryKey: ['health', apiUrl],
    queryFn: () => api.health(apiUrl),
    retry: false,
    staleTime: 30_000,
  })
}

export interface InitParams {
  bot: string
  oracle: string
  collarBps: number
  maxBaseAtoms: bigint
  maxQuotePerTrade: bigint
  dailyBudget: bigint
  refMantissa: number
  refExponent: number
}

export function useGuardActions() {
  const { connection, signTransaction } = useMobileWallet()
  const owner = useOwner()
  const kind = useOwnerKind()
  const isDemo = useIsDemoOwner()
  const { keypair } = useSandbox()
  const qc = useQueryClient()
  const { market: marketSetting, apiUrl } = useSettings()
  const { events } = useJournal()

  const send = useCallback(
    async (ixs: TransactionInstruction[]) => {
      if (!owner) throw new Error('Connect a wallet first')
      if (isDemo) {
        throw new Error(
          'This vault is read-only for owner signatures: start your own sandbox vault (1 min) to sign KILL / Approve.',
        )
      }
      // Le wallet signe seulement ; l'app envoie elle-même (plusieurs essais) : plus fiable que la soumission par le
      // wallet sur le RPC public du devnet, qui limite le débit (vu en test : -4 « transactions not submitted »).
      const sig = await sendWithWallet(connection, owner, ixs, async (tx) => {
        if (kind === 'sandbox' && keypair) {
          tx.sign([keypair])
          const raw = tx.serialize()
          return withNetworkRetry(() => connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 5 }))
        }
        const signed = await signTransaction(tx)
        const raw = signed.serialize()
        return withNetworkRetry(() => connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 5 }))
      })
      await qc.invalidateQueries({ queryKey: ['vault'] })
      await qc.invalidateQueries({ queryKey: ['requests'] })
      return sig
    },
    [connection, isDemo, keypair, kind, owner, qc, signTransaction],
  )

  /** Marchés candidats pour le KILL : réglage, /health, puis marchés des derniers mints du journal. */
  const killMarketCandidates = useCallback(async (): Promise<PublicKey[]> => {
    const out: string[] = []
    if (marketSetting && isPubkey(marketSetting)) out.push(marketSetting.trim())
    try {
      const h = await api.health(apiUrl)
      for (const m of [h.market, ...(h.markets ?? [])]) if (m && isPubkey(m)) out.push(m)
    } catch {
      // serveur absent : on continue avec le journal
    }
    if (out.length === 0) {
      const mints = [...new Set(events.filter((e) => e.kind === 'buy' || e.kind === 'sell').map((e) => e.mint))].slice(
        0,
        3,
      )
      for (const mint of mints) {
        try {
          for (const m of await findMarketsForMint(connection, new PublicKey(mint))) out.push(m.toBase58())
        } catch {
          // mint illisible : on l'ignore
        }
      }
    }
    return [...new Set(out)].map((s) => new PublicKey(s))
  }, [apiUrl, connection, events, marketSetting])

  const kill = useCallback(async () => {
    if (!owner) throw new Error('Connect a wallet first')
    const markets = await killMarketCandidates()
    if (markets.length === 0) {
      throw new Error(
        'No Manifest market known for this vault. Set it in Settings (market where the vault has a seat).',
      )
    }
    // Premier marché dont la simulation passe (le coffre doit y avoir un siège).
    let last: unknown = null
    for (const market of markets) {
      try {
        return await send([killIx({ owner, market, orderSeqNumbers: [] })])
      } catch (e) {
        last = e
        // Refus par le wallet ou échec après envoi : on ne retente pas sur un autre marché.
        if (!(e instanceof GuardTxError) || e.logs.length === 0) throw e
      }
    }
    throw last
  }, [killMarketCandidates, owner, send])

  const unkill = useCallback(async () => {
    if (!owner) throw new Error('Connect a wallet first')
    return send([unkillIx({ owner })])
  }, [owner, send])

  const createVault = useCallback(
    async (p: InitParams) => {
      if (!owner) throw new Error('Connect a wallet first')
      if (!isPubkey(p.bot)) throw new Error('Agent (bot) key is not a valid address')
      if (!isPubkey(p.oracle)) throw new Error('Oracle key is not a valid address')
      return send([
        initIx({
          owner,
          bot: p.bot.trim(),
          oracle: p.oracle.trim(),
          collarBps: p.collarBps,
          maxBaseAtoms: p.maxBaseAtoms,
          dailyBudget: p.dailyBudget,
          maxQuotePerTrade: p.maxQuotePerTrade,
          refMantissa: p.refMantissa,
          refExponent: p.refExponent,
        }),
      ])
    },
    [owner, send],
  )

  const approve = useCallback(
    async (r: BuyRequest) => {
      if (!owner) throw new Error('Connect a wallet first')
      const markets = await findMarketsForMint(connection, r.mint)
      if (markets.length === 0) throw new Error(`No Manifest market found for ${r.mint.toBase58()} on devnet`)
      return send([approveBuyIx({ owner, market: markets[0], mint: r.mint, request: r.address })])
    },
    [connection, owner, send],
  )

  const reject = useCallback(
    async (r: BuyRequest) => {
      if (!owner) throw new Error('Connect a wallet first')
      return send([cancelBuyIx({ owner, request: r.address })])
    },
    [owner, send],
  )

  return { kill, unkill, createVault, approve, reject }
}
