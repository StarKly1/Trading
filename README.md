# T212 Wealth — Trading 212 Portfolio, Fundamentals & Portugal IRS Dashboard

A full-stack Next.js (App Router, TypeScript) dashboard tailored for **EUR-denominated, UCITS ETF-heavy** Trading 212 investors in Portugal. Ships with an out-of-the-box seeded EUR ETF demo portfolio so every page works immediately before adding API keys.

## Features

- **Overview (`/`):** KPI strip (Total Value €, Invested, Free Cash, Unrealized P&L, Today's Change), interactive Recharts allocation charts (by Holding, Asset Type & Acc/Dist, Sector, Region, Currency), Top Daily Movers, and Live Watchlist strip.
- **Holdings & Live Market (`/portfolio`):** Searchable, sortable positions table (Ticker, ISIN, Type/Distribution, TER, Qty, Avg Cost, Live Price, Day %, Total P&L, Weight %), SQLite-persisted Watchlist manager, and multi-timeframe (`1D`, `1M`, `6M`, `1Y`, `5Y`) Recharts price charts via `yahoo-finance2`.
- **AI Portfolio Analyst (`/analyst`):** Grounded portfolio chat with **Gemini 4 Neon** (fast) and **Gemini 4 Carbon** (deep) toggle plus one-click audits (*Concentration & Sector Risk*, *ETF Overlap & TER Audit*, *FX Exposure*, *Rebalancing Ideas*).
- **Fundamental Research Lab (`/research`):** Search any stock, UCITS ETF, or ISIN for a quantitative scorecard (Valuation, Growth, Profitability, Balance Sheet, Dividends, ETF Metrics) and Gemini Long-Term Investment Thesis generator.
- **Portugal IRS Tax Center (`/taxes`) — Anexo J:**
  - Trading 212 CSV Upload (`History -> Export`) stored in local SQLite (`data/t212.sqlite` via `node:sqlite`).
  - **Quadro 9.2A:** Strict **FIFO** matching in EUR with Portuguese numeric country codes from ISIN (`372` Ireland, `840` USA, `528` Netherlands, etc.).
  - **Holding-Period Exclusion Calculator:** `<= 2y` (0% + `< 365d` mandatory *englobamento* alert), `> 2y & < 5y` (10%), `>= 5y & < 8y` (20%), `>= 8y` (30%).
  - **Quadro 8:** Foreign dividends grouped by issuer country code (`E11`) with gross EUR and foreign withholding tax.
  - **Tax-Loss Harvesting Helper** + **Anexo J CSV Export** for Portal das Finanças / accountant reference.

## Quick Start

Requires **Node.js v22.5+ (LTS)** (built-in `node:sqlite`).

```bash
cd ~/projects/t212-dashboard
cp .env.example .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app seeds `data/t212.sqlite` automatically on first run with realistic multi-year EUR ETF lots (`<365d`, `<=2y`, `>2y`, `>=5y`, `>=8y`), dividends, and watchlist tickers.

## Connecting Trading 212 (Read-Only API)

1. In Trading 212 (Web or Mobile), go to **Settings → API (Beta)** and generate a new API Key + Secret.
2. **Important Security Practice:** Enable **Read-Only** scopes only (*Account data, Portfolio, History, Metadata*). Leave all Order Execution permissions **disabled** — this dashboard strictly uses HTTP `GET` endpoints and never executes trades.
3. Add the credentials to `.env.local`:
   ```env
   T212_API_KEY=your_api_key
   T212_API_SECRET=your_api_secret
   T212_ENV=demo # or "live"
   ```
4. Restart `npm run dev` — the dashboard automatically switches from Demo Mode to your Trading 212 data, caches instruments/orders/dividends in SQLite, and respects `x-ratelimit-*` headers.

## Importing Trading 212 CSV History (Multi-Year & IRS Ready)

1. In Trading 212, open **History → Export** and download your full multi-year `.csv` statement (include buys, sells, and dividends).
2. Navigate to **Portugal IRS (`/taxes`)** and drop the `.csv` file onto the upload zone.
3. The parser imports all buys, sells, dividends, FX rates, fees, and withholding taxes into `data/t212.sqlite`, rebuilds open positions via FIFO, and switches out of Demo Mode automatically. You can click **Restore Demo** at any time to re-seed sample data.

## Connecting Google Gemini

Add your API key to `.env.local` to enable live Gemini 4 Neon & Carbon analysis:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL_FAST=gemini-4-neon
GEMINI_MODEL_DEEP=gemini-4-carbon
```

> **Disclaimers:** AI analysis is strictly for research and educational purposes — not regulated financial advice. Portugal IRS Anexo J calculations are provided as a preparation aid and must be verified on Portal das Finanças or with a certified accountant (*Contabilista Certificado*) before filing.
