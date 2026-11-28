// Tests du financement du bac à sable devnet (aucun réseau : RPC et transfert simulés).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSandboxFunder } from '../sandbox.mjs';

const SOL = 1_000_000_000;

function harness(overrides = {}) {
  const state = {
    balances: new Map(),
    funder: 10 * SOL,
    transfers: [],
    failTransfer: false,
    clock: Date.parse('2026-11-28T19:00:00Z'),
  };
  const funder = createSandboxFunder({
    parseAddress: (s) => {
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) throw new Error('bad address');
      return s;
    },
    getBalanceLamports: async (a) => state.balances.get(a) ?? 0,
    getFunderLamports: async () => state.funder,
    transferLamports: async (to, lamports) => {
      if (state.failTransfer) throw new Error('blockhash not found');
      state.transfers.push({ to, lamports });
      state.balances.set(to, (state.balances.get(to) ?? 0) + lamports);
      return `sig-${state.transfers.length}`;
    },
    now: () => state.clock,
    ...overrides,
  });
  return { funder, state };
}

const ADDR = 'AVxQDDLQP4mgMW2Y5NCBRei7VEGSm5ZAErdmGou8A1F9';
const OTHER = 'FcwtSzTLjEtPMVBhAhgwRC3vAnT13cXsafEQQYBXNBVU';

test('finance une adresse valide : 0,05 SOL et une signature devnet', async () => {
  const { funder, state } = harness();
  const r = await funder.fund({ owner: ADDR, ip: '1.1.1.1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.lamports, 50_000_000);
  assert.equal(r.body.signature, 'sig-1');
  assert.match(r.body.explorer, /explorer\.solana\.com\/tx\/sig-1/);
  assert.equal(state.transfers[0].to, ADDR);
});

test('adresse invalide → 400', async () => {
  const { funder } = harness();
  assert.equal((await funder.fund({ owner: 'not-a-key', ip: '1.1.1.1' })).status, 400);
  assert.equal((await funder.fund({ owner: '', ip: '1.1.1.1' })).status, 400);
  assert.equal((await funder.fund({ ip: '1.1.1.1' })).status, 400);
});

test('adresse déjà financée dans ce processus → 429', async () => {
  const { funder } = harness();
  assert.equal((await funder.fund({ owner: ADDR, ip: '1.1.1.1' })).status, 200);
  const again = await funder.fund({ owner: ADDR, ip: '1.1.1.1' });
  assert.equal(again.status, 429);
  assert.match(again.body.error, /already funded/);
});

test('adresse qui a déjà du SOL sur devnet → 409', async () => {
  const { funder, state } = harness();
  state.balances.set(ADDR, 30_000_000);
  const r = await funder.fund({ owner: ADDR, ip: '1.1.1.1' });
  assert.equal(r.status, 409);
  assert.equal(state.transfers.length, 0);
});

test('funder sous le plancher de 0,3 SOL → 503', async () => {
  const { funder, state } = harness();
  state.funder = 299_999_999;
  const r = await funder.fund({ owner: ADDR, ip: '1.1.1.1' });
  assert.equal(r.status, 503);
  assert.equal(state.transfers.length, 0);
});

test('trois financements par IP et par heure, le quatrième → 429', async () => {
  const { funder } = harness();
  const a = [ADDR, OTHER, '4NZD1e39xH5rw9nTZcjZby4hSUYebFdMgfJegBYUg8Kp'];
  for (const owner of a) assert.equal((await funder.fund({ owner, ip: '2.2.2.2' })).status, 200);
  const r = await funder.fund({ owner: '9WqniVwduQX63Kzhrn2SDsru5zMx6eWJ5grF5Zifagvt', ip: '2.2.2.2' });
  assert.equal(r.status, 429);
  assert.match(r.body.error, /3 per|retry in 60 min|retry in \d+ min/);
});

test('le plafond horaire par IP se libère après une heure', async () => {
  const { funder, state } = harness();
  const a = [ADDR, OTHER, '4NZD1e39xH5rw9nTZcjZby4hSUYebFdMgfJegBYUg8Kp'];
  for (const owner of a) await funder.fund({ owner, ip: '2.2.2.2' });
  assert.equal((await funder.fund({ owner: '9WqniVwduQX63Kzhrn2SDsru5zMx6eWJ5grF5Zifagvt', ip: '2.2.2.2' })).status, 429);
  state.clock += 61 * 60_000;
  const r = await funder.fund({ owner: '9WqniVwduQX63Kzhrn2SDsru5zMx6eWJ5grF5Zifagvt', ip: '2.2.2.2' });
  assert.equal(r.status, 200);
});

test('plafond global de 100 financements par jour UTC → 429', async () => {
  const { funder } = harness({ perIpPerHour: 1000 });
  const base = 'AVxQDDLQP4mgMW2Y5NCBRei7VEGSm5ZAErdmGou8A1F9';
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const b58 = (n) => {
    let s = '';
    let v = n;
    do {
      s = alphabet[v % 58] + s;
      v = Math.floor(v / 58);
    } while (v > 0);
    return s.padStart(3, '1');
  };
  for (let i = 0; i < 100; i += 1) {
    const owner = `${base.slice(0, 39)}${b58(i)}`;
    const r = await funder.fund({ owner, ip: `10.0.0.${i % 250}` });
    assert.equal(r.status, 200, `funding ${i} should pass`);
  }
  const r = await funder.fund({ owner: `${base.slice(0, 40)}zzzz`, ip: '10.9.9.9' });
  assert.equal(r.status, 429);
  assert.match(r.body.error, /daily sandbox funding cap/);
});

test('échec du transfert → 502 et aucun compteur incrémenté', async () => {
  const { funder, state } = harness();
  state.failTransfer = true;
  const r = await funder.fund({ owner: ADDR, ip: '1.1.1.1' });
  assert.equal(r.status, 502);
  state.failTransfer = false;
  assert.equal((await funder.fund({ owner: ADDR, ip: '1.1.1.1' })).status, 200);
});

test('RPC qui ne répond pas → 503 (échec fermé, pas de financement)', async () => {
  const { funder, state } = harness({
    getBalanceLamports: async () => {
      throw new Error('timeout');
    },
  });
  const r = await funder.fund({ owner: ADDR, ip: '1.1.1.1' });
  assert.equal(r.status, 503);
  assert.equal(state.transfers.length, 0);
});
