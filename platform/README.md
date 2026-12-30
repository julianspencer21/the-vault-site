# The Vault platform

Swing scanner, long-term grades, charting, portfolio, journal, backtester, trade replay, alerts bot and AI analyst.

```bash
cd platform
npm install
npm start          # live data, http://localhost:3000
npm run demo       # simulated market, no internet needed (clearly bannered)
npm test
```

Needs Node 22.13 or newer. No keys are required. See `.env.example` for Google sign-in, Vault AI and the X feed.

The first start downloads full price history for roughly 700 companies and takes about 10-20 minutes. S&P 500 and Nasdaq 100 names go first and appear as they are graded. After that it refreshes twice a day and re-grades on live prices during market hours.

## Hosting

This needs a host that runs a Node server with a persistent disk (Render, Railway, Fly.io or a VPS). GitHub Pages cannot run it. A `Dockerfile` is included: mount a volume at `/data`, set `PUBLIC_URL`, `APP_SECRET` and `TRUST_PROXY=1`. Run one instance: the database is SQLite on that disk.

## How it fits together

| Path | What it does |
|---|---|
| `shared/ta.js` | RSI, MAs, MACD, pivots, bullish divergence, support zones, macro Fibonacci |
| `shared/grade.js` | Swing grade (A+ to D-) and long-term grade (A to F). **Tune the criteria here** |
| `shared/backtest.js` | Strategies, backtest engine, DCA optimizer |
| `shared/journal.js` | Trade stats, CSV import, prop-firm rules |
| `server/yahoo.js` | Market data provider. Swap this file to change data source |
| `server/demo.js` | Simulated provider used by `npm run demo` and tests |
| `server/scanner.js` | Universe, daily scan, rolling live re-grade |
| `server/alerts.js` | The bot: alert rules, new-setup announcements, Discord webhook |
| `server/ai.js` | Vault AI |
| `public/` | Frontend, no build step |

`shared/` runs in both the server and the browser, so the scanner, stock page and backtester always agree.

If the server sits behind a corporate proxy, start it with `NODE_USE_ENV_PROXY=1`.

## Before charging money

Quotes and fundamentals come from Yahoo Finance's unofficial endpoints. They are free and fine for personal use, but Yahoo does not license them for redistribution and can block or change them without notice. A public or paid product needs a licensed feed (for example Polygon, Finnhub, Twelve Data or Financial Modeling Prep on a commercial plan). Only `server/yahoo.js` has to change. News headlines link out to the publisher and carry their own terms.

## Known limits

- Password accounts have no email reset, because no mail provider is configured. Google sign-in avoids this.
- Broker sync supports Alpaca, read-only. Other brokers and prop firms use CSV import.
- The Alpaca, Google, X API and Anthropic integrations need your own keys.
