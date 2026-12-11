# volfit relay (equity options)

Cboe's free delayed option quotes do not send CORS headers, so a page on GitHub Pages cannot read them.
This folder is a ~90-line Cloudflare Worker that fetches them server-side and passes them through, with:

- **one upstream only**: `https://cdn.cboe.com/api/global/delayed_quotes/options/<TICKER>.json`, ticker checked against `^_?[A-Z]{1,6}$` (so it is not an open proxy);
- **edge caching**: each ticker is cached for `CACHE_SECONDS` (default 60 s), so many visitors cost one upstream call a minute per ticker;
- **rate limiting**: `RATE_PER_MINUTE` per client IP (default 30). The built-in limiter is in-memory per Worker instance (best effort); for a hard limit, enable Cloudflare's rate-limiting binding in `wrangler.toml`;
- **CORS** only for the origins listed in `ALLOWED_ORIGINS` (default `https://heykav.github.io`).

No API keys or secrets are needed. Nothing is stored except the short-lived cache.

## Deploy (owner, about 5 minutes)

1. Install Wrangler and log in: `npm install -g wrangler` then `wrangler login`.
2. From this folder: `wrangler deploy`. Wrangler prints the URL, e.g. `https://volfit-relay.<your-subdomain>.workers.dev`.
3. Check it: open `https://volfit-relay.<your-subdomain>.workers.dev/options/SPY` – you should see JSON with `data.options`.
4. Point the site at it:
   - `docs/config.js`: set `RELAY_URL` to the Worker URL (no trailing slash).
   - `docs/index.html`: add the same origin to `connect-src` in the Content-Security-Policy meta tag.
5. Commit and push; the Equity button appears on the page once `RELAY_URL` is set.

## Known risk, not yet verified

Cboe's CDN is behind Cloudflare bot protection. When this was built, a plain request from a developer machine
was redirected to `cdn-api.cboe.com` and then got a Cloudflare challenge page (HTTP 403), so the real payload could
not be checked. A request from a Worker may or may not be treated the same way. Step 3 above is the test: if it
returns `upstream HTTP 403`, Cboe is refusing automated access and a different data source (a licensed feed with a key,
kept as a Worker secret) is needed. Also check Cboe's terms of use for redistributing delayed data before making
the relay public.

## Test locally

`npm test` (from the repo root) runs `test/relay.test.js`, which exercises the Worker logic with a fake upstream.
`wrangler dev` runs it locally against the real upstream.
