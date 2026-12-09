# Verified Market Brief

**Long Tail Hackathon (Superteam Earn × CoinGecko) — Analytics / Data & Media track**
**Deadline: Dec 15, 2026, 23:59 UTC · Solo entry by Whisper**

Track: Analytics / Data & Media

## What it is

A newsroom tool for crypto creators and media accounts. Pick a Solana-ecosystem
token (or any coin, via live search) and it generates a **publish-ready market
update where every single number is pulled live from the CoinGecko public API
and cited inline** — value + fetch timestamp + the exact API endpoint it came
from. A creator can post market content that is provably accurate, and anyone
reading it can re-check the figure at the source.

It also includes a **Claim Check** strip: paste a sentence containing a stat
("BONK is up 40% this week") *before* you post it, and the tool verifies or
flags it against live CoinGecko data. Wrong numbers get caught by the tool,
not by your audience.

**Core rule of the product: real data only.** If the API is down or
rate-limited, the page says so in plain language. It never substitutes
estimates, stale silent caches, or invented figures.

## Features

1. **Token brief** — price, 24h % change, 7d % change, market cap, 24h volume,
   circulating supply, all-time high, market-cap rank — rendered as a clean,
   screenshot-friendly brief card. Every stat carries its citation line.
2. **Copy-ready post** — the same brief as a formatted text post (with source
   line and fetch timestamp) and a one-click copy button.
3. **Claim Check** — parses percentage, price, market-cap, volume and rank
   claims in plain sentences and verifies them against live data with stated
   tolerances (±2.5 points for % claims, ±5% relative for money claims, exact
   for rank). Outcomes: ✓ Verified / ✗ Flagged / ? Unverifiable.
4. **Market overview** — total market cap, 24h market-cap change, BTC and SOL
   dominance, 24h volume, active cryptocurrencies, from `/global`.

## How to run

No build step, no server, no API key. Either:

- Open `index.html` directly in a browser, **or**
- Serve the folder (recommended, avoids any file:// quirks):

```bash
cd analytics-media
python3 -m http.server 8000
# then visit http://localhost:8000
```

All API calls happen client-side from the visitor's browser against the free
public CoinGecko API.

## How CoinGecko API is used

| Endpoint | Used for |
|---|---|
| `GET /api/v3/global` | Market overview (total market cap, BTC/SOL dominance, volume) |
| `GET /api/v3/coins/markets?vs_currency=usd&ids=…&price_change_percentage=24h,7d` | Token brief + the live data Claim Check verifies against |
| `GET /api/v3/search?query=…` | Finding any coin beyond the built-in Solana-ecosystem starter list |

Free public tier, no key. Rate limits are handled honestly: HTTP 429 produces
a visible banner telling the user to wait ~60 seconds — never a fake number.

## How Solana is used

This is not only market data *about* Solana tokens: every token brief for SOL, JUP, BONK or PYTH reads the
token's supply **live from Solana mainnet itself**, via the public Solana
JSON-RPC endpoint `https://api.mainnet-beta.solana.com` (POST, from the
visitor's browser, no key, no wallet connection, no signing — read-only
onchain data).

| Coin | Solana method | Mint |
|---|---|---|
| SOL (`solana`) | `getSupply` (native; total + circulating lamports → SOL) | — native asset, no mint (wrapped SOL is deliberately not used) |
| JUP (`jupiter-exchange-solana`) | `getTokenSupply` | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` |
| BONK (`bonk`) | `getTokenSupply` | `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` |
| PYTH (`pyth-network`) | `getTokenSupply` | `HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3` |

- The figure is shown with the **RPC context slot** it was read at, so anyone
  can re-check it against the chain.
- The onchain check covers the four Solana presets above. For any other coin
  the app says so plainly and shows no onchain figure — it never guesses a mint.
- If Solana RPC is unreachable or rate-limited (the public endpoint is
  shared and can throttle), the app says the onchain check is unavailable
  and the CoinGecko figures/verdict still stand. No supply number is ever
  invented or silently cached (responses are reused for at most 60 seconds).
- The logic lives in `solana.js` (shared by the page and the Node tests);
  its parsing/formatting is covered by `test/solana.test.js` with mocked
  RPC payloads.

## Screenshots

![Verified Market Brief token brief](screenshots/analytics-2-brief.png)

_Screenshots from the Dec 4 build — they predate the onchain-supply line added Dec 7, so fresh screenshots showing it are still owed before submission._ Only one usable screenshot exists so far (the home
screenshot showed a fetch-error state and is not used as a showcase shot);
a second, clean screenshot is still owed before submission.

## Tests

The claim parsing/verification logic (`claimcheck.js`) is shared between the
browser and Node, and is covered by a fixture-based test suite shaped like
real `/coins/markets` responses:

```bash
node --test test/claimcheck.test.js
# 14 tests: parsing (%, price, market cap, volume, rank), verification
# tolerances, wrong-direction flags, and the "missing data = unverifiable,
# never guessed" rule.
node --test test/solana.test.js
# 14 tests: Solana onchain supply parsing/formatting (mocked RPC payloads).
```

## Files

- `index.html` — page structure
- `styles.css` — newsroom design (paper/ink, screenshot-friendly brief card)
- `app.js` — API fetching, rendering, copy-post generation, UI wiring
- `claimcheck.js` — pure claim parsing + verification logic (browser + Node)
- `solana.js` — Solana mainnet onchain supply check (JSON-RPC `getTokenSupply` / `getSupply`), shared by the page and the tests
- `screenshots/` — README screenshot (see note above — a second, fresh shot is owed)
- `test/claimcheck.test.js` — Node test suite with CoinGecko-shaped fixtures
- `test/solana.test.js` — Node tests for the Solana onchain logic, mocked RPC payloads
- `BUILD-LOG.md` — what was actually run and observed during the build

## Demo outline (≤ 3-minute video)

1. **(0:00–0:25) The problem.** Creators post market stats from memory or from
   other people's posts; numbers are wrong, stale, or invented — and audiences
   screenshot the mistakes. Whisper's line: "I make market content. I refuse to
   post a number I can't prove."
2. **(0:25–1:20) Token brief.** Open the tool, pick BONK (or SOL), hit
   *Generate brief*. Show the card; zoom on one citation line — value,
   timestamp, endpoint. Copy the ready-made post.
3. **(1:20–2:15) Claim Check — the moment.** Paste a *wrong* claim ("BONK is
   up 90% this week") → red ✗ Flagged, with the real live figure next to it.
   Then paste a true claim → green ✓ Verified.
4. **(2:15–2:45) Market overview + the honesty rule.** Show the overview strip;
   explain: if CoinGecko is unreachable, the tool shows nothing rather than
   inventing something. That refusal is the product.
5. **(2:45–3:00) Close.** "Every number sourced. Every post provable.
   Verified Market Brief."

## Honest limits

- Free public API rate limits are shared and can bite under load; the UI
  surfaces this instead of hiding it.
- Claim Check understands common claim shapes (%, price, market cap, volume,
  rank) for tokens in the starter list or found via search; unusual phrasings
  return "could not parse" rather than a guess.
- Prices move: the citation timestamp is part of every brief and post so a
  reader can judge freshness.

## Attribution

Market data provided by CoinGecko API — https://www.coingecko.com
