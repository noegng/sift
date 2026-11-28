// Textures de l'app mobile (pas de SVG natif) : tuile de points 24 px (@2x) et tuile de grain, en PNG RGBA.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const ink = [236, 234, 228];
// points : 48 px (24 pt @2x), disque de rayon ~1,1 px au centre, alpha 18 %
writeFileSync('apps/mobile/assets/images/dots@2x.png', png(48, 48, (x, y) => {
  const d = Math.hypot(x + 0.5 - 24, y + 0.5 - 24);
  const a = d < 1.1 ? 0.18 : d < 1.8 ? 0.18 * (1.8 - d) / 0.7 : 0;
  return [...ink, Math.round(a * 255)];
}));
// grain : bruit gris, alpha moyen ~6 %
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
writeFileSync('apps/mobile/assets/images/grain.png', png(160, 160, () => { const v = Math.round(rnd() * 255); return [v, v, v, Math.round(rnd() * 32)]; }));
console.log('ok');
