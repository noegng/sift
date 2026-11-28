// Types du client guard (packages/guard-client/src/index.js, JavaScript sans types).
// Seules les fonctions utilisées par l'app sont décrites ; les signatures suivent le fichier source.
declare module '@sift/guard-client' {
  import type { PublicKey, TransactionInstruction } from '@solana/web3.js'

  type Key = PublicKey | string

  export const GUARD_PROGRAM_ID: PublicKey
  export const MANIFEST_PROGRAM_ID: PublicKey
  export const ED25519_PROGRAM_ID: PublicKey

  export interface GuardError {
    code: number | null
    name: string
    message: string
  }
  export const GUARD_ERRORS: GuardError[]

  export function configPda(owner: Key): PublicKey
  export function vaultPda(owner: Key): PublicKey
  export function requestPda(config: Key, mint: Key, nonce: number | bigint): PublicKey

  export function initIx(p: {
    owner: Key
    bot: Key
    oracle: Key
    collarBps: number
    maxBaseAtoms: number | bigint
    dailyBudget: number | bigint
    refMantissa: number
    refExponent: number
    /** Plafond par ordre en atomes de quote ; défaut = dailyBudget. */
    maxQuotePerTrade?: number | bigint
  }): TransactionInstruction
  export function approveBuyIx(p: { owner: Key; market: Key; mint: Key; request: Key }): TransactionInstruction
  export function cancelBuyIx(p: { owner: Key; request: Key }): TransactionInstruction
  export function killIx(p: { owner: Key; market: Key; orderSeqNumbers?: (number | bigint)[] }): TransactionInstruction
  export function unkillIx(p: { owner: Key }): TransactionInstruction
  export function setOracleIx(p: { owner: Key; oracle: Key }): TransactionInstruction

  export interface GuardConfig {
    owner: PublicKey
    bot: PublicKey
    oracle: PublicKey
    collarBps: number
    maxBaseAtoms: bigint
    dailyBudget: bigint
    spentToday: bigint
    dayStartTs: number
    refMantissa: number
    refExponent: number
    killed: boolean
    vaultBump: number
    requestNonce: number
    /** null sur un ancien compte de 153 octets. */
    maxQuotePerTrade: bigint | null
  }
  export function decodeConfig(data: Uint8Array): GuardConfig

  export function parseGuardError(errOrLogs: unknown): GuardError | null
}
