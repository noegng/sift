// Usage : ORACLE_KEYPAIR=~/.sift/oracle.json node src/cli/attest.ts <mint> <configPda> [mantissa exponent]
// Imprime l'AttestationResponse JSON (même contenu que POST /attest), sans démarrer le serveur.
import { fromEnv } from '../config.ts';

const [mint, config, m, e] = process.argv.slice(2);
if (!mint || !config) {
  console.error('usage: node src/cli/attest.ts <mint> <configPda> [priceMantissa priceExponent]');
  process.exit(2);
}
const { risk } = fromEnv();
try {
  const out = await risk.attest({ mint, config, priceMantissa: m ? Number(m) : undefined, priceExponent: e ? Number(e) : undefined });
  console.log(JSON.stringify(out, null, 2));
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
