/**
 * Live Solana Mainnet RPC client (zero extra dependencies — native fetch JSON-RPC).
 */

const DEFAULT_RPC = 'https://api.mainnet-beta.solana.com';
const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

const KNOWN_MINTS = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter' },
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': { symbol: 'RAY', name: 'Raydium' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk' },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: { symbol: 'WIF', name: 'dogwifhat' },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: 'mSOL', name: 'Marinade Staked SOL' },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: 'JitoSOL', name: 'Jito Staked SOL' },
  bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1: { symbol: 'bSOL', name: 'BlazeStake Staked SOL' },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: { symbol: 'PYTH', name: 'Pyth Network' },
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: { symbol: 'JTO', name: 'Jito' },
  rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof: { symbol: 'RENDER', name: 'Render' },
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: { symbol: 'ORCA', name: 'Orca' },
  '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs': { symbol: 'WETH', name: 'Wrapped Ether (Wormhole)' }
};

function getRpcUrl() {
  return (process.env.SOLANA_RPC_URL || '').trim() || DEFAULT_RPC;
}

async function rpcCall(method, params = []) {
  const res = await fetch(getRpcUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`Solana RPC: ${json.error.message || JSON.stringify(json.error)}`);
  return json.result;
}

let epochCache = null;

export async function getSolanaEpochInfo() {
  if (epochCache && Date.now() - epochCache.ts < 45_000) {
    return epochCache.data;
  }
  const info = await rpcCall('getEpochInfo');
  const data = {
    epoch: info.epoch,
    absoluteSlot: info.absoluteSlot,
    blockHeight: info.blockHeight,
    slotIndex: info.slotIndex,
    slotsInEpoch: info.slotsInEpoch,
    epochProgressPct: Number(((info.slotIndex / info.slotsInEpoch) * 100).toFixed(1)),
    transactionCount: info.transactionCount
  };
  epochCache = { data, ts: Date.now() };
  return data;
}

export function isValidSolanaAddress(addr) {
  return typeof addr === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim());
}

export async function getSolanaWalletBalances(address) {
  const clean = address.trim();
  if (!isValidSolanaAddress(clean)) {
    throw new Error('Invalid Solana public address format (expected base58, 32-44 chars).');
  }

  const [balRes, splRes, t22Res] = await Promise.all([
    rpcCall('getBalance', [clean]),
    rpcCall('getTokenAccountsByOwner', [clean, { programId: TOKEN_PROGRAM_ID }, { encoding: 'jsonParsed' }]).catch(() => ({ value: [] })),
    rpcCall('getTokenAccountsByOwner', [clean, { programId: TOKEN_2022_PROGRAM_ID }, { encoding: 'jsonParsed' }]).catch(() => ({ value: [] }))
  ]);

  const solBalance = (Number(balRes?.value) || 0) / 1e9;

  const mintMap = new Map();
  const accounts = [...(splRes?.value || []), ...(t22Res?.value || [])];
  for (const acc of accounts) {
    const info = acc?.account?.data?.parsed?.info;
    const mint = info?.mint;
    const uiAmount = Number(info?.tokenAmount?.uiAmount) || 0;
    if (!mint || uiAmount <= 0) continue;
    mintMap.set(mint, (mintMap.get(mint) || 0) + uiAmount);
  }

  const tokens = [...mintMap.entries()].map(([mint, amount]) => {
    const meta = KNOWN_MINTS[mint];
    return {
      mint,
      symbol: meta?.symbol || `${mint.slice(0, 4)}…${mint.slice(-4)}`,
      name: meta?.name || 'SPL Token',
      amount
    };
  });

  tokens.sort((a, b) => {
    const aKnown = KNOWN_MINTS[a.mint] ? 1 : 0;
    const bKnown = KNOWN_MINTS[b.mint] ? 1 : 0;
    if (aKnown !== bKnown) return bKnown - aKnown;
    return b.amount - a.amount;
  });

  return {
    address: clean,
    solBalance,
    totalTokenAccounts: tokens.length,
    tokens: tokens.slice(0, 25)
  };
}
