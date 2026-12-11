import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyse } from '../docs/lib/analyse.js';
import { surfaceCsv, csvFilename } from '../docs/lib/export.js';

const snap = JSON.parse(readFileSync(new URL('../docs/data/btc.json', import.meta.url)));
const rows = analyse(snap.result, snap.meta.fetchedAtMs);
const meta = { source: 'Deribit', underlying: 'BTC', fetchedAtMs: snap.meta.fetchedAtMs };

test('CSV: header, one block per fitted expiry, values agree with the fit, no extrapolation', () => {
  const csv = surfaceCsv(rows, meta);
  const lines = csv.trim().split('\r\n');
  const head = lines[0].split(',');
  assert.deepEqual(head.slice(0, 4), ['source', 'underlying', 'data_time_utc', 'expiry']);
  const recs = lines.slice(1).map(l => Object.fromEntries(l.split(',').map((v, i) => [head[i], v])));
  const fitted = rows.filter(r => r.fit);
  assert.deepEqual([...new Set(recs.map(r => r.expiry))], fitted.map(r => r.label));
  for (const r of fitted) {
    const mine = recs.filter(x => x.expiry === r.label).map(x => ({ k: +x.k_ln_K_over_F, iv: +x.iv_fit, K: +x.strike }));
    assert.ok(Math.abs(mine[0].k - r.kmin) < 1e-9 && Math.abs(mine.at(-1).k - r.kmax) < 1e-9, 'grid spans exactly the quoted range');
    const atm = mine.reduce((b, x) => (Math.abs(x.k) < Math.abs(b.k) ? x : b));
    if (Math.abs(atm.k) < 0.006) assert.ok(Math.abs(atm.iv - r.atm) < 0.01);
    for (const x of mine) assert.ok(Math.abs(x.K - r.F * Math.exp(x.k)) / x.K < 1e-8);
  }
  assert.equal(csv.split('\r\n').filter(Boolean).every(l => l.split(',').length === head.length), true, 'no ragged rows');
});

test('CSV escapes commas and quotes; filename is safe', () => {
  const csv = surfaceCsv(rows.slice(0, 40), { ...meta, source: 'a,"b"' });
  assert.match(csv.split('\r\n')[1], /^"a,""b""",/);
  assert.match(csvFilename({ ...meta, underlying: '_SPX' }), /^volfit-SPX-\d{8}-\d{4}Z\.csv$/);
});
