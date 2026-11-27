// Lecture de l'environnement. Aucune valeur secrète n'est journalisée : seulement le chemin du fichier de clé.
import { loadOracleKeypair, MAX_TTL_S, type Oracle } from './attest.ts';
import { createJournal, DEFAULT_ACTIVITY_FILE } from './journal.ts';
import { createReplicaRegistry, DEFAULT_REPLICAS_FILE } from './replicas.ts';
import { createRiskService, type RiskService } from './service.ts';
import { DEVNET_RPC, MAINNET_RPC } from './sources/rpc.ts';
import type { Journal } from './journal.ts';

export interface Env {
  [k: string]: string | undefined;
}

const int = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export function fromEnv(env: Env = process.env): { risk: RiskService; journal: Journal; port: number; oracle: Oracle | null; activityToken: string | null } {
  const oracle = env.ORACLE_KEYPAIR ? loadOracleKeypair(env.ORACLE_KEYPAIR) : null;
  const ttl = Math.min(Math.max(int(env.CACHE_TTL_S, 45), 30), 60) * 1000;
  const risk = createRiskService({
    oracle,
    cacheTtlMs: ttl,
    timeoutMs: int(env.HTTP_TIMEOUT_MS, 6000),
    mainnetRpc: env.RPC_MAINNET || MAINNET_RPC,
    devnetRpc: env.RPC_DEVNET || DEVNET_RPC,
    quoteDecimals: int(env.QUOTE_DECIMALS, 6),
    rugcheckPerSecond: int(env.RUGCHECK_PER_SECOND, 8),
    attestTtlS: Math.min(int(env.ATTEST_TTL_S, MAX_TTL_S), MAX_TTL_S),
    replicas: createReplicaRegistry(env.REPLICAS_FILE || DEFAULT_REPLICAS_FILE),
  });
  return {
    risk,
    journal: createJournal(env.ACTIVITY_FILE || DEFAULT_ACTIVITY_FILE),
    port: int(env.PORT, 8787),
    oracle,
    activityToken: env.ACTIVITY_TOKEN || null,
  };
}
