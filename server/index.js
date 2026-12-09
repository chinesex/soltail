import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getGlobalData,
  getSolanaEcosystemMarkets,
  getCategories,
  getSolanaTrendingPools,
  getSolanaNewPools,
  getSolanaTokenPricesByMint,
  getSolUsdPrice,
  getTelemetry
} from './coingecko.js';
import { getSolanaEpochInfo, getSolanaWalletBalances } from './solana.js';
import {
  analyzeNarratives,
  scoreSolanaPool,
  analyzeWalletHoldings,
  generateMarketBrief
} from './analytics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

// Load .env if present (zero dependencies)
function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) process.env[key] = val;
  }
}
loadEnv();

const PORT = Number(process.env.PORT) || 3090;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function buildIncludedMap(raw) {
  const map = new Map();
  const inc = raw?.included || [];
  for (const item of inc) {
    if (item?.type && item?.id) map.set(`${item.type}:${item.id}`, item);
  }
  return map;
}

async function handleDashboard() {
  const warnings = [];
  const safe = async (label, fn, fallback) => {
    try {
      const r = await fn();
      if (r?.warning) warnings.push(`${label}: ${r.warning}`);
      return r?.data ?? r;
    } catch (e) {
      warnings.push(`${label}: ${e.message}`);
      return fallback;
    }
  };

  // Run CoinGecko endpoints cleanly (internal pacer spaces requests) + Solana RPC in parallel
  const [global, solanaCoins, rawCategories, rawTrending, rawNew, solanaEpoch] = await Promise.all([
    safe('CoinGecko Global', getGlobalData, null),
    safe('CoinGecko Solana Ecosystem', getSolanaEcosystemMarkets, []),
    safe('CoinGecko Categories', getCategories, []),
    safe('CoinGecko Onchain Trending Pools', getSolanaTrendingPools, { data: [], included: [] }),
    safe('CoinGecko Onchain New Pools', getSolanaNewPools, { data: [], included: [] }),
    safe('Solana Mainnet RPC', getSolanaEpochInfo, null)
  ]);

  const narratives = analyzeNarratives(rawCategories);

  const trendingMap = buildIncludedMap(rawTrending);
  const trendingPools = (rawTrending?.data || []).map((p) => scoreSolanaPool(p, trendingMap));

  const newMap = buildIncludedMap(rawNew);
  const newPools = (rawNew?.data || []).map((p) => scoreSolanaPool(p, newMap));

  const brief = generateMarketBrief({
    global,
    solanaCoins: Array.isArray(solanaCoins) ? solanaCoins : [],
    narratives,
    trendingPools,
    newPools,
    solanaEpoch
  });

  return {
    updatedAt: new Date().toISOString(),
    attribution: {
      provider: 'CoinGecko API',
      url: 'https://www.coingecko.com/en/api',
      note: 'Market & on-chain pool data powered by CoinGecko API; live chain state via Solana Mainnet RPC.'
    },
    telemetry: getTelemetry(),
    warnings,
    global,
    solanaEpoch,
    solanaCoins: Array.isArray(solanaCoins) ? solanaCoins : [],
    narratives,
    trendingPools,
    newPools,
    brief
  };
}

async function handleWalletInspect(address) {
  const wallet = await getSolanaWalletBalances(address);
  const [solPrice, mintPrices] = await Promise.all([
    getSolUsdPrice(),
    getSolanaTokenPricesByMint(wallet.tokens.map((t) => t.mint))
  ]);

  const positions = [
    {
      mint: 'So11111111111111111111111111111111111111112',
      symbol: 'SOL',
      name: 'Solana (Native)',
      amount: Number(wallet.solBalance.toFixed(6)),
      priceUsd: solPrice.usd,
      change24hPct: Number((solPrice.change24h || 0).toFixed(2)),
      valueUsd: Number((wallet.solBalance * solPrice.usd).toFixed(2)),
      priced: solPrice.usd > 0
    }
  ];

  for (const t of wallet.tokens) {
    const p = mintPrices[t.mint] || mintPrices[t.mint.toLowerCase()];
    const priceUsd = Number(p?.usd) || 0;
    const change24h = Number(p?.usd_24h_change) || 0;
    positions.push({
      mint: t.mint,
      symbol: t.symbol,
      name: t.name,
      amount: Number(t.amount.toFixed(4)),
      priceUsd,
      change24hPct: Number(change24h.toFixed(2)),
      valueUsd: Number((t.amount * priceUsd).toFixed(2)),
      priced: priceUsd > 0
    });
  }

  const analysis = analyzeWalletHoldings(positions);
  return {
    address: wallet.address,
    solBalance: Number(wallet.solBalance.toFixed(6)),
    totalTokenAccounts: wallet.totalTokenAccounts,
    ...analysis,
    solscanUrl: `https://solscan.io/account/${wallet.address}`,
    updatedAt: new Date().toISOString()
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, telemetry: getTelemetry() });
    }

    if (pathname === '/api/dashboard') {
      const payload = await handleDashboard();
      return sendJson(res, 200, payload);
    }

    if (pathname === '/api/wallet') {
      const address = url.searchParams.get('address') || '';
      if (!address) return sendJson(res, 400, { error: 'Missing ?address= parameter' });
      const payload = await handleWalletInspect(address);
      return sendJson(res, 200, payload);
    }

    // Serve static files from /public
    let filePath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(PUBLIC_DIR, safePath);
    if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }

    const ext = path.extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`SolTail running at http://127.0.0.1:${PORT}`);
});
