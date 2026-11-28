// Les six stations du programme Sift, dans l'ordre réel de `buy` (programs/guard/src/lib.rs) :
// agent → mint lu on-chain → attestation signée → verdict → limites du propriétaire → ordre Manifest.
// Table `STOP_AT` copiée de apps/web/app.js : le refus on-chain s'arrête à la même station sur le web et sur mobile.

export type StationOutcome = 'pass' | 'stop' | 'wait' | 'skip'

export interface Station {
  /** Identifiant court, stable (utilisé pour les tests et les libellés compacts). */
  key: string
  /** Titre long, comme sur la page publique. */
  label: string
  /** Une phrase qui explique ce que la station vérifie. */
  description: string
  /** Libellé compact affiché sous la pastille (rangée de 6 sur un écran de téléphone). */
  short: string
  /** Qui agit à cette station. */
  who: 'agent' | 'program' | 'Manifest'
}

export const STATIONS: Station[] = [
  {
    key: 'agent',
    label: 'Agent signs',
    description: 'The agent key can only ask the program to buy or sell. A killed vault stops here.',
    short: 'agent',
    who: 'agent',
  },
  {
    key: 'mint',
    label: 'Mint read on-chain',
    description: 'No mint or freeze authority, no Token-2022 trap. The server cannot fake this.',
    short: 'mint',
    who: 'program',
  },
  {
    key: 'attestation',
    label: 'Signed attestation',
    description: 'Ed25519 signature from the risk oracle, for this vault and this coin, under two minutes old.',
    short: 'attest',
    who: 'program',
  },
  {
    key: 'verdict',
    label: 'Verdict',
    description: 'Green goes on. Amber waits for the owner. Red stops here.',
    short: 'verdict',
    who: 'program',
  },
  {
    key: 'limits',
    label: "Owner's limits",
    description: 'Price collar, per-trade cap, daily budget.',
    short: 'limits',
    who: 'program',
  },
  {
    key: 'manifest',
    label: 'Order on Manifest',
    description: 'Filled now or cancelled, never left on the book.',
    short: 'order',
    who: 'Manifest',
  },
]

/** Code d'erreur du programme → index de la station où le refus a eu lieu (copie de apps/web/app.js). */
export const STOP_AT: Record<string, number> = {
  Killed: 0,
  MintAuthorityActive: 1,
  FreezeAuthorityActive: 1,
  NotATokenMint: 1,
  MintMarketMismatch: 1,
  NotAManifestMarket: 1,
  PermanentDelegate: 1,
  TransferHook: 1,
  NonTransferable: 1,
  DefaultFrozen: 1,
  HighTransferFee: 1,
  NoAttestation: 2,
  BadAttestation: 2,
  WrongOracle: 2,
  AttestationMintMismatch: 2,
  AttestationExpired: 2,
  AttestationConfigMismatch: 2,
  TokenFlagged: 3,
  NeedsOwnerApproval: 3,
  NotAmberVerdict: 3,
  OutsideCollar: 4,
  TooBig: 4,
  DailyBudgetExceeded: 4,
  BadExponent: 4,
  PriceOverflow: 4,
  BudgetOverflow: 4,
}

/**
 * Station d'arrêt d'un refus, d'après le code d'erreur remonté par le programme.
 * `null` = code inconnu (l'appelant choisit alors sa propre station par défaut).
 */
export function stationForError(code: string | null | undefined): number | null {
  if (!code) return null
  const station = STOP_AT[code]
  return typeof station === 'number' ? station : null
}

/** États des 6 stations pour une décision donnée (même logique que `drawDecision` sur le web). */
export function stationStates(kind: 'buy' | 'sell' | 'approval' | 'refused', stopAt = 0): StationOutcome[] {
  if (kind === 'buy') return STATIONS.map(() => 'pass')
  if (kind === 'sell') return ['pass', 'pass', 'skip', 'skip', 'pass', 'pass']
  if (kind === 'approval') return ['pass', 'pass', 'pass', 'wait', 'skip', 'skip']
  return STATIONS.map((_, i) => (i < stopAt ? 'pass' : i === stopAt ? 'stop' : 'skip'))
}
