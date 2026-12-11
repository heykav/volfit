// SVI parameter history, kept in this browser only. Each live load appends one record per fitted expiry,
// so you can watch a given expiry's fit (level a, slope b, skew rho, shift m, width sigma, ATM vol, RMSE)
// change across your visits. Nothing is sent anywhere. Snapshots are not recorded (they would repeat).
export const KEY = 'volfit.sviHistory.v1';
export const MAX_PER_UNDERLYING = 400;

export function load(storage) {
  try { const j = JSON.parse(storage.getItem(KEY) || '{}'); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}

export function record(store, underlying, fetchedAtMs, rows) {
  const list = store[underlying] || [];
  if (list.some(e => e.t === fetchedAtMs)) return store; // same book loaded twice
  for (const r of rows) {
    if (!r.fit) continue;
    const p = r.fit.params;
    list.push({ t: fetchedAtMs, e: r.label, x: r.expiry, a: p.a, b: p.b, rho: p.rho, m: p.m, s: p.s, atm: r.atm, rmse: r.fit.rmse });
  }
  store[underlying] = list.slice(-MAX_PER_UNDERLYING);
  return store;
}

export function save(storage, store) {
  try { storage.setItem(KEY, JSON.stringify(store)); return true; } catch { return false; }
}

export function series(store, underlying, label) {
  return (store[underlying] || []).filter(e => e.e === label).sort((p, q) => p.t - q.t);
}
