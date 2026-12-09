/**
 * Live CoinGecko v3 + CoinGecko Onchain (GeckoTerminal) client.
 * - Supports public (no key), Demo key, and Pro/Analyst key via .env
 * - Built-in TTL cache, stale-while-revalidate, and polite request pacing to avoid 429s
 */

const CG_PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
const CG_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const GT_PUBLIC_BASE = 'https://api.geckoterminal.com/api/v2';

const CACHE_TTL_MS = 180_000; // 3 minutes
const cache = new Map();
const inFlight = new Map();
const telemetry = {
  callsTotal: 0,
  cacheHits: 0,
  lastError: null,
  endpoints: new Set()
};

function getConfig() {
  const apiKey = (process.env.COINGECKO_API_KEY || '').trim();
  const tierRaw = (process.env.COINGECKO_API_TIER || '').trim().toLowerCase();
  const tier = apiKey ? (tierRaw === 'demo' ? 'demo' : 'pro') : 'public';
  return { apiKey, tier };
}

let lastCgReqAt = 0;
let lastGtReqAt = 0;

async function pace(bucket, minGapMs) {
  const now = Date.now();
  const prev = bucket === 'gt' ? lastGtReqAt : lastCgReqAt;
  const wait = Math.max(0, prev + minGapMs - now);
  if (bucket === 'gt') lastGtReqAt = now + wait;
  else lastCgReqAt = now + wait;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

async function fetchJsonWithRetry(url, headers, bucket, minGapMs) {
  for (let attempt = 0; attempt < 2; attempt++) {
    await pace(bucket, attempt === 0 ? minGapMs : minGapMs * 2.2);
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'SolTail-LongTail-Hackathon/1.0',
        ...headers
      },
      signal: AbortSignal.timeout(14_000)
    });
    if (res.status === 429 && attempt === 0) {
      await new Promise((r) => setTimeout(r, 2500));
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} on ${url.split('?')[0]}: ${text.slice(0, 120)}`);
    }
    return await res.json();
  }
}

async function cachedFetch(cacheKey, fetcher, ttlMs = CACHE_TTL_MS) {
  const hit = cache.get(cacheKey);
  const now = Date.now();
  if (hit && now - hit.ts < ttlMs) {
    telemetry.cacheHits += 1;
    return { data: hit.data, cached: true, updatedAt: hit.ts };
  }
  if (inFlight.has(cacheKey)) {
    return inFlight.get(cacheKey);
  }
  const promise = (async () => {
    try {
      telemetry.callsTotal += 1;
      const data = await fetcher();
      const ts = Date.now();
      cache.set(cacheKey, { data, ts });
      return { data, cached: false, updatedAt: ts };
    } catch (err) {
      telemetry.lastError = err.message;
      // Return stale data if available instead of failing hard
      if (hit) {
        return { data: hit.data, cached: true, stale: true, warning: err.message, updatedAt: hit.ts };
      }
      throw err;
    } finally {
      inFlight.delete(cacheKey);
    }
  })();
  inFlight.set(cacheKey, promise);
  return promise;
}

function cgUrlAndHeaders(path) {
  const { apiKey, tier } = getConfig();
  if (tier === 'pro') {
    return {
      url: `${CG_PRO_BASE}${path}`,
      headers: { 'x-cg-pro-api-key': apiKey },
      minGapMs: 250
    };
  }
  if (tier === 'demo') {
    return {
      url: `${CG_PUBLIC_BASE}${path}`,
      headers: { 'x-cg-demo-api-key': apiKey },
      minGapMs: 800
    };
  }
  return {
    url: `${CG_PUBLIC_BASE}${path}`,
    headers: {},
    minGapMs: 1800
  };
}

function onchainUrlAndHeaders(onchainPath) {
  const { apiKey, tier } = getConfig();
  if (tier === 'pro') {
    return {
      url: `${CG_PRO_BASE}/onchain${onchainPath}`,
      headers: { 'x-cg-pro-api-key': apiKey },
      bucket: 'cg',
      minGapMs: 250
    };
  }
  return {
    url: `${GT_PUBLIC_BASE}${onchainPath}`,
    headers: { Accept: 'application/json;version=20230302' },
    bucket: 'gt',
    minGapMs: 2200
  };
}

export async function getGlobalData() {
  const path = '/global';
  telemetry.endpoints.add(path);
  return cachedFetch('cg:global', async () => {
    const { url, headers, minGapMs } = cgUrlAndHeaders(path);
    const json = await fetchJsonWithRetry(url, headers, 'cg', minGapMs);
    const d = json?.data || {};
    return {
      totalMarketCapUsd: d.total_market_cap?.usd || 0,
      totalVolume24hUsd: d.total_volume?.usd || 0,
      marketCapChange24hPct: d.market_cap_change_percentage_24h_usd || 0,
      btcDominancePct: d.market_cap_percentage?.btc || 0,
      solDominancePct: d.market_cap_percentage?.sol || 0,
      activeCryptos: d.active_cryptocurrencies || 0
    };
  });
}

export async function getSolanaEcosystemMarkets() {
  const path =
    '/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=25&page=1&sparkline=true&price_change_percentage=1h,24h,7d';
  telemetry.endpoints.add('/coins/markets?category=solana-ecosystem');
  return cachedFetch('cg:solana-markets', async () => {
    const { url, headers, minGapMs } = cgUrlAndHeaders(path);
    return await fetchJsonWithRetry(url, headers, 'cg', minGapMs);
  });
}

export async function getCategories() {
  const path = '/coins/categories?order=market_cap_change_24h_desc';
  telemetry.endpoints.add('/coins/categories');
  return cachedFetch('cg:categories', async () => {
    const { url, headers, minGapMs } = cgUrlAndHeaders(path);
    return await fetchJsonWithRetry(url, headers, 'cg', minGapMs);
  }, 300_000);
}

export async function getSolanaTrendingPools() {
  const onchainPath = '/networks/solana/trending_pools?include=base_token,dex&page=1';
  telemetry.endpoints.add('/onchain/networks/solana/trending_pools');
  return cachedFetch('gt:sol-trending', async () => {
    const { url, headers, bucket, minGapMs } = onchainUrlAndHeaders(onchainPath);
    return await fetchJsonWithRetry(url, headers, bucket, minGapMs);
  });
}

export async function getSolanaNewPools() {
  const onchainPath = '/networks/solana/new_pools?include=base_token,dex&page=1';
  telemetry.endpoints.add('/onchain/networks/solana/new_pools');
  return cachedFetch('gt:sol-new', async () => {
    const { url, headers, bucket, minGapMs } = onchainUrlAndHeaders(onchainPath);
    return await fetchJsonWithRetry(url, headers, bucket, minGapMs);
  });
}

// Map well-known Solana SPL mints to their CoinGecko coin IDs so warm /coins/markets cache can price them instantly
const MINT_TO_CG_ID = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'usd-coin',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'tether',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'jupiter-exchange-solana',
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': 'raydium',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'bonk',
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: 'dogwifcoin',
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: 'msol',
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: 'jito-staked-sol',
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: 'pyth-network',
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: 'jito-governance-token',
  rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof: 'render-token',
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: 'orca'
};

export async function getSolanaTokenPricesByMint(mints = []) {
  const unique = [...new Set(mints.filter(Boolean))].slice(0, 25);
  if (unique.length === 0) return {};

  // Seed with any already-warm CoinGecko solana-ecosystem market prices
  const prices = {};
  const cachedEco = cache.get('cg:solana-markets')?.data || [];
  const byId = new Map(cachedEco.map((c) => [c.id, c]));
  for (const m of unique) {
    const cgId = MINT_TO_CG_ID[m];
    const coin = cgId && byId.get(cgId);
    if (coin && Number.isFinite(coin.current_price)) {
      prices[m] = { usd: coin.current_price, usd_24h_change: coin.price_change_percentage_24h || 0 };
    }
  }

  const missing = unique.filter((m) => !prices[m]);
  if (missing.length === 0) return prices;

  const cacheKey = `cg:mints:${missing.slice().sort().join(',')}`;
  telemetry.endpoints.add('/simple/token_price/solana');

  try {
    const res = await cachedFetch(
      cacheKey,
      async () => {
        try {
          const joined = encodeURIComponent(missing.join(','));
          const path = `/simple/token_price/solana?contract_addresses=${joined}&vs_currencies=usd&include_24hr_change=true`;
          const { url, headers, minGapMs } = cgUrlAndHeaders(path);
          return await fetchJsonWithRetry(url, headers, 'cg', minGapMs);
        } catch {
          // Fallback to CoinGecko Onchain (GeckoTerminal) token price endpoint
          const onchainPath = `/simple/networks/solana/token_price/${missing.join(',')}`;
          const { url, headers, bucket, minGapMs } = onchainUrlAndHeaders(onchainPath);
          const gtJson = await fetchJsonWithRetry(url, headers, bucket, minGapMs);
          const map = gtJson?.data?.attributes?.token_prices || {};
          const converted = {};
          for (const [addr, p] of Object.entries(map)) {
            if (p != null) converted[addr] = { usd: Number(p), usd_24h_change: 0 };
          }
          return converted;
        }
      },
      120_000
    );
    Object.assign(prices, res.data || {});
  } catch (err) {
    telemetry.lastError = err.message;
  }
  return prices;
}

export async function getSolUsdPrice() {
  // Reuse solana-ecosystem cache if already warm!
  const cachedEco = cache.get('cg:solana-markets');
  if (cachedEco && Date.now() - cachedEco.ts < CACHE_TTL_MS) {
    const sol = cachedEco.data.find((c) => c.id === 'solana');
    if (sol) return { usd: sol.current_price, change24h: sol.price_change_percentage_24h || 0 };
  }
  const path = '/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true';
  telemetry.endpoints.add('/simple/price');
  const res = await cachedFetch('cg:sol-price', async () => {
    const { url, headers, minGapMs } = cgUrlAndHeaders(path);
    const json = await fetchJsonWithRetry(url, headers, 'cg', minGapMs);
    return { usd: json?.solana?.usd || 0, change24h: json?.solana?.usd_24h_change || 0 };
  });
  return res.data;
}

export function getTelemetry() {
  const { tier } = getConfig();
  return {
    tier,
    callsTotal: telemetry.callsTotal,
    cacheHits: telemetry.cacheHits,
    endpoints: [...telemetry.endpoints],
    lastError: telemetry.lastError
  };
}
