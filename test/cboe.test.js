import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOcc, normaliseCboe, parityForward, CBOE_OPTS, fetchEquity, relayUrl } from '../docs/lib/cboe.js';
import { analyse } from '../docs/lib/analyse.js';
import { syntheticCboe, TRUE_F } from './helpers/synthetic-cboe.js';

test('OCC symbols parse; expiry is the 16:00 New York close (20:00 UTC in summer, 21:00 in winter)', () => {
  const w = parseOcc('SPY261218C00500000');
  assert.equal(w.K, 500); assert.equal(w.type, 'C'); assert.equal(w.label, '18DEC26');
  assert.equal(new Date(w.expiry).toISOString(), '2026-12-18T21:00:00.000Z');
  assert.equal(new Date(parseOcc('AAPL270618P00187500').expiry).toISOString(), '2027-06-18T20:00:00.000Z');
  assert.equal(parseOcc('AAPL270618P00187500').K, 187.5);
  assert.equal(parseOcc('SPXW261218C05000000').base, 'SPXW');
  assert.equal(parseOcc('BTC-31OCT26-87000-C'), null);
  assert.equal(parseOcc('SPY261318C00500000'), null);
});

test('payload without options is refused with a clear message', () => {
  assert.throws(() => normaliseCboe({ data: { options: [] } }), /no options/);
  assert.throws(() => normaliseCboe(null), /no options/);
});

test('put-call parity recovers the forward of a synthetic chain', () => {
  const { rows } = normaliseCboe(syntheticCboe());
  const exp = rows[0]._ins.expiry;
  const F = parityForward(rows.filter(r => r._ins.expiry === exp).map(s => ({ ins: s._ins, s })));
  assert.ok(Math.abs(F - TRUE_F) < 0.05, `F=${F}`);
});

test('full pipeline on a synthetic chain: IVs and fits recover the input smile', () => {
  const now = Date.UTC(2026, 11, 11, 15);
  const { rows: data } = normaliseCboe(syntheticCboe(now));
  const rows = analyse(data, now, CBOE_OPTS);
  const fitted = rows.filter(r => r.fit);
  assert.equal(fitted.length, 3);
  for (const r of fitted) {
    assert.ok(Math.abs(r.F - TRUE_F) < 0.05);
    assert.ok(r.fit.rmse < 0.002, `${r.label} rmse ${r.fit.rmse}`);
    assert.ok(r.markDiff < 0.002, `${r.label} gap to input vol ${r.markDiff}`);
  }
});

test('fetchEquity: validates the ticker, builds the relay URL, maps 429 and missing relay', async () => {
  await assert.rejects(fetchEquity('', 'SPY'), /not configured/);
  await assert.rejects(fetchEquity('https://r.example', 'SP Y;'), /not a ticker/);
  assert.equal(relayUrl('https://r.example/', '_SPX'), 'https://r.example/options/_SPX');
  const fake = status => async () => ({ ok: status === 200, status, headers: new Headers({ 'x-relay-cache': 'HIT' }), json: async () => syntheticCboe() });
  await assert.rejects(fetchEquity('https://r.example', 'spy', fake(429)), /rate limit/);
  const d = await fetchEquity('https://r.example', 'spy', fake(200));
  assert.equal(d.url, 'https://r.example/options/SPY');
  assert.equal(new Date(d.fetchedAtMs).toISOString(), '2026-12-11T15:00:00.000Z');
  assert.equal(d.cacheStatus, 'HIT');
});
