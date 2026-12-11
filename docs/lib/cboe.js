// Equity options from Cboe's free delayed-quote JSON, fetched through the volfit relay
// (relay/worker.js), because Cboe sends no CORS headers and a browser page cannot read it directly.
// The rows are handed to the same buildSmiles/analyse pipeline as Deribit, through its opts hooks.
import { median } from './deribit.js';

export const SYMBOL_RE = /^_?[A-Z]{1,6}$/;

// US equity options stop trading at 16:00 New York time. US daylight saving runs from the second
// Sunday of March to the first Sunday of November, so 16:00 New York is 20:00 UTC in summer, 21:00 in winter.
function nySessionCloseUtc(y, mo, d) {
  const nthSunday = (month, n) => { const first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 7 * (n - 1); };
  const dstStart = Date.UTC(y, 2, nthSunday(2, 2)), dstEnd = Date.UTC(y, 10, nthSunday(10, 1));
  const day = Date.UTC(y, mo, d);
  return Date.UTC(y, mo, d, day >= dstStart && day < dstEnd ? 20 : 21, 0, 0);
}

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// OCC option symbol, e.g. "SPY261218C00500000" = SPY, 18 Dec 2026, call, strike 500.000.
export function parseOcc(name) {
  const m = /^([A-Z]{1,6}\d?)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(String(name || '').trim());
  if (!m) return null;
  const y = 2000 + Number(m[2]), mo = Number(m[3]) - 1, d = Number(m[4]);
  if (mo < 0 || mo > 11 || d < 1 || d > 31) return null;
  return { base: m[1], expiry: nySessionCloseUtc(y, mo, d), label: `${d}${MON[mo]}${m[2]}`, K: Number(m[6]) / 1000, type: m[5] };
}

// Turn the Cboe payload into rows the shared pipeline understands. Prices stay in USD.
// Cboe's own "iv" field is carried as mark_iv (in percent) so the "vs reference" column compares against it.
export function normaliseCboe(payload) {
  const d = payload && payload.data;
  if (!d || !Array.isArray(d.options) || !d.options.length) throw new Error('relay returned no options');
  const spot = Number(d.current_price ?? d.close ?? d.prev_day_close);
  const rows = [];
  for (const o of d.options) {
    const ins = parseOcc(o.option);
    if (!ins) continue;
    rows.push({
      instrument_name: o.option, _ins: ins,
      bid_price: Number(o.bid), ask_price: Number(o.ask),
      mark_iv: Number(o.iv) > 0 ? 100 * Number(o.iv) : 0, open_interest: Number(o.open_interest) || 0,
      spot,
    });
  }
  if (!rows.length) throw new Error('relay returned no parseable option symbols');
  return { rows, spot, symbol: d.symbol, timestamp: payload.timestamp };
}

// Forward from put-call parity, C - P = D (F - K). Without a rate input we take D = 1, so
// F = K + C - P at the strikes where calls and puts are closest in price (nearest the money,
// where the D error is smallest). Median of the three best strikes. Falls back to spot.
export function parityForward(rows) {
  const byK = new Map();
  for (const { ins, s } of rows) {
    if (!(s.bid_price > 0) || !(s.ask_price > 0)) continue;
    const e = byK.get(ins.K) || {};
    e[ins.type] = 0.5 * (s.bid_price + s.ask_price);
    byK.set(ins.K, e);
  }
  const pairs = [...byK].filter(([, e]) => e.C !== undefined && e.P !== undefined)
    .map(([K, e]) => ({ K, diff: e.C - e.P })).sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff)).slice(0, 3);
  if (pairs.length) return median(pairs.map(p => p.K + p.diff));
  const spot = rows.find(r => r.s.spot > 0)?.s.spot;
  return spot > 0 ? spot : NaN;
}

export const CBOE_OPTS = { parse: s => s._ins, forward: parityForward, toUsd: px => px };

export function relayUrl(relay, symbol) {
  return `${String(relay).replace(/\/+$/, '')}/options/${encodeURIComponent(symbol)}`;
}

export async function fetchEquity(relay, symbol, fetchImpl = fetch) {
  if (!relay) throw new Error('equity relay is not configured');
  const sym = String(symbol || '').toUpperCase().trim();
  if (!SYMBOL_RE.test(sym)) throw new Error(`"${symbol}" is not a ticker (letters only, up to 6, optional leading _ for indices)`);
  const url = relayUrl(relay, sym);
  const res = await fetchImpl(url, { cache: 'no-store' });
  if (res.status === 429) throw new Error('relay rate limit reached, try again in a minute');
  if (!res.ok) throw new Error(`relay HTTP ${res.status}`);
  const payload = await res.json();
  const n = normaliseCboe(payload);
  const ts = Date.parse(String(n.timestamp || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(n.timestamp || '') ? '' : 'Z'));
  return {
    result: n.rows, url, live: true, symbol: n.symbol || sym, spot: n.spot,
    // Cboe's timestamp is the quote time; if it is missing or unparseable we fall back to the relay's Date header.
    fetchedAtMs: Number.isFinite(ts) ? ts : Date.parse(res.headers.get('date')) || Date.now(),
    cacheStatus: res.headers.get('x-relay-cache') || null,
  };
}
