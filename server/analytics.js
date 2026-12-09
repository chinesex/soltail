/**
 * Deterministic analytics & insight engine for SolTail.
 * Zero fabricated numbers — every score is derived strictly from live CoinGecko & Solana RPC data.
 */

const TRACKED_CATEGORY_SLUGS = new Set([
  'solana-ecosystem',
  'solana-meme-coins',
  'pump-fun',
  'artificial-intelligence',
  'ai-agents',
  'depin',
  'real-world-assets-rwa',
  'tokenized-stock',
  'liquid-staking-tokens',
  'decentralized-exchange',
  'payments',
  'stablecoins',
  'meme-token',
  'layer-1'
]);

/**
 * Score and rank narrative rotation from CoinGecko /coins/categories live data.
 * Combines 24h market-cap momentum with capital velocity (24h Volume / Market Cap).
 */
export function analyzeNarratives(rawCategories = []) {
  if (!Array.isArray(rawCategories)) return [];

  const filtered = rawCategories.filter((c) => {
    if (!c || !c.id || !Number.isFinite(c.market_cap) || c.market_cap <= 0) return false;
    const id = String(c.id).toLowerCase();
    const name = String(c.name || '').toLowerCase();
    return (
      TRACKED_CATEGORY_SLUGS.has(id) ||
      id.includes('solana') ||
      name.includes('solana') ||
      name.includes('tokenized stock') ||
      name.includes('ai agent')
    );
  });

  const enriched = filtered.map((c) => {
    const mcap = Number(c.market_cap) || 0;
    const vol24h = Number(c.volume_24h) || 0;
    const chg24h = Number.isFinite(c.market_cap_change_24h) ? Number(c.market_cap_change_24h) : 0;
    const turnoverPct = mcap > 0 ? (vol24h / mcap) * 100 : 0;

    // Rotation score: balances price momentum and turnover activity
    const momentumComponent = Math.max(-25, Math.min(25, chg24h)) * 1.6; // -40..+40
    const velocityComponent = Math.min(35, Math.log10(1 + turnoverPct) * 18); // 0..35
    const rotationScore = Math.round(Math.max(0, Math.min(100, 50 + momentumComponent + (velocityComponent - 12))));

    let regime = 'Consolidating';
    if (chg24h >= 3 && turnoverPct >= 6) regime = 'Leading Inflow';
    else if (chg24h >= 1.5) regime = 'Gaining Momentum';
    else if (chg24h <= -3 && turnoverPct >= 6) regime = 'High-Vol Distribution';
    else if (chg24h <= -1.5) regime = 'Cooling Off';

    return {
      id: c.id,
      name: c.name,
      marketCapUsd: mcap,
      volume24hUsd: vol24h,
      change24hPct: Number(chg24h.toFixed(2)),
      turnoverPct: Number(turnoverPct.toFixed(2)),
      rotationScore,
      regime,
      topCoins: Array.isArray(c.top_3_coins) ? c.top_3_coins.slice(0, 3) : [],
      topCoinsIds: Array.isArray(c.top_3_coins_id) ? c.top_3_coins_id.slice(0, 3) : []
    };
  });

  enriched.sort((a, b) => b.rotationScore - a.rotationScore || b.marketCapUsd - a.marketCapUsd);
  return enriched.slice(0, 14);
}

/**
 * Evaluate long-tail Solana DEX pools from CoinGecko Onchain / GeckoTerminal.
 * Produces a transparent 0-100 Pool Health & Survival Score based on:
 *  1. Liquidity depth (reserve_in_usd)
 *  2. Volume-to-Liquidity ratio (flags wash trading or dead liquidity)
 *  3. Orderflow balance (buys vs sells in 24h)
 *  4. FDV-to-Liquidity ratio (slippage / exit-liquidity risk)
 *  5. Pool maturity (age in hours)
 */
export function scoreSolanaPool(pool, includedMap = new Map()) {
  const attr = pool?.attributes || {};
  const rel = pool?.relationships || {};

  const liquidityUsd = Number(attr.reserve_in_usd) || 0;
  const vol24hUsd = Number(attr.volume_usd?.h24) || 0;
  const vol1hUsd = Number(attr.volume_usd?.h1) || 0;
  const fdvUsd = Number(attr.fdv_usd) || Number(attr.market_cap_usd) || 0;
  const priceUsd = Number(attr.base_token_price_usd) || 0;
  const chg24h = Number(attr.price_change_percentage?.h24) || 0;
  const chg1h = Number(attr.price_change_percentage?.h1) || 0;

  const buys24 = Number(attr.transactions?.h24?.buys) || 0;
  const sells24 = Number(attr.transactions?.h24?.sells) || 0;
  const tx24 = buys24 + sells24;
  const buySharePct = tx24 > 0 ? (buys24 / tx24) * 100 : 50;

  const createdAt = attr.pool_created_at ? new Date(attr.pool_created_at) : null;
  const ageHours = createdAt && !Number.isNaN(createdAt.getTime())
    ? Math.max(0.05, (Date.now() - createdAt.getTime()) / 3600000)
    : null;

  const volToLiq = liquidityUsd > 0 ? vol24hUsd / liquidityUsd : 0;
  const fdvToLiq = liquidityUsd > 0 && fdvUsd > 0 ? fdvUsd / liquidityUsd : null;

  // Component 1: Liquidity Depth (0..35 pts)
  let liqPts = 0;
  if (liquidityUsd >= 500_000) liqPts = 35;
  else if (liquidityUsd >= 100_000) liqPts = 28;
  else if (liquidityUsd >= 25_000) liqPts = 20;
  else if (liquidityUsd >= 5_000) liqPts = 11;
  else if (liquidityUsd >= 1_000) liqPts = 5;

  // Component 2: Healthy Volume/Liquidity Turnover (0..20 pts)
  // Too low (<0.05) = stagnant; sweet spot (0.2..12) = organic active; extreme (>40) = wash/churn warning
  let turnoverPts = 0;
  if (volToLiq >= 0.25 && volToLiq <= 12) turnoverPts = 20;
  else if (volToLiq > 12 && volToLiq <= 35) turnoverPts = 13;
  else if (volToLiq >= 0.05 && volToLiq < 0.25) turnoverPts = 10;
  else if (volToLiq > 35) turnoverPts = 6;
  else turnoverPts = 2;

  // Component 3: Orderflow Balance & Activity (0..20 pts)
  let flowPts = 0;
  if (tx24 >= 20) {
    const imbalance = Math.abs(buySharePct - 50); // 0..50
    flowPts = Math.round(Math.max(4, 20 - imbalance * 0.35));
  } else if (tx24 >= 5) {
    flowPts = 8;
  } else {
    flowPts = 2;
  }

  // Component 4: FDV / Liquidity Exit Ratio (0..15 pts)
  let fdvPts = 8;
  if (fdvToLiq !== null) {
    if (fdvToLiq <= 8) fdvPts = 15;
    else if (fdvToLiq <= 25) fdvPts = 11;
    else if (fdvToLiq <= 80) fdvPts = 6;
    else fdvPts = 2;
  }

  // Component 5: Survival / Maturity (0..10 pts)
  let agePts = 4;
  if (ageHours !== null) {
    if (ageHours >= 168) agePts = 10; // >= 7d
    else if (ageHours >= 24) agePts = 7;
    else if (ageHours >= 6) agePts = 4;
    else agePts = 2;
  }

  const healthScore = Math.max(0, Math.min(100, liqPts + turnoverPts + flowPts + fdvPts + agePts));

  const flags = [];
  if (liquidityUsd < 5_000) flags.push('Thin Liquidity');
  if (volToLiq > 35) flags.push('Extreme Turnover');
  if (fdvToLiq !== null && fdvToLiq > 80) flags.push('High FDV/Liq Slippage');
  if (tx24 >= 20 && (buySharePct > 85 || buySharePct < 15)) flags.push('One-Sided Orderflow');
  if (ageHours !== null && ageHours < 6) flags.push('Fresh Launch (<6h)');
  if (flags.length === 0 && healthScore >= 65) flags.push('Balanced Depth');

  let verdict = 'Fragile';
  if (healthScore >= 72) verdict = 'Healthy';
  else if (healthScore >= 48) verdict = 'Watch';

  const dexId = rel.dex?.data?.id || 'solana-dex';
  const dexObj = includedMap.get(`dex:${dexId}`);
  const dexName = dexObj?.attributes?.name || dexId;

  const baseTokenId = rel.base_token?.data?.id || '';
  const baseTokenMint = baseTokenId.replace(/^solana_/, '');
  const baseTokenObj = includedMap.get(`token:${baseTokenId}`);

  return {
    id: pool.id,
    address: attr.address || '',
    name: attr.name || 'Unknown Pool',
    dex: dexName,
    baseMint: baseTokenMint,
    baseSymbol: baseTokenObj?.attributes?.symbol || (attr.name || '').split('/')[0]?.trim() || 'TOKEN',
    priceUsd,
    liquidityUsd,
    volume24hUsd: vol24hUsd,
    volume1hUsd: vol1hUsd,
    fdvUsd,
    change1hPct: Number(chg1h.toFixed(2)),
    change24hPct: Number(chg24h.toFixed(2)),
    buys24,
    sells24,
    tx24,
    buySharePct: Number(buySharePct.toFixed(1)),
    volToLiq: Number(volToLiq.toFixed(2)),
    fdvToLiq: fdvToLiq !== null ? Number(fdvToLiq.toFixed(1)) : null,
    ageHours: ageHours !== null ? Number(ageHours.toFixed(1)) : null,
    createdAt: attr.pool_created_at || null,
    healthScore,
    verdict,
    flags,
    solscanUrl: attr.address ? `https://solscan.io/account/${attr.address}` : null,
    geckoUrl: attr.address ? `https://www.geckoterminal.com/solana/pools/${attr.address}` : null
  };
}

/**
 * Compute wallet concentration (Herfindahl-Hirschman Index, 0-10000) & risk label.
 */
export function analyzeWalletHoldings(positions = []) {
  const totalUsd = positions.reduce((sum, p) => sum + (Number(p.valueUsd) || 0), 0);
  if (totalUsd <= 0) {
    return { totalUsd: 0, hhi: 0, concentrationLabel: 'Empty / Unpriced', positions };
  }

  const weighted = positions.map((p) => {
    const weightPct = ((Number(p.valueUsd) || 0) / totalUsd) * 100;
    return { ...p, weightPct: Number(weightPct.toFixed(2)) };
  });
  weighted.sort((a, b) => (b.valueUsd || 0) - (a.valueUsd || 0));

  const hhi = Math.round(weighted.reduce((sum, p) => sum + p.weightPct * p.weightPct, 0));
  let concentrationLabel = 'Diversified';
  if (hhi >= 6500) concentrationLabel = 'Highly Concentrated';
  else if (hhi >= 3500) concentrationLabel = 'Moderately Concentrated';

  return {
    totalUsd: Number(totalUsd.toFixed(2)),
    hhi,
    concentrationLabel,
    positions: weighted
  };
}

function fmtUsd(n) {
  if (!Number.isFinite(n)) return '$0';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

function fmtPct(n) {
  if (!Number.isFinite(n)) return '0.00%';
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

/**
 * Build a deterministic, zero-hallucination daily market brief (5-post X thread + Markdown report)
 * strictly from live CoinGecko & Solana data.
 */
export function generateMarketBrief({ global, solanaCoins, narratives, trendingPools, newPools, solanaEpoch }) {
  const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const sol = solanaCoins.find((c) => c.id === 'solana') || solanaCoins[0];
  const topGainer = [...solanaCoins].sort((a, b) => (b.price_change_percentage_24h || -999) - (a.price_change_percentage_24h || -999))[0];
  const topLoser = [...solanaCoins].sort((a, b) => (a.price_change_percentage_24h || 999) - (b.price_change_percentage_24h || 999))[0];
  const topNarrative = narratives[0];
  const laggardNarrative = narratives[narratives.length - 1];

  const allPools = [...trendingPools, ...newPools];
  const healthyCount = allPools.filter((p) => p.verdict === 'Healthy').length;
  const fragileCount = allPools.filter((p) => p.verdict === 'Fragile').length;
  const topPool = [...allPools].sort((a, b) => b.healthScore - a.healthScore || b.liquidityUsd - a.liquidityUsd)[0];

  const thread = [
    `1/ Solana Long-Tail Pulse (${nowStr})\n\n` +
      (sol ? `SOL: ${fmtUsd(sol.current_price)} (${fmtPct(sol.price_change_percentage_24h)} 24h) | MCap: ${fmtUsd(sol.market_cap)}\n` : '') +
      (global ? `Global Crypto MCap: ${fmtUsd(global.totalMarketCapUsd)} (${fmtPct(global.marketCapChange24hPct)} 24h)\n` : '') +
      (solanaEpoch ? `Solana Mainnet: Epoch ${solanaEpoch.epoch} · Slot ${solanaEpoch.absoluteSlot.toLocaleString()}\n` : '') +
      `\nData powered by @coingecko_api · Built with SolTail`,

    `2/ Narrative Rotation\n\n` +
      (topNarrative
        ? `Strongest sector: ${topNarrative.name} (${fmtPct(topNarrative.change24hPct)} 24h, ${topNarrative.turnoverPct}% Vol/MCap, Rotation Score ${topNarrative.rotationScore}/100).\n`
        : 'Narrative data syncing...\n') +
      (laggardNarrative && laggardNarrative.id !== topNarrative?.id
        ? `Coolest sector: ${laggardNarrative.name} (${fmtPct(laggardNarrative.change24hPct)} 24h, Score ${laggardNarrative.rotationScore}/100).`
        : ''),

    `3/ Solana Ecosystem Movers (24h)\n\n` +
      (topGainer
        ? `Leader: ${topGainer.name} (${topGainer.symbol.toUpperCase()}) ${fmtPct(topGainer.price_change_percentage_24h)} · Vol ${fmtUsd(topGainer.total_volume)}\n`
        : '') +
      (topLoser
        ? `Laggard: ${topLoser.name} (${topLoser.symbol.toUpperCase()}) ${fmtPct(topLoser.price_change_percentage_24h)} · Vol ${fmtUsd(topLoser.total_volume)}`
        : ''),

    `4/ Long-Tail DEX Pool Survival Scan\n\n` +
      `Scanned ${allPools.length} live Solana DEX pools via CoinGecko Onchain:\n` +
      `• Healthy (≥72): ${healthyCount}\n` +
      `• Fragile (<48): ${fragileCount}\n` +
      (topPool
        ? `Top-scored pool: ${topPool.name} on ${topPool.dex} — Health ${topPool.healthScore}/100, Liq ${fmtUsd(topPool.liquidityUsd)}, 24h Vol ${fmtUsd(topPool.volume24hUsd)}.`
        : ''),

    `5/ Methodology & Attribution\n\n` +
      `Every score above is computed deterministically from live CoinGecko API market & on-chain pool data plus Solana Mainnet RPC — zero fabricated numbers.\n\n` +
      `Data powered by CoinGecko API (coingecko.com/en/api).`
  ];

  const markdown = [
    `# SolTail Daily Solana Long-Tail Brief`,
    `_Generated ${nowStr} · Data powered by [CoinGecko API](https://www.coingecko.com/en/api) & Solana Mainnet RPC_`,
    '',
    `## Market Snapshot`,
    sol ? `- **Solana (SOL):** ${fmtUsd(sol.current_price)} (${fmtPct(sol.price_change_percentage_24h)} 24h) | Market Cap: ${fmtUsd(sol.market_cap)}` : '',
    global ? `- **Global Crypto Market Cap:** ${fmtUsd(global.totalMarketCapUsd)} (${fmtPct(global.marketCapChange24hPct)} 24h) | BTC Dominance: ${global.btcDominancePct?.toFixed(1)}%` : '',
    solanaEpoch ? `- **Solana Mainnet:** Epoch ${solanaEpoch.epoch}, Slot ${solanaEpoch.absoluteSlot.toLocaleString()}` : '',
    '',
    `## Top Narrative Rotation`,
    ...narratives.slice(0, 5).map(
      (n) => `- **${n.name}** — Score **${n.rotationScore}/100** (${n.regime}) | 24h: ${fmtPct(n.change24hPct)} | Turnover: ${n.turnoverPct}% | MCap: ${fmtUsd(n.marketCapUsd)}`
    ),
    '',
    `## Long-Tail Solana Pool Health Summary`,
    `- **Pools Analyzed:** ${allPools.length} (${healthyCount} Healthy, ${fragileCount} Fragile)`,
    ...allPools.slice(0, 5).map(
      (p) => `- **${p.name}** (${p.dex}) — Health **${p.healthScore}/100** (${p.verdict}) | Liq: ${fmtUsd(p.liquidityUsd)} | 24h Vol: ${fmtUsd(p.volume24hUsd)} | Flags: ${p.flags.join(', ')}`
    )
  ]
    .filter(Boolean)
    .join('\n');

  return { generatedAt: nowStr, thread, markdown };
}
