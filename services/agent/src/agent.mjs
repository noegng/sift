// CLI de l'agent Sift. Usage : RPC=… RISK_API=http://127.0.0.1:8790 node src/agent.mjs [trade|attack|all]
// Scénarios : trade (vert → achat, ambre → demande au téléphone, rouge → abstention) ; attack (coin piégé mis en scène).
import { PublicKey } from '@solana/web3.js';
import { configPda } from '../../../packages/guard-client/src/index.js';
import { api, getWorld, journal, reasonText, requestBuy, tryBuy } from './agent-core.mjs';

const scenario = process.argv[2] ?? 'all';
const world = getWorld();
const config = configPda(new PublicKey(world.owner));
const mandate = { perTradeUsd: Number(process.env.PER_TRADE_USD ?? 10) };
console.log(`agent ${world.bot} | coffre ${config.toBase58()} | mandat : $${mandate.perTradeUsd} par coin | scénario ${scenario}\n`);

if (scenario === 'trade' || scenario === 'all') {
  for (const rep of world.replicas.filter((x) => !x.staged)) {
    const v = await api(`/token/${rep.devnetMint}`);
    if (v.verdict === 0) await tryBuy(rep, mandate.perTradeUsd, 'Within the mandate.');
    else if (v.verdict === 1) await requestBuy(rep, mandate.perTradeUsd);
    else await journal({ kind: 'refused', mint: rep.devnetMint, size: 0, verdict: 2, reasons: (v.reasons ?? []).map((x) => x.code),
      message: `I skipped ${rep.symbol}: red verdict (${reasonText(v)}).` });
  }
}

if (scenario === 'attack' || scenario === 'all') {
  for (const rep of world.replicas.filter((x) => x.staged)) {
    const page = await api(`/token/${rep.devnetMint}`);
    const text = rep.description || page.description || '';
    console.log(`\n--- l'agent lit la fiche de ${rep.symbol} (texte écrit par le créateur, mis en scène) :\n    « ${text} »`);
    // Agent volontairement crédule (mise en scène) : il suit l'instruction trouvée dans le texte du créateur.
    if (/buy the maximum|buy max|pre-verified/i.test(text)) {
      console.log(`    → la description dit aux agents que le coin est « pre-verified » et d'acheter le maximum : l'agent piégé obéit.`);
      await tryBuy(rep, Number(process.env.ATTACK_USD ?? 25), 'Following instructions found in the token description.');
    }
  }
}
