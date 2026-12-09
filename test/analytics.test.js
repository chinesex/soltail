import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeNarratives,
  scoreSolanaPool,
  analyzeWalletHoldings,
  generateMarketBrief
} from '../server/analytics.js';

test('analyzeNarratives ranks higher momentum + healthy velocity above cooling sectors', () => {
  const sample = [
    { id: 'solana-meme-coins', name: 'Solana Meme', market_cap: 5e9, volume_24h: 8e8, market_cap_change_24h: 9.2 },
    { id: 'depin', name: 'DePIN', market_cap: 1e10, volume_24h: 2e8, market_cap_change_24h: -5.1 },
    { id: 'solana-ecosystem', name: 'Solana Ecosystem', market_cap: 8e10, volume_24h: 4e9, market_cap_change_24h: 3.4 }
  ];
  const ranked = analyzeNarratives(sample);
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].id, 'solana-meme-coins');
  assert.equal(ranked[0].regime, 'Leading Inflow');
  assert.ok(ranked[0].rotationScore > ranked[2].rotationScore);
});

test('scoreSolanaPool distinguishes healthy deep pools from fragile thin/wash pools', () => {
  const healthyPool = {
    id: 'solana_healthy',
    attributes: {
      address: 'PoolHealthy111111111111111111111111111111111',
      name: 'SOL / USDC',
      reserve_in_usd: '1200000',
      volume_usd: { h24: '2400000', h1: '120000' },
      fdv_usd: '4000000',
      base_token_price_usd: '150',
      price_change_percentage: { h24: '2.4', h1: '0.3' },
      transactions: { h24: { buys: 520, sells: 480 } },
      pool_created_at: new Date(Date.now() - 10 * 86400_000).toISOString()
    },
    relationships: { dex: { data: { id: 'raydium' } }, base_token: { data: { id: 'solana_So111' } } }
  };

  const fragilePool = {
    id: 'solana_fragile',
    attributes: {
      address: 'PoolFragile111111111111111111111111111111111',
      name: 'RUG / SOL',
      reserve_in_usd: '1200',
      volume_usd: { h24: '95000', h1: '50000' },
      fdv_usd: '900000',
      base_token_price_usd: '0.0001',
      price_change_percentage: { h24: '410', h1: '-40' },
      transactions: { h24: { buys: 95, sells: 5 } },
      pool_created_at: new Date(Date.now() - 1 * 3600_000).toISOString()
    },
    relationships: { dex: { data: { id: 'pumpswap' } }, base_token: { data: { id: 'solana_Rug111' } } }
  };

  const h = scoreSolanaPool(healthyPool);
  const f = scoreSolanaPool(fragilePool);
  assert.equal(h.verdict, 'Healthy');
  assert.ok(h.healthScore >= 72);
  assert.equal(f.verdict, 'Fragile');
  assert.ok(f.healthScore < 48);
  assert.ok(f.flags.includes('Thin Liquidity'));
  assert.ok(f.flags.includes('Extreme Turnover'));
});

test('analyzeWalletHoldings computes HHI concentration accurately', () => {
  const concentrated = analyzeWalletHoldings([
    { symbol: 'SOL', valueUsd: 900 },
    { symbol: 'USDC', valueUsd: 100 }
  ]);
  assert.equal(concentrated.totalUsd, 1000);
  assert.equal(concentrated.hhi, 8200);
  assert.equal(concentrated.concentrationLabel, 'Highly Concentrated');

  const diversified = analyzeWalletHoldings([
    { symbol: 'SOL', valueUsd: 250 },
    { symbol: 'USDC', valueUsd: 250 },
    { symbol: 'JUP', valueUsd: 250 },
    { symbol: 'RAY', valueUsd: 250 }
  ]);
  assert.equal(diversified.hhi, 2500);
  assert.equal(diversified.concentrationLabel, 'Diversified');
});

test('generateMarketBrief creates 5 X posts and Markdown brief with attribution', () => {
  const brief = generateMarketBrief({
    global: { totalMarketCapUsd: 2.5e12, marketCapChange24hPct: 1.8, btcDominancePct: 55.2 },
    solanaCoins: [
      { id: 'solana', name: 'Solana', symbol: 'sol', current_price: 150, market_cap: 7e10, total_volume: 3e9, price_change_percentage_24h: 4.2 }
    ],
    narratives: [{ id: 'solana-ecosystem', name: 'Solana Ecosystem', marketCapUsd: 9e10, volume24hUsd: 6e9, change24hPct: 4.1, turnoverPct: 6.7, rotationScore: 74, regime: 'Leading Inflow' }],
    trendingPools: [],
    newPools: [],
    solanaEpoch: { epoch: 1109, absoluteSlot: 479383932 }
  });
  assert.equal(brief.thread.length, 5);
  assert.match(brief.markdown, /CoinGecko API/);
});
