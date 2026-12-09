# SolTail — Solana Long-Tail Narrative, Pool Survival & Wallet Intelligence

**SolTail** turns CoinGecko's long-tail market & on-chain DEX data plus live Solana Mainnet state into actionable intelligence people can read, explore, embed, and share.

> **Built for the [Long Tail Hackathon](https://superteam.fun/earn/hackathon/long-tail) (Analytics, Data & Media Track) — 100% built from scratch during December 2026.**
> Market & on-chain data powered by [CoinGecko API](https://www.coingecko.com/en/api).

---

## What SolTail Solves

Raw price tables tell you *what* moved, not *what it means*. SolTail gives Solana researchers, traders, and newsletter writers four deterministic intelligence views — with zero fabricated numbers and zero LLM hallucinations:

1. **Sector & Narrative Rotation Quadrant** — Plots 780+ CoinGecko categories filtered to Solana & high-signal narratives on a logarithmic **Capital Velocity (`24h Vol / MCap`) vs. 24h Market Cap Change** quadrant, computing a deterministic `0–100` Rotation Score and Regime (`Leading Inflow`, `Gaining Momentum`, `Consolidating`, `Cooling Off`, `High-Vol Distribution`).
2. **Long-Tail Solana Pool Survival Scanner** — Evaluates live trending and newly launched Solana DEX pools (PumpSwap, Raydium, Orca, Meteora) with a transparent **`0–100` Pool Health & Survival Score** across 5 weighted dimensions:
   - Liquidity Depth (`0–35 pts`)
   - Healthy Volume/Liquidity Turnover (`0–20 pts` — penalizes both dead liquidity and `>35×` wash-trading churn)
   - 24h Orderflow Balance (`0–20 pts` — buys vs. sells)
   - FDV-to-Liquidity Exit Ratio (`0–15 pts` — slippage risk)
   - Pool Maturity / Survival Age (`0–10 pts`)
3. **Live Solana Wallet Exposure & Concentration Analyzer** — Connects directly to Phantom/Solflare or inspects any public Solana address via Solana Mainnet RPC (`getBalance` + `getTokenAccountsByOwner` for SPL & Token-2022), prices every holding via CoinGecko, and calculates portfolio **HHI Concentration (`0–10,000`)**.
4. **Data Story & Embed Studio** — Auto-compiles a deterministic 5-post X thread and Substack/Mirror-ready Markdown newsletter brief from live numbers, plus drop-in `<iframe>` embeddable data cards (`/?embed=narratives` and `/?embed=pools`).

---

## Screenshots

### 1. Sector Rotation Quadrant & Narrative Rankings
![Sector Rotation Quadrant](docs/screenshots/01-narrative-rotation.png)

### 2. Long-Tail Solana Pool Health & Survival Scanner
![Long-Tail Solana Pool Survival Scanner](docs/screenshots/02-pool-survival-scanner.png)

### 3. Live Solana Wallet Exposure & Concentration Analyzer (`toly.sol` on Mainnet)
![Solana Wallet Analyzer](docs/screenshots/03-solana-wallet-analyzer.png)

### 4. Auto-Generated Data Story, Markdown Digest & Live Embeds
![Data Story and Embeds Studio](docs/screenshots/04-data-story-embeds.png)

---

## How CoinGecko API is Used

CoinGecko API is the core data engine driving every analytical view in SolTail (`server/coingecko.js`):

| Feature | CoinGecko Endpoint | Insight Produced |
|---|---|---|
| Global Crypto Pulse | `/global` | Global market cap, 24h delta, BTC dominance, tracked coin count |
| Narrative Rotation | `/coins/categories?order=market_cap_change_24h_desc` | Capital velocity (`Vol/MCap`), 0–100 Rotation Score, Quadrant regimes |
| Solana Ecosystem Leaders | `/coins/markets?vs_currency=usd&category=solana-ecosystem&sparkline=true&price_change_percentage=1h,24h,7d` | 1h/24h/7d momentum table & live 7-day SVG sparklines |
| Long-Tail Trending Pools | `/onchain/networks/solana/trending_pools` (Pro/Analyst) · GeckoTerminal v2 fallback | Live DEX liquidity, 24h orderflow, churn & slippage scoring |
| Fresh Solana Launches | `/onchain/networks/solana/new_pools` (Pro/Analyst) · GeckoTerminal v2 fallback | Early launch survival scanner across Solana DEXes |
| SPL Wallet Pricing | `/simple/token_price/solana` + `/simple/price` + on-chain token fallback | Live USD valuation & 24h PnL context for any Solana wallet's SPL holdings |

**Tier Support & Rate-Limit Resilience:**
- Works out of the box with **zero API key** via polite server-side request pacing + 180-second TTL caching + stale-while-revalidate.
- Automatically switches to CoinGecko's **Pro / Analyst** base URL (`pro-api.coingecko.com/api/v3`, including `/onchain/...` endpoints) when `COINGECKO_API_KEY` and `COINGECKO_API_TIER=pro` are set in `.env`, or **Demo** tier (`x-cg-demo-api-key`) when `COINGECKO_API_TIER=demo`.
- Every view includes clear CoinGecko API attribution linking to `https://www.coingecko.com/en/api`.

---

## How Solana is Used

SolTail integrates Solana at both the protocol and application layer (`server/solana.js`, `public/app.js`):

- **Live Solana Mainnet RPC (`getEpochInfo`)**: Displays real-time Solana Epoch, Epoch completion %, and current Absolute Slot in the live terminal header.
- **Live On-Chain Wallet Balances (`getBalance` & `getTokenAccountsByOwner`)**: Queries both the standard **SPL Token Program** (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and **Token-2022 Program** (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) directly from Solana Mainnet-Beta RPC.
- **Solana Browser Wallet Connect**: Supports connecting **Phantom** and **Solflare** wallets in-browser (`window.phantom.solana` / `window.solana` / `window.solflare`) to inspect your own live portfolio concentration.
- **Solana On-Chain DEX Pool Telemetry**: Scores live Solana DEX pools (PumpSwap, Raydium, Orca, Meteora) with direct deep links to **Solscan** and **GeckoTerminal**.

---

## Quick Start (Zero Heavy Dependencies)

Requires **Node.js 18+**. No build step or external packages required.

```bash
# 1. Clone the repository
git clone https://github.com/chinesex/soltail.git
cd soltail

# 2. (Optional) Configure your CoinGecko Analyst / Demo key & Solana RPC
cp .env.example .env
# Edit .env if you want to add COINGECKO_API_KEY (never commit .env!)

# 3. Run the live server
npm start
```

Open **http://127.0.0.1:3090** in your browser.

### Embed Mode
- Narrative Rotation widget: `http://127.0.0.1:3090/?embed=narratives`
- Pool Survival Scanner widget: `http://127.0.0.1:3090/?embed=pools`

### Run Automated Tests
```bash
npm test
```

---

## Project Structure

```text
soltail/
├── .env.example           # Environment template (no real keys)
├── package.json           # Scripts: start, dev, test
├── server/
│   ├── index.js           # HTTP API & static server (/api/dashboard, /api/wallet, /api/health)
│   ├── coingecko.js       # CoinGecko v3 + Onchain/GeckoTerminal client with caching & pacing
│   ├── solana.js          # Native Solana Mainnet JSON-RPC client (Epoch, SOL, SPL & Token-2022)
│   └── analytics.js       # Deterministic Narrative, Pool Health (0-100), HHI & Market Brief engine
├── public/
│   ├── index.html         # Terminal UI + ?embed= widget mode
│   ├── styles.css         # Editorial financial terminal styling
│   └── app.js             # Interactive SVG quadrant, sparklines, wallet connect & embed studio
├── test/
│   └── analytics.test.js  # Unit tests for scoring & brief engine
└── docs/screenshots/      # Live screenshots
```

---

## Attribution & License

- Market and on-chain DEX data powered by **[CoinGecko API](https://www.coingecko.com/en/api)**.
- MIT License.
