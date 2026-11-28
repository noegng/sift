import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOffensive } from '../src/names.ts';

test('les noms injurieux sont écartés du flux (démo publique)', () => {
  assert.equal(isOffensive({ name: 'Nigga Its Over', symbol: 'NIO' }), true);
  assert.equal(isOffensive({ name: 'x', symbol: 'N1GGA' }), true);
  assert.equal(isOffensive({ name: 'Retard Coin', symbol: 'RTD' }), true);
  assert.equal(isOffensive({ name: 'FAGGOT', symbol: 'F' }), true);
});

test('les noms ordinaires restent (pas de faux positifs sur des sous-chaînes)', () => {
  for (const [name, symbol] of [['Spice', 'SPICE'], ['Niger Delta', 'NGR'], ['Mojave The Tortoise', 'Mojave'], ['Fagus Tree', 'FAGUS'], ['Jimmy Rustles', 'JIMMY']]) {
    assert.equal(isOffensive({ name, symbol }), false, name);
  }
});
