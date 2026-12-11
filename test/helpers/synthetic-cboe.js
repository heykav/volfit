// SYNTHETIC test input, not market data: a Cboe-shaped option chain priced with Black-76 from a known
// SVI smile, so tests can check that parsing + forward + IV + fit recover what went in.
// (No real Cboe payload is stored: Cboe's CDN refused automated requests when this was written.)
import { black76 } from '../../docs/lib/bs.js';
import { sviW } from '../../docs/lib/svi.js';

export const TRUE_F = 600;
export const TRUE_SVI = { a: 0.004, b: 0.08, rho: -0.6, m: 0.02, s: 0.12 };
const pad = n => String(Math.round(n * 1000)).padStart(8, '0');

export function syntheticCboe(nowMs = Date.UTC(2026, 11, 11, 15)) {
  const options = [];
  const expiries = [[2027, 0, 15], [2027, 1, 19], [2027, 2, 19]];
  for (const [y, mo, d] of expiries) {
    const exp = Date.UTC(y, mo, d, 21);
    const T = (exp - nowMs) / (365 * 86400e3);
    const ymd = `${String(y).slice(2)}${String(mo + 1).padStart(2, '0')}${String(d).padStart(2, '0')}`;
    for (let K = 480; K <= 720; K += 10) {
      const k = Math.log(K / TRUE_F);
      const p = { ...TRUE_SVI, a: TRUE_SVI.a * T * 12, b: TRUE_SVI.b * Math.sqrt(T) };
      const vol = Math.sqrt(sviW(p, k) / T);
      for (const type of ['C', 'P']) {
        const mid = black76(TRUE_F, K, T, vol, type);
        if (mid < 0.05) continue;
        options.push({ option: `SPY${ymd}${type}${pad(K)}`, bid: +(mid * 0.99).toFixed(4), ask: +(mid * 1.01).toFixed(4), iv: vol, open_interest: 100 });
      }
    }
  }
  return { timestamp: '2026-12-11 15:00:00', data: { symbol: 'SPY', current_price: 599.5, options } };
}
