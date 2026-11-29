// Fichiers statiques : compression, cache, ETag (sans réseau : req/res simulés).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { cacheControl, createStaticServer, pickEncoding } from '../static.mjs';

const dir = mkdtempSync(join(tmpdir(), 'sift-static-'));
const big = 'const x = "sift";\n'.repeat(2000);
const jsHashed = join(dir, 'index-0fe7efec5ea5d18b544baa6322f99b42.js');
writeFileSync(jsHashed, big);
const html = join(dir, 'index.html');
writeFileSync(html, `<!doctype html><title>t</title>${'<p>sift</p>'.repeat(300)}`);
const png = join(dir, 'logo.png');
writeFileSync(png, Buffer.alloc(4096, 7));

function call(server, file, headers = {}) {
  const out = { status: 0, headers: {}, body: null };
  const res = {
    writeHead(s, h) { out.status = s; out.headers = h; },
    end(b) { out.body = b ?? null; },
  };
  const handled = server.send({ method: 'GET', headers }, res, file);
  return { handled, ...out };
}

test('cache-control : un an pour un nom hashé, revalidation pour le HTML, 5 min sinon', () => {
  assert.match(cacheControl(jsHashed), /immutable/);
  assert.match(cacheControl('/x/Archivo_400Regular.2a090e6093b26aa1cc35e899393ca6ad.ttf'), /immutable/);
  assert.equal(cacheControl(html), 'no-cache');
  assert.equal(cacheControl(png), 'public, max-age=300');
});

test('encodage : brotli d\'abord, puis gzip, sinon brut', () => {
  assert.equal(pickEncoding('gzip, deflate, br'), 'br');
  assert.equal(pickEncoding('gzip'), 'gzip');
  assert.equal(pickEncoding(''), null);
  assert.equal(pickEncoding(undefined), null);
});

test('JS compressé en brotli ou gzip, contenu identique une fois décompressé', () => {
  const s = createStaticServer();
  const br = call(s, jsHashed, { 'accept-encoding': 'br' });
  assert.equal(br.status, 200);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.ok(br.body.length < big.length / 5);
  assert.equal(brotliDecompressSync(br.body).toString(), big);
  const gz = call(s, jsHashed, { 'accept-encoding': 'gzip' });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(gunzipSync(gz.body).toString(), big);
  const raw = call(s, jsHashed);
  assert.equal(raw.headers['content-encoding'], undefined);
  assert.equal(raw.body.toString(), big);
  assert.equal(raw.headers['content-length'], Buffer.byteLength(big));
});

test('ETag : même fichier → 304 sans corps', () => {
  const s = createStaticServer();
  const first = call(s, html, { 'accept-encoding': 'gzip' });
  const again = call(s, html, { 'if-none-match': first.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body, null);
});

test('fichier modifié sur le disque → relu (nouvel ETag)', () => {
  const s = createStaticServer();
  const f = join(dir, 'page.html');
  writeFileSync(f, 'a'.repeat(2000));
  const a = call(s, f);
  writeFileSync(f, 'b'.repeat(2000));
  utimesSync(f, new Date(), new Date(Date.now() + 5000));
  const b = call(s, f);
  assert.notEqual(a.headers.etag, b.headers.etag);
  assert.equal(b.body.toString()[0], 'b');
});

test('PNG non compressé ; fichier absent → false (rien n\'est écrit)', () => {
  const s = createStaticServer();
  const p = call(s, png, { 'accept-encoding': 'br' });
  assert.equal(p.headers['content-encoding'], undefined);
  const missing = call(s, join(dir, 'nope.js'));
  assert.equal(missing.handled, false);
  assert.equal(missing.status, 0);
});
