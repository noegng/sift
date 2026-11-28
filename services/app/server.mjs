// Service unique déployable : page web (apps/web) + API de risque (services/risk) + API de démo (attaque rejouée).
// Une URL, un port (PORT). Les clés arrivent par variables d'environnement (SIFT_ORACLE_SECRET, SIFT_BOT_SECRET :
// tableaux JSON de 64 octets) et ne sont jamais écrites dans l'image ; ACTIVITY_TOKEN protège l'écriture du journal.
// Monde de démo (adresses publiques) : WORLD_DIR (défaut deploy/devnet), avec world.json et replicas.json.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const root = fileURLToPath(new URL('../../', import.meta.url));
const port = Number(process.env.PORT ?? 8080);
process.env.RUN_DIR ??= join(root, process.env.WORLD_DIR ?? 'deploy/devnet');
process.env.REPLICAS_FILE ??= join(process.env.RUN_DIR, 'replicas.json');
process.env.RPC ??= 'https://api.devnet.solana.com';
process.env.RISK_API ??= `http://127.0.0.1:${port}`;
process.env.ACTIVITY_TOKEN ??= randomBytes(24).toString('hex'); // jeton interne si aucun n'est fourni
const secretsDir = mkdtempSync(join(tmpdir(), 'sift-'));
if (process.env.SIFT_ORACLE_SECRET && !process.env.ORACLE_KEYPAIR) {
  const p = join(secretsDir, 'oracle.json');
  writeFileSync(p, process.env.SIFT_ORACLE_SECRET, { mode: 0o600 });
  process.env.ORACLE_KEYPAIR = p;
}
process.env.ACTIVITY_FILE ??= join(secretsDir, 'activity.jsonl');
// Journal préchargé : les vraies décisions de l'agent sur devnet (données publiques, avec leurs transactions),
// pour qu'un juré voie des preuves dès le premier chargement de la page.
try {
  const seed = join(process.env.RUN_DIR, 'activity.jsonl');
  const cur = (() => { try { return readFileSync(process.env.ACTIVITY_FILE, 'utf8'); } catch { return ''; } })();
  if (!cur.trim()) writeFileSync(process.env.ACTIVITY_FILE, readFileSync(seed, 'utf8'));
} catch { /* pas de journal préchargé : la page reste utilisable */ }

const { fromEnv } = await import('../risk/src/config.ts');
const { createHandler } = await import('../risk/src/server.ts');
const { risk, journal, oracle, activityToken } = fromEnv();
const riskHandler = createHandler({ risk, journal, activityToken });
const demo = process.env.SIFT_BOT_SECRET || process.env.KEYS_DIR ? await import('../agent/src/agent-core.mjs') : null;
const { conn, explorer, loadKey, send } = await import('../agent/src/chain.mjs');
const { SystemProgram, PublicKey } = await import('@solana/web3.js');
const tryMod = demo && process.env.SIFT_PAYER_SECRET ? await import('../agent/src/try.mjs') : null;
let tryBusy = false;

// Bac à sable : le visiteur génère sa clé, on lui vire 0,05 SOL pour qu'il crée et pilote SON coffre.
// Le payeur est aussi celui de « Try the agent » : plancher de 0,3 SOL pour ne pas l'assécher.
const { createSandboxFunder } = await import('./sandbox.mjs');
const sandboxPayer = process.env.SIFT_PAYER_SECRET ? loadKey('payer', { create: false }) : null;
const sandbox = sandboxPayer
  ? createSandboxFunder({
      parseAddress: (s) => new PublicKey(s).toBase58(),
      getBalanceLamports: (address) => conn.getBalance(new PublicKey(address)),
      getFunderLamports: () => conn.getBalance(sandboxPayer.publicKey),
      transferLamports: async (to, lamports) => {
        const r = await send(
          [SystemProgram.transfer({ fromPubkey: sandboxPayer.publicKey, toPubkey: new PublicKey(to), lamports })],
          [sandboxPayer],
        );
        if (!r.ok) throw new Error(r.error?.message ?? 'transfer failed');
        return r.signature;
      },
      explorer,
    })
  : null;

const web = join(root, 'apps/web');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body)); };
let lastReplay = 0, busy = false;

// Tous les coffres Sift sur devnet, lus sur la chaîne (getProgramAccounts, comptes Config de 161 octets), en cache 60 s.
const { decodeConfig } = await import('../../packages/guard-client/src/index.js');
const VAULT_RPC = process.env.RPC_DEVNET ?? process.env.RPC ?? 'https://api.devnet.solana.com';
let vaultsCache = { at: 0, body: null };
async function listVaults() {
  if (vaultsCache.body && Date.now() - vaultsCache.at < 60_000) return vaultsCache.body;
  const r = await fetch(VAULT_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'getProgramAccounts',
    params: ['6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m', { encoding: 'base64', filters: [{ dataSize: 161 }] }],
  }) });
  const j = await r.json();
  if (!Array.isArray(j.result)) throw new Error(j.error?.message ?? 'RPC error');
  const now = Math.floor(Date.now() / 1000);
  const vaults = j.result.map(({ pubkey, account }) => {
    const c = decodeConfig(Buffer.from(account.data[0], 'base64'));
    const sameDay = now - c.dayStartTs < 86_400;
    return { config: pubkey, owner: String(c.owner), bot: String(c.bot), oracle: String(c.oracle), killed: c.killed,
      collarBps: c.collarBps, dailyBudget: Number(c.dailyBudget) / 1e6, spentToday: sameDay ? Number(c.spentToday) / 1e6 : 0,
      maxPerTrade: c.maxQuotePerTrade === null ? null : Number(c.maxQuotePerTrade) / 1e6, requests: c.requestNonce, dayStart: c.dayStartTs };
  }).sort((a, b) => b.dayStart - a.dayStart);
  vaultsCache = { at: Date.now(), body: { fetchedAt: now, vaults } };
  return vaultsCache.body;
}
let lastScenario = 0;

// Listes du flux : on sert tout de suite la dernière liste calculée (horodatée : fetchedAt) et on la recalcule en
// arrière-plan quand elle a plus de 40 s. Sans ça, un visiteur attend que RugCheck réponde pour ~30 coins.
const FEEDS = ['recent', 'trending1h', 'trending5m'];
const feeds = new Map(); // list → { at, body }
const refreshing = new Set();
async function refreshFeed(list) {
  if (refreshing.has(list)) return;
  refreshing.add(list);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/feed?list=${list}`, { headers: { 'x-sift-fresh': '1' } });
    const body = await r.text();
    if (r.ok && JSON.parse(body).source === 'ok') feeds.set(list, { at: Date.now(), body });
  } catch { /* on garde l'ancienne liste */ } finally { refreshing.delete(list); }
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;
  if (req.method === 'GET' && path === '/config.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    return res.end(`window.SIFT_CONFIG = ${JSON.stringify({ riskApi: '', demoApi: '', cluster: 'devnet' })};\n`);
  }
  if (req.method === 'GET' && path === '/health') {
    // Santé du service + ce dont l'app mobile a besoin pour préremplir la création du coffre (clés publiques seulement).
    const w = demo?.getWorld?.();
    return json(res, 200, { ok: true, service: 'sift', version: '0.2.0', oracle: oracle ? String(oracle.publicKey) : null,
      bot: w?.bot ?? null, programId: w?.programId ?? null, markets: (w?.replicas ?? []).map((r) => r.market), time: Math.floor(Date.now() / 1000) });
  }
  if (req.method === 'GET' && path === '/world') {
    // État réel du coffre (Config PDA décodé) + monde de démo : bandeau de la page publique.
    if (!demo?.getVaultStatus) return json(res, 503, { error: 'demo world not configured' });
    try { return json(res, 200, await demo.getVaultStatus(url.searchParams.get('owner') || undefined)); }
    catch (e) { return json(res, 400, { error: String(e.message).slice(0, 200) }); }
  }
  if (req.method === 'POST' && path === '/demo/scenario') {
    // Scénarios on-chain : attack (refus), green (achat), amber (demande), exit (vente jamais bloquée).
    if (!demo?.runDemoScenario) return json(res, 503, { error: 'demo agent not configured' });
    if (busy || Date.now() - lastScenario < 8_000) return json(res, 429, { error: 'one scenario every 8 s, please retry shortly' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 4096) return json(res, 413, { error: 'body too large' }); }
    let payload;
    try { payload = JSON.parse(body || '{}'); } catch { return json(res, 400, { error: 'invalid JSON' }); }
    busy = true; lastScenario = Date.now();
    try {
      const target = payload.owner ? demo.targetFor(payload.owner) : undefined;
      const r = await demo.runDemoScenario(payload.scenario, target);
      return json(res, 200, r);
    } catch (e) { return json(res, e.status ?? 502, { error: String(e.message).slice(0, 300) }); }
    finally { busy = false; }
  }
  if (req.method === 'GET' && path === '/feed' && !req.headers['x-sift-fresh']) {
    const list = url.searchParams.get('list') ?? '';
    const hit = feeds.get(list);
    if (hit && Date.now() - hit.at < 15 * 60_000) {
      if (Date.now() - hit.at > 40_000) void refreshFeed(list);
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      return res.end(hit.body);
    }
    if (FEEDS.includes(list)) void refreshFeed(list);
  }
  if (req.method === 'GET' && path === '/vaults') {
    try { return json(res, 200, await listVaults()); } catch (e) { return json(res, 502, { error: String(e.message).slice(0, 200) }); }
  }
  if (path === '/demo/sandbox/fund' && req.method === 'POST') {
    // Finance la clé devnet générée par le navigateur du visiteur (une fois par adresse, 3 par IP et par heure,
    // 100 par jour, plancher funder 0,3 SOL). Le serveur ne reçoit jamais la clé privée.
    if (!sandbox) return json(res, 503, { error: 'sandbox funding is not configured on this server' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 4096) return json(res, 413, { error: 'body too large' }); }
    let owner;
    try { owner = JSON.parse(body || '{}').owner; } catch { return json(res, 400, { error: 'invalid JSON' }); }
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '')
      .split(',')[0]
      .trim() || 'unknown';
    const r = await sandbox.fund({ owner, ip });
    return json(res, r.status, r.body);
  }
  if (path === '/demo/try' && req.method === 'POST') {
    // « Try the agent » : alimente le coffre d'un juré sur les marchés de démo et fait trader l'agent pour lui.
    if (!demo || !tryMod) return json(res, 503, { error: 'demo agent not configured' });
    if (tryBusy) return json(res, 429, { error: 'another vault is being set up, retry in a minute' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 4096) return json(res, 413, { error: 'body too large' }); }
    let owner;
    try { owner = JSON.parse(body || '{}').owner; } catch { return json(res, 400, { error: 'invalid JSON' }); }
    tryBusy = true;
    try { return json(res, 200, { steps: await tryMod.tryForOwner(owner) }); }
    catch (e) { return json(res, e.status ?? 502, { error: String(e.message).slice(0, 300) }); }
    finally { tryBusy = false; }
  }
  if (path === '/replay-attack' && req.method === 'POST') {
    if (!demo) return json(res, 503, { error: 'demo agent not configured' });
    if (busy || Date.now() - lastReplay < 20_000) return json(res, 429, { error: 'one replay every 20 s, please retry shortly' });
    busy = true; lastReplay = Date.now();
    try {
      const r = await demo.replayAttack();
      return json(res, 200, { symbol: r.symbol, description: r.description, refused: !r.ok, error: r.error, signature: r.signature,
        explorer: r.signature ? explorer(r.signature) : null, cu: r.cu ?? null, attestation: r.attestation ?? null });
    } catch (e) { return json(res, 502, { error: String(e.message).slice(0, 300) }); } finally { busy = false; }
  }
  if (req.method === 'GET' && (path === '/mobile' || path.startsWith('/mobile/'))) {
    // Version web statique de l'app mobile Expo (`npx expo export --platform web --output-dir ../web/mobile`).
    // Permet à n'importe quel juré (iPhone, Android, Desktop) de tester l'interface mobile en 1 clic sans installer d'APK.
    const sub = path.replace(/^\/mobile\/?/, '') || 'index.html';
    const rel = normalize(sub).replace(/^(\.\.[/\\])+/, '');
    const mobileRoot = join(web, 'mobile');
    const candidates = [
      join(mobileRoot, rel),
      join(mobileRoot, `${rel}.html`),
      join(mobileRoot, rel, 'index.html'),
      ...(rel.startsWith('token/') ? [join(mobileRoot, 'token/[mint].html')] : []),
      join(mobileRoot, 'index.html'),
    ];
    for (const candidate of candidates) {
      if (!candidate.startsWith(mobileRoot)) continue;
      try {
        const body = readFileSync(candidate);
        res.writeHead(200, { 'content-type': types[extname(candidate)] ?? 'application/octet-stream' });
        return res.end(body);
      } catch { /* essai suivant */ }
    }
  }
  if (req.method === 'GET' && (path === '/' || /\.(html|js|css|svg|png|ico|json)$/.test(path)) && !path.startsWith('/token')) {
    const file = join(web, normalize(path === '/' ? 'index.html' : path).replace(/^(\.\.[/\\])+/, ''));
    if (file.startsWith(web)) {
      try { const body = readFileSync(file); res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); return res.end(body); } catch { /* sinon : API */ }
    }
  }
  return riskHandler(req, res);
}).listen(port, () => {
  (async () => { for (const l of FEEDS) await refreshFeed(l); })(); // listes prêtes avant le premier visiteur
  console.log(`[sift] http://127.0.0.1:${port} | oracle ${oracle ? oracle.publicKey : 'absent (/attest → 503)'} | demo ${demo ? 'on' : 'off'}`);
});
