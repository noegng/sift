// Point d'entrée : node src/index.ts (variables d'environnement : README.md).
import { fromEnv } from './config.ts';
import { createRiskServer } from './server.ts';

const { risk, journal, port, oracle, activityToken } = fromEnv();
const server = createRiskServer({ risk, journal, activityToken });
server.listen(port, () => {
  console.log(`[risk] listening on :${port}`);
  // La clé publique de l'oracle est publique (c'est celle que set_oracle enregistre) ; la seed n'est jamais affichée.
  console.log(oracle ? `[risk] oracle ${oracle.publicKey}` : '[risk] no ORACLE_KEYPAIR: /attest disabled (503)');
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => server.close(() => process.exit(0)));
