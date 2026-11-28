// Génère la fixture partagée. Rust la relit (tests du programme), TS aussi.
// Usage : node fixtures/gen.mjs
import { writeFileSync } from 'node:fs';
import { encodeAttestation, decodeAttestation, canonicalReasons, base58Decode, base58Encode } from '../src/attestation.ts';

const config = '8HXDeKCqyEoQ7mbtXkiEDVcQGAJpagw5juKsnJXzT3Fw';
const mint = 'So11111111111111111111111111111111111111112';
const reasons = [
  { code: 'ORGANIC_SHARE_LOW', value: 0.0024, text: "0,24 % du volume d'achat est organique" },
  { code: 'MINT_AUTHORITY_ACTIVE', value: true, text: 'le créateur peut encore créer des tokens' },
];

// SHA-256 : node:crypto le fournit, sha2 en Rust aussi. Voir ATTESTATION.md.
import { createHash } from 'node:crypto';
const reasonsHash = createHash('sha256').update(canonicalReasons(reasons)).digest();

const att = {
  config, mint, verdict: 2, reasonsHash,
  priceMantissa: 214_000, priceExponent: -2, expiresAt: 1764270120,
};

const bytes = encodeAttestation(att);
const round = decodeAttestation(bytes);
if (round.mint !== mint || round.config !== config) throw new Error('aller-retour cassé');
if (base58Encode(base58Decode(mint)) !== mint) throw new Error('base58 cassé');

const fixture = {
  _doc: 'Attestation v1 — fixture partagée. Voir ../ATTESTATION.md. Généré par fixtures/gen.mjs.',
  messageLen: bytes.length,
  fields: { ...att, reasonsHash: Buffer.from(reasonsHash).toString('hex') },
  reasons,
  canonicalReasons: canonicalReasons(reasons),
  messageHex: Buffer.from(bytes).toString('hex'),
};

writeFileSync(new URL('./attestation-v1.json', import.meta.url), JSON.stringify(fixture, null, 2) + '\n');
console.log(`ok ${bytes.length} octets — ${fixture.messageHex}`);
