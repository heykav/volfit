import test from 'node:test';
import assert from 'node:assert/strict';
import { load, record, save, series, KEY, MAX_PER_UNDERLYING } from '../docs/lib/history.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const row = (label, atm) => ({ label, expiry: 1, atm, fit: { rmse: 0.001, params: { a: 0.01, b: 0.1, rho: -0.3, m: 0, s: 0.1 } } });

test('records one entry per fitted expiry, skips unfitted, ignores a repeated book', () => {
  let s = {};
  s = record(s, 'BTC', 1000, [row('A', 0.5), row('B', 0.6), { label: 'C', fit: null }]);
  s = record(s, 'BTC', 1000, [row('A', 0.9)]);
  s = record(s, 'BTC', 2000, [row('A', 0.55)]);
  assert.deepEqual(series(s, 'BTC', 'A').map(e => e.atm), [0.5, 0.55]);
  assert.equal(series(s, 'BTC', 'C').length, 0);
  assert.equal(series(s, 'ETH', 'A').length, 0);
});

test('round-trips through storage, survives garbage and caps its size', () => {
  const st = mem();
  let s = {};
  for (let t = 0; t < MAX_PER_UNDERLYING + 50; t++) s = record(s, 'BTC', t, [row('A', 0.5)]);
  assert.equal(save(st, s), true);
  assert.equal(load(st).BTC.length, MAX_PER_UNDERLYING);
  st.setItem(KEY, '{not json');
  assert.deepEqual(load(st), {});
  assert.equal(save({ setItem: () => { throw new Error('quota'); } }, s), false);
});
