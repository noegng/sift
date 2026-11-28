// Sert apps/web en local (sans dépendance), y compris l'export statique /mobile. Usage : node scripts/serve-web.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../apps/web/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};
const port = Number(process.argv[2] ?? 8792);
createServer(async (req, res) => {
  const rawPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const path = normalize(rawPath).replace(/^(\.\.[/\\])+/, '');
  const candidates = path.startsWith('/mobile') || path.startsWith('mobile')
    ? [
        join(root, path),
        join(root, `${path}.html`),
        join(root, path, 'index.html'),
        ...(path.includes('token/') ? [join(root, 'mobile/token/[mint].html')] : []),
        join(root, 'mobile/index.html'),
      ]
    : [join(root, path.endsWith('/') ? `${path}index.html` : path)];
  for (const file of candidates) {
    if (!file.startsWith(root)) continue;
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
      return res.end(body);
    } catch { /* suivant */ }
  }
  res.writeHead(404);
  res.end('not found');
}).listen(port, () => console.log(`[web] http://127.0.0.1:${port}`));
