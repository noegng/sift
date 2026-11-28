// Qui signe les transactions du propriétaire : le wallet MWA (Android/Seeker), la clé de bac à sable générée
// dans l'appareil, ou personne (coffre de démo inspecté en lecture seule).
import type { PublicKey, VersionedTransaction } from '@solana/web3.js'

export type OwnerKind = 'mwa' | 'sandbox' | 'readonly'

export interface OwnerSigner {
  kind: OwnerKind
  publicKey: PublicKey
  sign?: (tx: VersionedTransaction) => Promise<VersionedTransaction>
}

export const canSignWith = (kind: OwnerKind | null | undefined): boolean => kind === 'mwa' || kind === 'sandbox'
