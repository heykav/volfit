# volfit

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/card-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/card-light.svg">
  <img src="docs/img/card-dark.svg" width="640" alt="volfit card in a terminal window">
</picture>
</p>

<p align="center">
  <a href="https://heykav.github.io/volfit/"><img src="https://img.shields.io/badge/Open%20the%20live%20demo-volfit-00FF66?style=for-the-badge&labelColor=0d0e0c" alt="Open the live volfit demo"></a>
  &nbsp;&nbsp;
  <a href="#run-the-tests"><img src="https://img.shields.io/badge/Run%20locally-Run%20the%20tests-161715?style=for-the-badge&labelColor=0d0e0c" alt="Run volfit locally"></a>
  &nbsp;&nbsp;
  <a href="https://github.com/heykav/volfit/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-view-161715?style=for-the-badge&labelColor=0d0e0c" alt="View the license"></a>
  &nbsp;&nbsp;
  <a href="https://github.com/heykav"><img src="https://img.shields.io/badge/More%20by-heykav-161715?style=for-the-badge&labelColor=0d0e0c" alt="More projects by heykav"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/showreel.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/showreel-light.svg">
  <img src="docs/img/showreel.svg" width="100%" alt="An animated terminal that walks through volfit's pipeline stage by stage, beside an animated sketch of what it does. Decorative, not output.">
</picture>



**Live demo: https://heykav.github.io/volfit/**

A no-install browser tool that pulls the public Deribit BTC or ETH option book, inverts an implied vol from every usable quote, fits a raw SVI smile per expiry, tests each fit for butterfly and calendar arbitrage, and draws the 3D surface. No server or API key for crypto: nothing leaves your browser except the request to Deribit. Equity options (optional) go through a small relay the owner deploys; see below.

![volfit running on live Deribit BTC options](docs/img/review/after-above-the-fold-1440x900.png)

*Real screenshot of the running app on a live Deribit BTC book (1440x900, above the fold). Every figure comes from that fetch. Full-page desktop and mobile shots are in `docs/img/review/`, with the previous design for comparison.*

## What it does

1. Fetches `get_book_summary_by_currency` from Deribit's public API (CORS-enabled, no key).
2. Keeps out-of-the-money options with a two-sided market (and ask <= 3x bid), takes the bid/ask mid, converts coin to USD with Deribit's underlying price.
3. Inverts a Black-76 implied vol on the per-expiry forward Deribit reports (so no interest-rate input).
4. Fits raw SVI, `w(k) = a + b(rho(k-m) + sqrt((k-m)^2 + s^2))`, per expiry. Outer search over `(m, s)`, inner constrained least squares for the rest (the Zeliade split), with bounds on the kink location and width and on Lee's wing bound `b(1+|rho|) <= 4`.
5. Reports per expiry: quote count, ATM IV, **fit RMSE and max error in vol points**, gap to Deribit's own `mark_iv`, Gatheral's butterfly density minimum `g(k)`, the Lee wing check, and a calendar check against the previous expiry.

Every number on the page is traceable: the provenance block shows the exact request URL, the server timestamp, instrument counts and the method. If Deribit cannot be reached, the app switches to a stored snapshot and says so in an amber banner with the snapshot time. You can also force the snapshot.

## Equity options (through a small relay)

Cboe's free delayed-quote JSON returns no CORS headers, so a GitHub Pages page cannot read it directly.
`relay/` holds a small Cloudflare Worker that fetches it server-side for one validated ticker, caches each ticker
for 60 s and rate-limits per IP. Once the owner deploys it and sets `RELAY_URL` in `docs/config.js`
(plus the relay origin in the page's `connect-src`), an **Equity** button appears with a ticker box (SPY, QQQ, AAPL, `_SPX`...).
Until then the button is hidden and nothing changes. Deployment steps and a known risk (Cboe's CDN may refuse automated
requests) are in [`relay/README.md`](relay/README.md).

For equities the pipeline is the same, with two differences, both shown on the page:
- the forward per expiry comes from put-call parity at the three strikes where call and put mids are closest, with no rate input;
- prices are not discounted, so IVs carry an error of roughly `r x T` relative to a rate-aware model.

There is no stored equity snapshot (none could be fetched honestly), so a relay failure shows an error rather than old data.

## CSV export

The **CSV** button downloads the fitted surface: one row per expiry and log-moneyness step of 0.01, only over the strikes each
expiry actually quotes (no extrapolation), with strike, total variance, fitted IV, the SVI parameters, RMSE and the
butterfly, wing and calendar results on every row.

## Local volatility (Dupire)

The smile chart has a dashed **local vol (Dupire)** line (click its legend entry to show it), computed from the fitted SVI slices
with Gatheral's formula in total variance: the k-derivatives come from the selected slice's fit in closed form, and dw/dT is a
finite difference to the next fitted expiry at the same log-moneyness. Where the two fits disagree in a way that implies
arbitrage (variance falling with maturity, or a negative density), local vol does not exist; those points are left as gaps and
counted under the chart. It is a read-out of these fits, not a calibrated local-vol model.

## SVI parameter history

Each live load records every fitted expiry's SVI parameters, ATM vol and RMSE **in your browser only** (localStorage, capped
at 400 records per underlying; nothing is sent anywhere; snapshots are not recorded). The readout panel shows the latest fits of
the selected expiry so you can watch skew (rho), wing slope (b) and the level move between visits. A button clears it.

## Phone view

Below 640 px wide (or with WebGL off) the surface section opens on a flat **2D smiles** chart: every expiry's fitted smile on one
plot, the selected one highlighted; tap a curve to select it. The 3D/2D toggle switches at any width.

## Run the tests

```bash
npm install
npm test
```

Needs Node 18 or newer and Google Chrome (the browser tests drive it through `playwright-core`; no browser download). The maths tests need nothing else. The tests cover:

- normal CDF against tabulated values;
- ATM Black-76 against a hand calculation (F=K=100, T=1, vol 20% gives 7.9656);
- put-call parity `C - P = F - K` across strikes, vols and tenors;
- implied-vol round trips and refusal of prices outside no-arbitrage bounds;
- SVI value at the kink by hand, and the butterfly density against a finite-difference version;
- a known-bad raw SVI parameter set (the Gatheral and Jacquier example) is flagged, benign ones pass;
- calendar check and Lee wing check;
- fit recovery of synthetic SVI parameters;
- Cboe parsing, expiry times, put-call-parity forward, and a full fit on a synthetic Black-76 chain (labelled as synthetic test input);
- CSV export against the fits on the real BTC snapshot;
- relay: caching, CORS allow-list, per-IP rate limit, refusal of anything but a ticker, upstream errors;
- on the stored real snapshots: our mid-based IV agrees with Deribit's `mark_iv` (median gap under 1 vol point per expiry), and every fitted expiry has RMSE under 1.5 vol points, passes the butterfly scan and stays inside Lee's bound.

Browser tests (real Chrome, Deribit answered from the stored real book so they are deterministic) cover the loading skeleton, the snapshot fallback banner, count-up and surface-build animation, expiry scrubber and chips, 3D drag and double-click reset, reduced-motion behaviour, no layout shift on load, and no horizontal overflow, above-the-fold headline and tap-target size at 375, 768 and 1440 px. A design test checks WCAG AA contrast for the colour tokens and that the stylesheet uses only tokens.

CI runs `npm ci && npm test` on every push and pull request, with read-only permissions.

## Layout

```
docs/            the GitHub Pages site (index.html, app.js, styles.css)
docs/lib/        bs.js (Black-76, IV solver), svi.js (fit and checks), deribit.js (parsing), cboe.js (equity via relay),
                 export.js (CSV), analyse.js, summary.js (plain-words headline), motion.js (animation helpers)
docs/data/       stored snapshots used as fallback
relay/           Cloudflare Worker that relays Cboe equity quotes (deploy steps in relay/README.md)
scripts/         snapshot.mjs refreshes the snapshots; shoot.mjs takes full-page screenshots; og.html is the social preview source
test/            node:test suites (maths, real-data, design, browser)
```

Refresh the fallback snapshots with `npm run snapshot`.

## Limits

- Data is Deribit's public option book at the moment you load the page. It is quotes, not trades, and can be stale or thin in the wings. Near-dated expiries (under 2 days) are not fitted.
- This is crypto, not equity, index or rates data. It is not a Cboe or exchange-listed equity chain.
- The SVI fit is a least-squares fit with bounds. It is not a global arbitrage-free calibration. The butterfly and calendar checks report what holds on the fitted curve over the quoted strike range (plus a small margin), and say nothing about strikes beyond it. Calendar checks compare adjacent expiries only where both have quotes.
- Display rule: expiries under 7 days to expiry (`SURFACE_MIN_DAYS` in `docs/lib/analyse.js`) are fitted, checked and listed in the diagnostics table, but not drawn on the 3D sheet or the term line. They are quoted over a narrow strike window (about -0.13 to +0.07 log-moneyness on the snapshot) with a very steep smile, so the front edge of the sheet was a few wing quotes. Fits whose SVI width hits its allowed bound are flagged in the table.
- Animation is for orientation only. Frame rate was measured in headless Chrome with a software renderer, so it says nothing about a real GPU.
- The 3D view is clipped to `|ln(K/F)| <= 0.5` for readability, and uses the expiry index on its depth axis, not calendar time.
- The Deribit `mark_iv` comparison is a sanity check on my inversion, not a claim that either is the true vol.
- Nothing here is trading advice or a price you can trade at.

## Data terms

Quotes come from Deribit's public, unauthenticated market-data endpoint, called from your own browser at page load. See [Deribit's API documentation](https://docs.deribit.com/) for its terms and rate limits. The app does not store or redistribute live data; the stored snapshots are small samples kept only so the page still works offline from the source.

## Licence

MIT. See [LICENSE](LICENSE).

## More from heykav

Other things I have built, in the same spirit: each README says what the code does not do.

<p align="center">
<a href="https://github.com/heykav/vanna"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/vanna.svg"><source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/vanna-light.svg"><img src="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/vanna.svg" width="49%" alt="vanna"></picture></a>
<a href="https://github.com/heykav/quantdeck"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/quantdeck.svg"><source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/quantdeck-light.svg"><img src="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/quantdeck.svg" width="49%" alt="quantdeck"></picture></a>
<a href="https://github.com/heykav/microprice-rust"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/microprice-rust.svg"><source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/microprice-rust-light.svg"><img src="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/microprice-rust.svg" width="49%" alt="microprice-rust"></picture></a>
<a href="https://github.com/heykav/pe-financial-calculator"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/pe-financial-calculator.svg"><source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/pe-financial-calculator-light.svg"><img src="https://raw.githubusercontent.com/heykav/heykav/main/assets/cards/pe-financial-calculator.svg" width="49%" alt="Rivet"></picture></a>
</p>

<p align="center"><a href="https://github.com/heykav">github.com/heykav</a> · <a href="https://krishnaanubhav.com">krishnaanubhav.com</a> · <a href="https://krishnaanubhav.com/newsletter/">Newsletter</a></p>
