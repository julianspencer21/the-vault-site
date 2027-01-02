# VaultScope

The Vault's research platform: swing, short and long-term grades, setup scanner, trade plans, share cards, charting, portfolio, journal, backtester, trade replay, alerts bot and AI analyst.

```bash
cd platform
npm install
npm start          # live data, http://localhost:3000
npm run demo       # simulated market, no internet needed (clearly bannered)
npm test
```

Needs Node 22.13 or newer. No keys are required. See `.env.example` for Google sign-in, Vault AI and the X feed.

The first start downloads full price history for roughly 700 companies and takes about 10-20 minutes. S&P 500 and Nasdaq 100 names go first and appear as they are graded. After that it refreshes twice a day and re-grades on live prices during market hours.

## Download version

`bash desktop/build.sh` makes `VaultScope.zip`, which starts with a double-click on Windows and Mac. It runs on that computer only (127.0.0.1), needs no account and keeps its data outside the folder. Keys for Vault AI, Google sign-in and X are added on the Connections page.

## Put it on Railway

`railway.json` in the repository root already tells Railway how to build and check the app. You only click:

1. Railway, **New Project**, **Deploy from GitHub repo**, pick `the-vault-site`. Leave Root Directory empty.
2. In the service's **Settings**, under Source, set the branch that holds this folder. The first build fails if the branch has no `platform/` folder.
3. Attach a **Volume** to the service with mount path `/data`. Accounts, journals and price history live there. Without it they are erased on every deploy, and Settings, Data status says so.
4. **Settings, Networking, Generate Domain**. If it asks for a port, use the one shown in the deploy log. Redeploy once so the app learns its address.

Optional, under **Variables**: `GOOGLE_CLIENT_ID` (add your Railway address as an authorised JavaScript origin), `ANTHROPIC_API_KEY` for Vault AI, `DISCORD_INVITE_URL`. With a custom domain, also set `PUBLIC_URL=https://your-domain`.

Keep it at one instance: the database is SQLite on that volume. Any other host with a persistent disk works too. GitHub Pages cannot run it.

If Yahoo limits the server's address, prices and grades fall back to its public chart and statement data. Pages keep working, but analyst targets, insider trades and some ratios are missing until it recovers.

## How it fits together

| Path | What it does |
|---|---|
| `shared/ta.js` | RSI, MAs, MACD, pivots, bullish divergence, support zones, macro Fibonacci |
| `shared/grade.js` | Swing grade (A+ to D-) and long-term grade (A to F). **Tune the criteria here** |
| `shared/setups.js` | Short grade, named setups, trade plans, position size |
| `shared/backtest.js` | Strategies, backtest engine, DCA optimizer |
| `shared/journal.js` | Trade stats, CSV import, prop-firm rules |
| `server/yahoo.js` | Market data provider. Swap this file to change data source |
| `server/demo.js` | Simulated provider used by `npm run demo` and tests |
| `server/scanner.js` | Universe, daily scan, rolling live re-grade |
| `server/alerts.js` | The bot: alert rules, new-setup announcements, Discord webhook |
| `server/calendar.js` | Earnings and economic releases from Nasdaq's public calendars |
| `server/brief.js` | The daily brief |
| `server/setup.js` | Key setup on the Connections page, download version only |
| `server/ai.js` | Vault AI |
| `public/js/card.js` | The share card |
| `public/` | Frontend, no build step |

`shared/` runs in both the server and the browser, so the scanner, stock page and backtester always agree.

If the server sits behind a corporate proxy, start it with `NODE_USE_ENV_PROXY=1`.

## Before charging money

Quotes and fundamentals come from Yahoo Finance's unofficial endpoints. They are free and fine for personal use, but Yahoo does not license them for redistribution and can block or change them without notice. A public or paid product needs a licensed feed (for example Polygon, Finnhub, Twelve Data or Financial Modeling Prep on a commercial plan). Only `server/yahoo.js` has to change. News headlines link out to the publisher and carry their own terms.

## Known limits

- The grades are unproven. On 7,529 past readings across 145 companies, higher grades did not reliably beat lower ones. "How grading works" in the app gives the numbers.
- Password accounts have no email reset, because no mail provider is configured. Google sign-in avoids this.
- Broker sync supports Alpaca, read-only. Other brokers and prop firms use CSV import.
- The Alpaca, Google, X API and Anthropic integrations need your own keys.
