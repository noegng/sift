// API de démo (port DEMO_PORT, défaut 8791) : le bouton « Replay the attack » de la page web.
// POST /replay-attack : l'agent crédule lit la description piégée (mise en scène) et tente l'achat ;
// le programme refuse ; on renvoie la signature de la transaction échouée et le lien explorateur.
import { createServer } from 'node:http';
import { getWorld, replayAttack } from './agent-core.mjs';
import { explorer } from './chain.mjs';

const port = Number(process.env.DEMO_PORT ?? 8791);
let busy = false;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204, {});
  if (req.method === 'GET' && req.url === '/world') {
    const w = getWorld();
    return json(res, 200, { programId: w.programId, config: w.config, vault: w.vault, owner: w.owner, bot: w.bot, oracle: w.oracle, rpc: w.rpc,
      replicas: w.replicas.map(({ symbol, devnetMint, realMint, market, staged, description }) => ({ symbol, devnetMint, realMint, market, staged, description })) });
  }
  if (req.method === 'POST' && req.url === '/replay-attack') {
    if (busy) return json(res, 429, { error: 'an attack replay is already running' });
    busy = true;
    try {
      const r = await replayAttack();
      return json(res, 200, { symbol: r.symbol, description: r.description, refused: !r.ok, error: r.error, signature: r.signature,
        explorer: r.signature ? explorer(r.signature) : null });
    } catch (e) {
      return json(res, 502, { error: String(e.message).slice(0, 300) });
    } finally { busy = false; }
  }
  json(res, 404, { error: 'not found' });
}).listen(port, () => console.log(`[demo] listening on :${port}`));
