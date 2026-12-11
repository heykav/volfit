import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handle, _resetLimiter, upstreamUrl } from '../relay/worker.js';

const env = { ALLOWED_ORIGINS: 'https://heykav.github.io', CACHE_SECONDS: '60', RATE_PER_MINUTE: '3' };
const chain = JSON.stringify({ timestamp: 't', data: { symbol: 'SPY', options: [{ option: 'SPY261218C00500000' }] } });
function memCache() { const m = new Map(); return { match: async k => (m.has(k.url) ? new Response(m.get(k.url)) : undefined), put: async (k, r) => { m.set(k.url, await r.text()); } }; }
const req = (path, ip = '1.1.1.1', origin = 'https://heykav.github.io') => new Request('https://relay.test' + path, { headers: { origin, 'cf-connecting-ip': ip } });
beforeEach(() => _resetLimiter());

test('relay: valid ticker is fetched once, then served from cache, with CORS for the allowed origin', async () => {
  const calls = [];
  const deps = { cache: memCache(), fetch: async u => { calls.push(u); return new Response(chain, { status: 200 }); } };
  const a = await handle(req('/options/spy'), env, deps);
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('access-control-allow-origin'), 'https://heykav.github.io');
  assert.equal(a.headers.get('x-relay-cache'), 'MISS');
  const b = await handle(req('/options/SPY', '2.2.2.2'), env, deps);
  assert.equal(b.headers.get('x-relay-cache'), 'HIT');
  assert.equal(JSON.parse(await b.text()).data.symbol, 'SPY');
  assert.deepEqual(calls, [upstreamUrl('SPY')]);
});

test('relay: not an open proxy (bad tickers and other paths refused, only the Cboe URL is ever fetched)', async () => {
  const deps = { cache: null, fetch: async () => { throw new Error('must not fetch'); } };
  for (const p of ['/options/..%2Fetc', '/options/https:%2F%2Fevil', '/options/TOOLONGX', '/x', '/options/A/B']) {
    const r = await handle(req(p), env, deps);
    assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`);
  }
  assert.equal((await handle(new Request('https://relay.test/options/SPY', { method: 'POST' }), env, deps)).status, 405);
});

test('relay: other origins get no CORS header; preflight answers 204', async () => {
  const deps = { cache: null, fetch: async () => new Response(chain) };
  const r = await handle(req('/options/SPY', '3.3.3.3', 'https://evil.example'), env, deps);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  const o = await handle(new Request('https://relay.test/options/SPY', { method: 'OPTIONS', headers: { origin: 'https://heykav.github.io' } }), env, deps);
  assert.equal(o.status, 204);
});

test('relay: per-IP rate limit returns 429 with retry-after; binding is used when present', async () => {
  const deps = { cache: null, fetch: async () => new Response(chain) };
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await handle(req('/options/SPY', '9.9.9.9'), env, deps)).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
  const r = await handle(req('/options/SPY', '9.9.9.9'), { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } }, deps);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '60');
});

test('relay: upstream errors and non-chain bodies become 502/404, never passed through', async () => {
  const mk = (body, status) => ({ cache: null, fetch: async () => new Response(body, { status }) });
  assert.equal((await handle(req('/options/SPY', '4.1.1.1'), env, mk('<html>challenge</html>', 403))).status, 502);
  assert.equal((await handle(req('/options/SPY', '4.1.1.2'), env, mk('<html>ok</html>', 200))).status, 502);
  assert.equal((await handle(req('/options/ZZZZ', '4.1.1.3'), env, mk('nope', 404))).status, 404);
  assert.equal((await handle(req('/options/SPY', '4.1.1.4'), env, { cache: null, fetch: async () => { throw new Error('down'); } })).status, 502);
});
