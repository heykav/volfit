// Dupire local volatility read off the fitted SVI slices (Gatheral, "The Volatility Surface", eq. 1.10):
//   sigma_loc^2(k, T) = (dw/dT) / (1 - (k/w) w' + (1/4)(-1/4 - 1/w + k^2/w^2) w'^2 + (1/2) w'')
// with w(k, T) total implied variance at log-moneyness k = ln(K/F_T). The k-derivatives come from the
// selected slice's SVI fit in closed form; dw/dT is a finite difference in T to the neighbouring fitted slice
// at the same k (forward difference, or backward for the last slice). Where dw/dT <= 0 (calendar arbitrage)
// or the denominator <= 0 (butterfly arbitrage), local vol does not exist and the point is returned as null.
import { sviDeriv, sviW } from './svi.js';

export function dupire(k, w, w1, w2, wT) {
  if (!(w > 0)) return null;
  const den = 1 - (k / w) * w1 + 0.25 * (-0.25 - 1 / w + (k * k) / (w * w)) * w1 * w1 + 0.5 * w2;
  if (!(wT > 0) || !(den > 0)) return null;
  return Math.sqrt(wT / den);
}

// rows: fitted expiries in maturity order (each with T, fit.params, kmin, kmax). i: index into rows.
export function localVolSlice(rows, i, n = 81) {
  const r = rows[i];
  const j = i + 1 < rows.length ? i + 1 : i - 1;
  if (j < 0) return { ks: [], lv: [], nulls: 0, neighbour: null };
  const nb = rows[j];
  const lo = Math.max(r.kmin, nb.kmin), hi = Math.min(r.kmax, nb.kmax);
  if (!(hi > lo)) return { ks: [], lv: [], nulls: 0, neighbour: nb.label };
  const ks = [], lv = [];
  let nulls = 0;
  for (let q = 0; q < n; q++) {
    const k = lo + (hi - lo) * q / (n - 1);
    const d = sviDeriv(r.fit.params, k);
    const wT = (sviW(nb.fit.params, k) - d.w) / (nb.T - r.T);
    const v = dupire(k, d.w, d.w1, d.w2, wT);
    if (v === null) nulls++;
    ks.push(k); lv.push(v);
  }
  return { ks, lv, nulls, neighbour: nb.label };
}
