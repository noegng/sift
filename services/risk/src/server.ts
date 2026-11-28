// API HTTP du serveur de risque (node:http, CORS ouvert). Endpoints : README.md.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { isPubkey } from './attest.ts';
import { createJournal, parseEvent, type Journal } from './journal.ts';
import { isFeedList } from './sources/jupiter.ts';
import { HttpError, type RiskService } from './service.ts';

export interface ServerDeps {
  risk: RiskService;
  journal?: Journal;
  /** Si renseigné, POST /activity exige `Authorization: Bearer <token>`. */
  activityToken?: string | null;
  version?: string;
}

const MAX_BODY = 64 * 1024;

function send(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'cache-control': 'no-store',
  });
  res.end(json);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'Request body too large');
    chunks.push(c as Buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Body must be valid JSON');
  }
}

export function createHandler(deps: ServerDeps) {
  const journal = deps.journal ?? createJournal();
  const { risk } = deps;
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type, authorization',
          'access-control-max-age': '86400',
        });
        return res.end();
      }
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname.replace(/\/+$/, '') || '/';

      if (req.method === 'GET' && (path === '/health' || path === '/')) {
        return send(res, 200, { ok: true, service: 'sift-risk', version: deps.version ?? '0.1.0', oracle: risk.oraclePublicKey, time: Math.floor(Date.now() / 1000) });
      }

      if (req.method === 'GET' && path === '/feed') {
        const list = url.searchParams.get('list') ?? 'trending1h';
        if (!isFeedList(list)) return send(res, 400, { error: 'list must be trending1h, trending5m or recent' });
        const feed = await risk.feed(list);
        if (feed.source !== 'ok') return send(res, 502, { ...feed, error: 'Risk data unavailable (Jupiter list failed)' });
        return send(res, 200, feed);
      }

      const tok = /^\/token\/([^/]+)$/.exec(path);
      if (req.method === 'GET' && tok) {
        const mint = decodeURIComponent(tok[1]);
        if (!isPubkey(mint)) return send(res, 400, { error: 'mint must be a base58 address' });
        return send(res, 200, await risk.token(mint));
      }

      if (req.method === 'POST' && path === '/attest') {
        const body = (await readJson(req)) as Record<string, unknown>;
        if (!isPubkey(body.mint)) return send(res, 400, { error: 'mint must be a base58 address' });
        if (!isPubkey(body.config)) return send(res, 400, { error: 'config must be the vault config PDA (base58)' });
        const out = await risk.attest({
          mint: body.mint,
          config: body.config,
          priceMantissa: body.priceMantissa as number | undefined,
          priceExponent: body.priceExponent as number | undefined,
        });
        return send(res, 200, out);
      }

      if (req.method === 'GET' && path === '/activity') {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 1000);
        return send(res, 200, journal.list(limit));
      }

      if (req.method === 'POST' && path === '/activity') {
        if (deps.activityToken && req.headers.authorization !== `Bearer ${deps.activityToken}`) {
          return send(res, 401, { error: 'Missing or invalid activity token' });
        }
        const ev = parseEvent(await readJson(req));
        if (typeof ev === 'string') return send(res, 400, { error: ev });
        return send(res, 201, journal.append(ev));
      }

      if (req.method === 'GET' && path === '/replicas') {
        return send(res, 200, risk.replicas.list());
      }

      return send(res, 404, { error: 'Not found' });
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      // Pas de détail interne dans la réponse ; message court dans le log (jamais de clé ici).
      console.error('[risk] internal error:', (e as Error)?.message ?? e);
      return send(res, 500, { error: 'Internal error' });
    }
  };
}

export function createRiskServer(deps: ServerDeps): Server {
  return createServer(createHandler(deps));
}
