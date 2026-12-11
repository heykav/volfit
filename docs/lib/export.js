// CSV export of the fitted surface. One row per (expiry, log-moneyness) grid point, only over the
// strike range each expiry actually quotes (no extrapolation), with the SVI parameters repeated per row
// so every line stands on its own in a spreadsheet.
import { sviW } from './svi.js';

const HEADER = ['source', 'underlying', 'data_time_utc', 'expiry', 'expiry_utc', 'days', 'T_years', 'forward',
  'k_ln_K_over_F', 'strike', 'total_variance', 'iv_fit', 'svi_a', 'svi_b', 'svi_rho', 'svi_m', 'svi_sigma',
  'rmse_vol', 'butterfly_ok', 'wing_ok', 'calendar_ok'];

const cell = v => {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(+v.toPrecision(10)) : '') : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function surfaceCsv(rows, meta, step = 0.01) {
  const lines = [HEADER.join(',')];
  const time = new Date(meta.fetchedAtMs).toISOString();
  for (const r of rows) {
    if (!r.fit) continue;
    const p = r.fit.params;
    const n = Math.max(1, Math.round((r.kmax - r.kmin) / step));
    for (let i = 0; i <= n; i++) {
      const k = r.kmin + (r.kmax - r.kmin) * i / n;
      const w = sviW(p, k);
      lines.push([meta.source, meta.underlying, time, r.label, new Date(r.expiry).toISOString(), r.days, r.T, r.F,
        k, r.F * Math.exp(k), w, Math.sqrt(w / r.T), p.a, p.b, p.rho, p.m, p.s, r.fit.rmse,
        r.bf.ok, r.lee, r.cal === undefined || r.cal === null ? '' : r.cal.ok].map(cell).join(','));
    }
  }
  return lines.join('\r\n') + '\r\n';
}

export function csvFilename(meta) {
  const t = new Date(meta.fetchedAtMs).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `volfit-${String(meta.underlying).replace(/[^A-Za-z0-9]/g, '')}-${t}Z.csv`;
}
