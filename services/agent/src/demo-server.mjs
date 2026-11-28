// API de démo (port DEMO_PORT, défaut 8791) : le bouton « Replay the attack » de la page web.
// POST /replay-attack : l'agent crédule lit la description piégée (mise en scène) et tente l'achat ;
// le programme refuse ; on renvoie la signature de la transaction échouée et le lien explorateur.
// GET /world : état on-chain du coffre (Config PDA décodé) + monde de démo.
// POST /demo/scenario : scénarios déclenchés par l'interface (attack, green, amber, exit).
import { createServer } from 'node:http';
import { getVaultStatus, replayAttack, runDemoScenario, targetFor } from './agent-core.mjs';
import { explorer } from './chain.mjs';

const port = Number(process.env.DEMO_PORT ?? 8791);
let busy = false;
let lastScenario = 0;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204, {});
  if (req.method === 'GET' && req.url === '/world') {
    try { return json(res, 200, await getVaultStatus()); }
    catch (e) { return json(res, 502, { error: String(e.message).slice(0, 200) }); }
  }
  if (req.method === 'GET' && req.url.startsWith('/world/')) {
    // /world/<owner> : état réel du coffre du juré, lu sur devnet.
    try { return json(res, 200, await getVaultStatus(decodeURIComponent(req.url.slice('/world/'.length)))); }
    catch (e) { return json(res, 400, { error: String(e.message).slice(0, 200) }); }
  }
  if (req.method === 'POST' && req.url === '/demo/scenario') {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 4096) return json(res, 413, { error: 'body too large' }); }
    let scenario, owner;
    try { const b = JSON.parse(body || '{}'); scenario = b.scenario; owner = b.owner; } catch { return json(res, 400, { error: 'invalid JSON' }); }
    if (busy) return json(res, 429, { error: 'a demo scenario is already running' });
    if (Date.now() - lastScenario < 8_000) return json(res, 429, { error: 'one scenario every 8 s, please retry shortly' });
    busy = true; lastScenario = Date.now();
    try {
      const r = await runDemoScenario(scenario, owner ? targetFor(owner) : undefined);
      return json(res, 200, { ...r, explorer: r.signature ? explorer(r.signature) : null });
    } catch (e) { return json(res, e.status ?? 502, { error: String(e.message).slice(0, 300) }); }
    finally { busy = false; }
  }
  if (req.method === 'POST' && req.url === '/replay-attack') {
    if (busy) return json(res, 429, { error: 'an attack replay is already running' });
    busy = true;
    try {
      const r = await replayAttack();
      return json(res, 200, { symbol: r.symbol, description: r.description, refused: !r.ok, error: r.error, signature: r.signature,
        explorer: r.signature ? explorer(r.signature) : null, cu: r.cu ?? null });
    } catch (e) {
      return json(res, 502, { error: String(e.message).slice(0, 300) });
    } finally { busy = false; }
  }
  json(res, 404, { error: 'not found' });
}).listen(port, () => console.log(`[demo] listening on :${port}`));
