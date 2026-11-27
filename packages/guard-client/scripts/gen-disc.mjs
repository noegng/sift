// Recalcule les discriminants Anchor (sha256("global:<nom>")[0..8]) et réécrit le bloc DISC de src/index.js.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const names = ['init', 'buy', 'sell', 'request_buy', 'approve_buy', 'cancel_buy', 'kill', 'unkill', 'set_oracle', 'fund', 'forward'];
const lines = names.map((n) => `  ${n}: [${[...createHash('sha256').update(`global:${n}`).digest().subarray(0, 8)].join(', ')}],`);
const p = new URL('../src/index.js', import.meta.url);
const s = readFileSync(p, 'utf8');
const out = s.replace(/const DISC = \{[\s\S]*?\n\};/, `const DISC = {\n${lines.join('\n')}\n};`);
writeFileSync(p, out);
console.log(lines.join('\n'));
