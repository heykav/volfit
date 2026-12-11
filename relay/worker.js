// volfit relay: a tiny Cloudflare Worker that fetches Cboe's free delayed option quotes server-side
// and returns them with CORS headers, so the volfit page on GitHub Pages can read them.
// It only ever calls one upstream URL pattern, for one validated ticker. No keys, no user data.
//
//   GET /options/SPY   -> Cboe delayed quotes for SPY (JSON, passed through unchanged)
//   GET /health        -> "ok"
//
// Settings (wrangler.toml [vars]):
//   ALLOWED_ORIGINS  comma-separated origins allowed to read responses (CORS). Required.
//   CACHE_SECONDS    how long a symbol's response is cached at the edge (default 60).
//   RATE_PER_MINUTE  requests per minute per client IP for the in-memory fallback limiter (default 30).
// Optional binding RATE_LIMITER (Cloudflare Workers rate limiting) replaces the fallback limiter.

export const SYMBOL_RE = /^_?[A-Z]{1,6}$/;
export const upstreamUrl = sym => `https://cdn.cboe.com/api/global/delayed_quotes/options/${sym}.json`;

const hits = new Map(); // ip -> { start, n }; per isolate, best effort
export function memoryLimit(ip, perMinute, now = Date.now()) {
  const h = hits.get(ip);
  if (!h || now - h.start >= 60000) { hits.set(ip, { start: now, n: 1 }); if (hits.size > 5000) hits.clear(); return true; }
  h.n += 1;
  return h.n <= perMinute;
}
export const _resetLimiter = () => hits.clear();

function cors(origin, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return ok ? { 'access-control-allow-origin': origin, vary: 'Origin', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' } : { vary: 'Origin' };
}

const json = (status, body, headers) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export async function handle(req, env = {}, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const cache = deps.cache === undefined ? (typeof caches !== 'undefined' ? caches.default : null) : deps.cache;
  const url = new URL(req.url);
  const h = cors(req.headers.get('origin'), env);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'GET') return json(405, { error: 'GET only' }, h);
  if (url.pathname === '/health') return new Response('ok', { headers: h });
  const m = /^\/options\/([^/]+)$/.exec(url.pathname);
  if (!m) return json(404, { error: 'use /options/<TICKER>' }, h);
  const sym = decodeURIComponent(m[1]).toUpperCase();
  if (!SYMBOL_RE.test(sym)) return json(400, { error: 'bad ticker' }, h);

  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const allowed = env.RATE_LIMITER ? (await env.RATE_LIMITER.limit({ key: ip })).success : memoryLimit(ip, Number(env.RATE_PER_MINUTE) || 30);
  if (!allowed) return json(429, { error: 'rate limit' }, { ...h, 'retry-after': '60' });

  const ttl = Number(env.CACHE_SECONDS) || 60;
  const key = new Request(`https://volfit-relay.cache/options/${sym}`);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return new Response(hit.body, { status: 200, headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}`, 'x-relay-cache': 'HIT', ...h } });
  }
  let up;
  try {
    up = await fetchImpl(upstreamUrl(sym), { headers: { accept: 'application/json', 'user-agent': 'volfit-relay' }, redirect: 'follow' });
  } catch {
    return json(502, { error: 'upstream unreachable' }, h);
  }
  if (up.status === 404) return json(404, { error: 'unknown ticker' }, h);
  if (!up.ok) return json(502, { error: `upstream HTTP ${up.status}` }, h);
  const body = await up.text();
  try { const j = JSON.parse(body); if (!j || !j.data || !Array.isArray(j.data.options)) throw 0; } catch { return json(502, { error: 'upstream sent something that is not an option chain' }, h); }
  if (cache) {
    const put = cache.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } }));
    if (deps.ctx?.waitUntil) deps.ctx.waitUntil(put); else await put;
  }
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}`, 'x-relay-cache': 'MISS', ...h } });
}

export default { fetch: (req, env, ctx) => handle(req, env, { ctx }) };
