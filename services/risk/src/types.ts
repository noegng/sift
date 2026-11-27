// Types partagés du serveur de risque.
// Les noms de champs suivent le contrat gelé : packages/contracts/ATTESTATION.md.

/** 0 = vert, 1 = ambre, 2 = rouge (même numérotation que l'attestation). */
export type VerdictLevel = 0 | 1 | 2;

export const GREEN: VerdictLevel = 0;
export const AMBER: VerdictLevel = 1;
export const RED: VerdictLevel = 2;

/** Une raison est hachée dans l'attestation : value = nombre ou booléen, jamais une chaîne. */
export interface Reason {
  code: string;
  value: number | boolean;
  text: string;
}

export interface VerdictNumbers {
  /** Volume échangé sur 1 h, en dollars (achats + ventes). */
  volume1h: number;
  /** Part organique du volume 1 h, entre 0 et 1. */
  organicShare1h: number;
  /** Part des 10 plus gros wallets, en pourcentage (0-100), -1 si inconnue. */
  top10Pct: number;
  holders: number;
  /** true = le droit de création est RÉVOQUÉ (champ Jupiter `audit.mintAuthorityDisabled`). */
  mintAuthority: boolean;
  /** true = le droit de gel est RÉVOQUÉ (champ Jupiter `audit.freezeAuthorityDisabled`). */
  freezeAuthority: boolean;
  /** Nombre de signaux « le créateur a déjà rug » renvoyés par RugCheck (0 ou 1). */
  creatorRugs: number;
  /** Âge du premier pool en minutes, -1 si inconnu. */
  ageMin: number;
}

export type SourceState = 'ok' | 'error' | 'offline' | 'skipped';

export interface Verdict {
  mint: string;
  replicaOf: string | null;
  verdict: VerdictLevel;
  reasons: Reason[];
  numbers: VerdictNumbers;
  sources: {
    jupiter: SourceState;
    rugcheck: SourceState;
    rpc: SourceState;
  };
  /** Unix secondes. */
  computedAt: number;
}

export interface Ed25519Ix {
  programId: string;
  /** Instruction précompilée complète, base64. */
  data: string;
  /** Les 115 octets signés, base64 (pour relire/vérifier côté client). */
  message: string;
}

export interface AttestationResponse extends Verdict {
  /** Unix secondes, au plus 120 s après l'émission. */
  expiresAt: number;
  ed25519Ix: Ed25519Ix;
}

/** Métadonnées d'affichage ajoutées aux réponses /feed et /token (hors schéma du verdict). */
export interface TokenMeta {
  symbol: string;
  name: string;
  icon: string | null;
  isVerified: boolean;
  usdPrice: number;
  liquidity: number;
}

export type FeedItem = Verdict & TokenMeta;

export type JournalKind = 'buy' | 'sell' | 'refused' | 'approval' | 'kill';

/** Événement du journal (ATTESTATION.md § « Événements du journal »). */
export interface JournalEvent {
  t: number;
  kind: JournalKind;
  mint: string;
  size: number;
  price: number | null;
  verdict: VerdictLevel | null;
  reasons: string[];
  signature: string | null;
  message: string;
}

export interface Replica {
  /** Mint du marché réplique, sur devnet : c'est lui qui est tradé et attesté. */
  devnetMint: string;
  /** Mint réel sur mainnet : c'est lui qui porte les données de risque. */
  realMint: string;
  createdAt: number;
}
