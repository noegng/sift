// Fichiers statiques (page web, export web de l'app sous /mobile) : lus une fois, gardés en mémoire avec leurs
// versions brotli et gzip, ETag pour les 304, cache d'un an pour les fichiers dont le nom porte un hash
// (bundles Expo, polices) et revalidation pour le reste. Avant : fichier relu et envoyé brut à chaque requête
// (bundle principal de 1,8 Mo, 430 Ko en gzip).
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

export const TYPES = {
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
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json', '.ttf', '.ico']);
// Nom avec un hash de contenu : `index-0fe7efec5ea5d18b544baa6322f99b42.js`, `Archivo.2a090e6093b26aa1cc35e899393ca6ad.ttf`.
const HASHED = /[.-][0-9a-f]{16,}\.[a-z0-9]+$/i;

export function cacheControl(file) {
  if (HASHED.test(file)) return 'public, max-age=31536000, immutable';
  if (extname(file) === '.html') return 'no-cache';
  return 'public, max-age=300';
}

/** Choisit l'encodage le plus compact accepté par le client. */
export function pickEncoding(acceptEncoding = '') {
  const a = String(acceptEncoding).toLowerCase();
  if (/\bbr\b/.test(a)) return 'br';
  if (/\bgzip\b/.test(a)) return 'gzip';
  return null;
}

export function createStaticServer({ maxEntries = 400 } = {}) {
  const cache = new Map(); // fichier → { mtimeMs, raw, br, gzip, etag, type }

  function load(file) {
    const st = statSync(file);
    if (!st.isFile()) throw new Error('not a file');
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs) return hit;
    const raw = readFileSync(file);
    const ext = extname(file);
    const entry = {
      mtimeMs: st.mtimeMs,
      raw,
      type: TYPES[ext] ?? 'application/octet-stream',
      etag: `"${createHash('sha1').update(raw).digest('base64url').slice(0, 20)}"`,
      br: null,
      gzip: null,
    };
    // Compression faite une seule fois, et seulement si elle rapporte (> 1 Ko et au moins 10 % de gain).
    if (COMPRESSIBLE.has(ext) && raw.length > 1024) {
      const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
      const gz = gzipSync(raw, { level: 9 });
      if (br.length < raw.length * 0.9) entry.br = br;
      if (gz.length < raw.length * 0.9) entry.gzip = gz;
    }
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
    cache.set(file, entry);
    return entry;
  }

  /** Envoie `file` ; renvoie false (sans rien écrire) s'il n'existe pas, pour laisser la main à l'appelant. */
  function send(req, res, file) {
    let e;
    try {
      e = load(file);
    } catch {
      return false;
    }
    const headers = { 'content-type': e.type, 'cache-control': cacheControl(file), etag: e.etag, vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === e.etag) {
      res.writeHead(304, headers);
      res.end();
      return true;
    }
    const enc = pickEncoding(req.headers['accept-encoding']);
    const body = enc === 'br' && e.br ? e.br : enc && e.gzip ? e.gzip : e.raw;
    if (body !== e.raw) headers['content-encoding'] = body === e.br ? 'br' : 'gzip';
    headers['content-length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }

  return { send, stats: () => ({ entries: cache.size }) };
}
