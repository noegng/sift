import { clusterApiUrl } from '@solana/web3.js'
import { SolanaCluster } from '@wallet-ui/react-native-web3js'
import { Platform } from 'react-native'

// Valeurs lues à la compilation (variables EXPO_PUBLIC_*, intégrées au bundle JS).
// Sur le web (même origine /mobile) → window.location.origin ; sur Android natif → le serveur public Railway par défaut
// (modifiable dans Vault > Settings pour pointer vers un serveur local 10.0.2.2:8797 ou 192.168.x.x:8797).
const DEFAULT_API =
  Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'https://sift-production-c7cc33c9.up.railway.app'

export class AppConfig {
  static name = 'Sift'
  /** URI d'identité MWA (template). */
  static uri = process.env.EXPO_PUBLIC_SIFT_URI || 'https://example.com'
  static tagline = "Your trading agent can't buy a rug."
  /** Propriétaire du coffre de démo devnet déployé (utilisé pour l'inspection 1-tap sans wallet MWA). */
  static defaultDemoOwner = process.env.EXPO_PUBLIC_SIFT_DEMO_OWNER || 'AVxQDDLQP4mgMW2Y5NCBRei7VEGSm5ZAErdmGou8A1F9'
  /** URL du serveur de risque (modifiable dans l'app, onglet Vault > Settings). */
  static defaultApiUrl = (process.env.EXPO_PUBLIC_SIFT_API || DEFAULT_API).replace(/\/+$/, '')
  /** Marché Manifest où le coffre a son siège : nécessaire au KILL (annulation des ordres). */
  static defaultMarket = process.env.EXPO_PUBLIC_SIFT_MARKET || ''
  /** Clés publiques proposées par défaut à la création du coffre (sinon lues sur /health). */
  static defaultBot = process.env.EXPO_PUBLIC_SIFT_BOT || ''
  static defaultOracle = process.env.EXPO_PUBLIC_SIFT_ORACLE || ''
  /** Intervalle de sondage du journal (pas de push). */
  static journalPollMs = 4000
  static approvalsPollMs = 5000
  static networks: SolanaCluster[] = [
    {
      id: 'solana:devnet',
      label: 'Devnet',
      url: process.env.EXPO_PUBLIC_SIFT_RPC || clusterApiUrl('devnet'),
    },
  ]
}

export function explorerTx(signature: string) {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`
}

export function explorerAddress(address: string) {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`
}
