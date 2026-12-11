import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dupire, localVolSlice } from '../docs/lib/localvol.js';
import { sviDeriv } from '../docs/lib/svi.js';
import { analyse } from '../docs/lib/analyse.js';

test('flat implied vol gives the same local vol everywhere', () => {
  const s = 0.4, T = 0.5, w = s * s * T;
  for (const k of [-0.3, 0, 0.2]) assert.ok(Math.abs(dupire(k, w, 0, 0, s * s) - s) < 1e-12);
});

test('time-scaled SVI, w(k,T) = T f(k): matches an independent finite-difference Dupire', () => {
  const f = { a: 0.02, b: 0.1, rho: -0.4, m: 0.05, s: 0.2 };
  const slice = T => ({ a: f.a * T, b: f.b * T, rho: f.rho, m: f.m, s: f.s });
  const rows = [0.25, 0.5].map((T, i) => ({ label: 'e' + i, T, kmin: -0.4, kmax: 0.4, fit: { params: slice(T) } }));
  const out = localVolSlice(rows, 0, 9);
  for (let q = 0; q < out.ks.length; q++) {
    const k = out.ks[q], T = 0.25, h = 1e-4;
    const W = (kk, TT) => TT * (f.a + f.b * (f.rho * (kk - f.m) + Math.sqrt((kk - f.m) ** 2 + f.s ** 2)));
    const w = W(k, T), w1 = (W(k + h, T) - W(k - h, T)) / (2 * h), w2 = (W(k + h, T) - 2 * w + W(k - h, T)) / (h * h);
    const den = 1 - k * w1 / w + 0.25 * (-0.25 - 1 / w + k * k / (w * w)) * w1 * w1 + 0.5 * w2;
    const ref = Math.sqrt(W(k, T) / T / den);
    assert.ok(Math.abs(out.lv[q] - ref) < 1e-5, `k=${k}: ${out.lv[q]} vs ${ref}`);
  }
  assert.equal(out.nulls, 0);
});

test('calendar arbitrage (variance falling with T) gives no local vol, counted as gaps', () => {
  const p = T => ({ a: 0.04 / T, b: 0.01, rho: 0, m: 0, s: 0.2 });
  const rows = [0.25, 0.5].map((T, i) => ({ label: 'e' + i, T, kmin: -0.2, kmax: 0.2, fit: { params: p(T) } }));
  const out = localVolSlice(rows, 0, 5);
  assert.equal(out.nulls, 5);
  assert.ok(out.lv.every(v => v === null));
  void sviDeriv;
});

test('on the real BTC snapshot local vol exists on most of each slice and is a sane size', () => {
  const snap = JSON.parse(readFileSync(new URL('../docs/data/btc.json', import.meta.url)));
  const f = analyse(snap.result, snap.meta.fetchedAtMs).filter(r => r.fit && r.days >= 7);
  for (let i = 0; i < f.length; i++) {
    const o = localVolSlice(f, i);
    if (!o.ks.length) continue;
    const ok = o.lv.filter(v => v !== null);
    assert.ok(ok.length >= 0.5 * o.ks.length, `${f[i].label}: ${o.nulls} gaps of ${o.ks.length}`);
    assert.ok(ok.every(v => v > 0.05 && v < 5), f[i].label);
  }
});
