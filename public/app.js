const state = {
  dashboard: null,
  poolSource: 'trending',
  poolVerdict: 'all',
  coinFilter: '',
  embedKind: 'narratives',
  connectedWallet: null
};

const $ = (id) => document.getElementById(id);

function fmtUsd(n) {
  if (!Number.isFinite(n)) return '—';
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  if (n > 0) return `$${n.toFixed(6)}`;
  return '$0.00';
}

function fmtPct(n) {
  if (!Number.isFinite(n)) return '—';
  const sign = n >= 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

function pctClass(n) {
  if (!Number.isFinite(n) || n === 0) return 'neu';
  return n > 0 ? 'pos' : 'neg';
}

function scoreClass(s) {
  if (s >= 72) return 'score-hi';
  if (s >= 48) return 'score-mid';
  return 'score-lo';
}

function regimeClass(r) {
  if (r === 'Leading Inflow') return 'reg-inflow';
  if (r === 'Gaining Momentum') return 'reg-mom';
  if (r === 'High-Vol Distribution') return 'reg-dist';
  if (r === 'Cooling Off') return 'reg-cool';
  return 'reg-flat';
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSparkline(prices = []) {
  if (!Array.isArray(prices) || prices.length < 2) return '<span class="muted">—</span>';
  const step = Math.max(1, Math.floor(prices.length / 42));
  const pts = [];
  for (let i = 0; i < prices.length; i += step) pts.push(prices[i]);
  if (pts[pts.length - 1] !== prices[prices.length - 1]) pts.push(prices[prices.length - 1]);

  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const range = max - min || 1;
  const w = 104, h = 28;
  const coords = pts.map((v, idx) => {
    const x = (idx / (pts.length - 1)) * w;
    const y = h - 3 - ((v - min) / range) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const up = pts[pts.length - 1] >= pts[0];
  const color = up ? '#14F195' : '#F43F5E';
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <polyline fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(' ')}"/>
  </svg>`;
}

function renderRotationChart(narratives) {
  const wrap = $('rotation-chart');
  if (!narratives.length) {
    wrap.innerHTML = '<div class="loading-cell">Waiting for live CoinGecko category data...</div>';
    return;
  }

  const W = 560, H = 330;
  const pad = { top: 24, right: 24, bottom: 38, left: 48 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxTurn = Math.max(30, ...narratives.map((n) => n.turnoverPct));
  const maxLogTurn = Math.log10(1 + maxTurn);
  const maxAbsChg = Math.max(6, ...narratives.map((n) => Math.abs(n.change24hPct))) * 1.15;
  const maxMcap = Math.max(...narratives.map((n) => n.marketCapUsd), 1);

  const sx = (v) => pad.left + (Math.log10(1 + Math.max(0, v)) / maxLogTurn) * plotW;
  const sy = (v) => pad.top + ((maxAbsChg - Math.max(-maxAbsChg, Math.min(maxAbsChg, v))) / (2 * maxAbsChg)) * plotH;
  const zeroY = sy(0);
  const midX = sx(10); // 10% turnover marks elevated capital velocity

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">`;
  // Quadrant shading
  svg += `<rect x="${midX}" y="${pad.top}" width="${pad.left + plotW - midX}" height="${zeroY - pad.top}" fill="#14F195" opacity="0.06"/>`;
  svg += `<rect x="${midX}" y="${zeroY}" width="${pad.left + plotW - midX}" height="${pad.top + plotH - zeroY}" fill="#F43F5E" opacity="0.05"/>`;
  // Axes
  svg += `<line x1="${pad.left}" y1="${zeroY}" x2="${pad.left + plotW}" y2="${zeroY}" stroke="#334155" stroke-dasharray="4 4"/>`;
  svg += `<line x1="${midX}" y1="${pad.top}" x2="${midX}" y2="${pad.top + plotH}" stroke="#334155" stroke-dasharray="4 4"/>`;
  svg += `<line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="#222e46"/>`;
  svg += `<line x1="${pad.left}" y1="${pad.top + plotH}" x2="${pad.left + plotW}" y2="${pad.top + plotH}" stroke="#222e46"/>`;

  // Log X ticks
  [1, 5, 10, 25, 100].filter((t) => t <= maxTurn * 1.1).forEach((t) => {
    const tx = sx(t);
    svg += `<text x="${tx.toFixed(1)}" y="${pad.top + plotH + 14}" text-anchor="middle" fill="#64748B" font-size="9.5" font-family="SF Mono, monospace">${t}%</text>`;
  });

  // Quadrant labels
  svg += `<text x="${pad.left + plotW - 6}" y="${pad.top + 14}" text-anchor="end" fill="#14F195" font-size="10" font-weight="700" opacity="0.85">LEADING INFLOW ↗</text>`;
  svg += `<text x="${pad.left + plotW - 6}" y="${pad.top + plotH - 8}" text-anchor="end" fill="#FDA4AF" font-size="10" font-weight="700" opacity="0.8">HIGH-VOL DISTRIBUTION ↘</text>`;
  svg += `<text x="${pad.left + 8}" y="${pad.top + 14}" fill="#7DD3FC" font-size="10" font-weight="700" opacity="0.75">EARLY ACCUMULATION</text>`;
  svg += `<text x="${pad.left + 8}" y="${pad.top + plotH - 8}" fill="#94A3B8" font-size="10" font-weight="700" opacity="0.7">COOLING / QUIET</text>`;

  // Axis captions
  svg += `<text x="${pad.left + plotW / 2}" y="${H - 5}" text-anchor="middle" fill="#8B9BB8" font-size="10" font-weight="600">24h Capital Velocity (Vol / MCap %, log scale)</text>`;
  svg += `<text x="14" y="${pad.top + plotH / 2}" text-anchor="middle" fill="#8B9BB8" font-size="10" font-weight="600" transform="rotate(-90 14 ${pad.top + plotH / 2})">24h MCap Change (%)</text>`;

  // Bubbles
  narratives.forEach((n, idx) => {
    const cx = sx(n.turnoverPct);
    const cy = sy(n.change24hPct);
    const r = 6 + Math.sqrt(n.marketCapUsd / maxMcap) * 14;
    const color =
      n.change24hPct >= 1.5 ? '#14F195' : n.change24hPct <= -1.5 ? '#F43F5E' : '#38BDF8';
    const shortName = n.name.replace(/Solana /i, 'SOL ').replace(/Ecosystem/i, 'Eco').slice(0, 15);
    const anchor = cx > W - 95 ? 'end' : cx < pad.left + 65 ? 'start' : 'middle';
    svg += `<g class="bubble-node" data-idx="${idx}" style="cursor:pointer">
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="1.8"/>
      ${idx < 5 ? `<text x="${cx.toFixed(1)}" y="${(cy - r - 4).toFixed(1)}" text-anchor="${anchor}" fill="#E2EAF8" font-size="9.5" font-weight="700">${esc(shortName)}</text>` : ''}
    </g>`;
  });

  svg += '</svg>';
  wrap.innerHTML = svg;

  const tooltip = $('chart-tooltip');
  wrap.querySelectorAll('.bubble-node').forEach((node) => {
    node.addEventListener('mouseenter', (ev) => {
      const n = narratives[Number(node.dataset.idx)];
      if (!n) return;
      tooltip.innerHTML = `<strong>${esc(n.name)}</strong><br/>
        Rotation Score: <strong>${n.rotationScore}/100</strong> (${esc(n.regime)})<br/>
        24h Change: <span class="${pctClass(n.change24hPct)}">${fmtPct(n.change24hPct)}</span> · Vol/MCap: <strong>${n.turnoverPct}%</strong><br/>
        MCap: ${fmtUsd(n.marketCapUsd)} · 24h Vol: ${fmtUsd(n.volume24hUsd)}`;
      tooltip.classList.remove('hidden');
      const rect = wrap.parentElement.getBoundingClientRect();
      tooltip.style.left = `${Math.min(rect.width - 240, ev.clientX - rect.left + 12)}px`;
      tooltip.style.top = `${Math.max(10, ev.clientY - rect.top - 12)}px`;
    });
    node.addEventListener('mouseleave', () => tooltip.classList.add('hidden'));
  });
}

function renderNarrativesTable(narratives) {
  const tbody = $('narrative-tbody');
  if (!narratives.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="loading-cell">No category data available yet.</td></tr>';
    return;
  }
  tbody.innerHTML = narratives
    .map(
      (n) => `<tr>
      <td><strong>${esc(n.name)}</strong></td>
      <td class="num"><span class="score-pill ${scoreClass(n.rotationScore)}">${n.rotationScore}</span></td>
      <td class="num ${pctClass(n.change24hPct)}">${fmtPct(n.change24hPct)}</td>
      <td class="num">${n.turnoverPct.toFixed(1)}%</td>
      <td class="num">${fmtUsd(n.marketCapUsd)}</td>
      <td><span class="regime-tag ${regimeClass(n.regime)}">${esc(n.regime)}</span></td>
    </tr>`
    )
    .join('');
}

function renderCoinsTable() {
  const tbody = $('coins-tbody');
  const coins = state.dashboard?.solanaCoins || [];
  const q = state.coinFilter.trim().toLowerCase();
  const filtered = q
    ? coins.filter((c) => c.name.toLowerCase().includes(q) || c.symbol.toLowerCase().includes(q))
    : coins;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="loading-cell">No matching Solana tokens found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((c) => {
      const c1h = c.price_change_percentage_1h_in_currency;
      const c24 = c.price_change_percentage_24h;
      const c7d = c.price_change_percentage_7d_in_currency;
      return `<tr>
        <td>
          <div class="coin-cell">
            <img class="coin-icon" src="${esc(c.image)}" alt="" loading="lazy" />
            <div>
              <div><strong>${esc(c.name)}</strong></div>
              <div class="coin-sym">${esc(c.symbol.toUpperCase())}</div>
            </div>
          </div>
        </td>
        <td class="num">${fmtUsd(c.current_price)}</td>
        <td class="num ${pctClass(c1h)}">${fmtPct(c1h)}</td>
        <td class="num ${pctClass(c24)}">${fmtPct(c24)}</td>
        <td class="num ${pctClass(c7d)}">${fmtPct(c7d)}</td>
        <td class="num">${fmtUsd(c.total_volume)}</td>
        <td class="num">${fmtUsd(c.market_cap)}</td>
        <td>${renderSparkline(c.sparkline_in_7d?.price)}</td>
      </tr>`;
    })
    .join('');
}

function renderPools() {
  const raw =
    state.poolSource === 'trending'
      ? state.dashboard?.trendingPools || []
      : state.dashboard?.newPools || [];

  const healthy = raw.filter((p) => p.verdict === 'Healthy').length;
  const watch = raw.filter((p) => p.verdict === 'Watch').length;
  const fragile = raw.filter((p) => p.verdict === 'Fragile').length;
  const avgScore = raw.length ? Math.round(raw.reduce((s, p) => s + p.healthScore, 0) / raw.length) : 0;

  $('pool-summary-bar').innerHTML = `
    <div class="pool-stat">Pools Scanned<strong>${raw.length}</strong></div>
    <div class="pool-stat">Avg Health Score<strong>${avgScore}/100</strong></div>
    <div class="pool-stat">Healthy (≥72)<strong class="pos">${healthy}</strong></div>
    <div class="pool-stat">Watch (48–71)<strong style="color:#fcd34d">${watch}</strong></div>
    <div class="pool-stat">Fragile (&lt;48)<strong class="neg">${fragile}</strong></div>
  `;

  const list = state.poolVerdict === 'all' ? raw : raw.filter((p) => p.verdict === state.poolVerdict);
  const tbody = $('pools-tbody');
  if (!list.length) {
    tbody.innerHTML =
      '<tr><td colspan="9" class="loading-cell">No pools match this filter (or upstream onchain feed is cooling down — click Refresh in a moment).</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const flagsHtml = p.flags
        .map((f) => {
          const cls = f === 'Balanced Depth' ? 'good' : 'warn';
          return `<span class="flag-chip ${cls}">${esc(f)}</span>`;
        })
        .join('');
      return `<tr>
        <td>
          <strong>${esc(p.name)}</strong>
          <div class="coin-sym">${esc(p.dex)}${p.ageHours !== null ? ` · ${p.ageHours < 24 ? `${p.ageHours}h` : `${Math.round(p.ageHours / 24)}d`} old` : ''}</div>
        </td>
        <td class="num"><span class="score-pill ${scoreClass(p.healthScore)}">${p.healthScore}</span></td>
        <td class="num">${fmtUsd(p.liquidityUsd)}</td>
        <td class="num">${fmtUsd(p.volume24hUsd)}</td>
        <td class="num">${p.volToLiq.toFixed(2)}×</td>
        <td>
          <div class="flow-bar"><div class="flow-buy" style="width:${p.buySharePct}%"></div></div>
          <div class="flow-nums">${p.buys24}B / ${p.sells24}S (${p.buySharePct}%)</div>
        </td>
        <td class="num ${pctClass(p.change24hPct)}">${fmtPct(p.change24hPct)}</td>
        <td>${flagsHtml}</td>
        <td>
          ${p.geckoUrl ? `<a class="ext-link" href="${esc(p.geckoUrl)}" target="_blank" rel="noopener">Gecko</a>` : ''}
          ${p.solscanUrl ? `<a class="ext-link" href="${esc(p.solscanUrl)}" target="_blank" rel="noopener">Solscan</a>` : ''}
        </td>
      </tr>`;
    })
    .join('');
}

function renderStudio(brief) {
  if (!brief) return;
  const list = $('thread-list');
  list.innerHTML = brief.thread
    .map(
      (post, idx) => `<div class="thread-post">
      <div class="thread-post-head">
        <span>POST ${idx + 1} / ${brief.thread.length}</span>
        <button class="btn btn-ghost btn-sm copy-one-btn" data-idx="${idx}" type="button">Copy</button>
      </div>
      <pre>${esc(post)}</pre>
    </div>`
    )
    .join('');

  list.querySelectorAll('.copy-one-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigator.clipboard.writeText(brief.thread[Number(btn.dataset.idx)]);
      btn.textContent = 'Copied ✓';
      setTimeout(() => (btn.textContent = 'Copy'), 1500);
    });
  });

  $('markdown-preview').textContent = brief.markdown;
  updateEmbedCode();
}

function updateEmbedCode() {
  const origin = window.location.origin;
  const snippet = `<iframe src="${origin}/?embed=${state.embedKind}" width="100%" height="560" style="border:1px solid #222e46;border-radius:14px;" loading="lazy" title="SolTail Live Solana Data"></iframe>`;
  $('embed-code').textContent = snippet;
}

function renderKpis(d) {
  const sol = (d.solanaCoins || []).find((c) => c.id === 'solana') || d.solanaCoins?.[0];
  if (sol) {
    $('kpi-sol-price').innerHTML = `${fmtUsd(sol.current_price)} <span class="${pctClass(sol.price_change_percentage_24h)}" style="font-size:14px">${fmtPct(sol.price_change_percentage_24h)}</span>`;
    $('kpi-sol-sub').textContent = `MCap ${fmtUsd(sol.market_cap)} · 24h Vol ${fmtUsd(sol.total_volume)}`;
  }

  const topN = d.narratives?.[0];
  if (topN) {
    $('kpi-narrative-name').textContent = topN.name;
    $('kpi-narrative-sub').innerHTML = `Score <strong>${topN.rotationScore}/100</strong> · <span class="${pctClass(topN.change24hPct)}">${fmtPct(topN.change24hPct)}</span> · ${topN.turnoverPct}% Vol/MCap`;
  }

  const allPools = [...(d.trendingPools || []), ...(d.newPools || [])];
  if (allPools.length) {
    const okCount = allPools.filter((p) => p.healthScore >= 48).length;
    const pct = Math.round((okCount / allPools.length) * 100);
    $('kpi-pool-health').textContent = `${pct}% Viable`;
    $('kpi-pool-sub').textContent = `${okCount}/${allPools.length} live Solana pools scored ≥48/100`;
  } else {
    $('kpi-pool-health').textContent = 'Syncing';
    $('kpi-pool-sub').textContent = 'Click Refresh to pull live Solana pools';
  }

  if (d.global) {
    $('kpi-global-mcap').innerHTML = `${fmtUsd(d.global.totalMarketCapUsd)} <span class="${pctClass(d.global.marketCapChange24hPct)}" style="font-size:14px">${fmtPct(d.global.marketCapChange24hPct)}</span>`;
    $('kpi-global-sub').textContent = `BTC Dom ${d.global.btcDominancePct.toFixed(1)}% · ${d.global.activeCryptos.toLocaleString()} coins tracked`;
  }

  if (d.solanaEpoch) {
    $('solana-pill-text').textContent = `Solana Mainnet · Epoch ${d.solanaEpoch.epoch} (${d.solanaEpoch.epochProgressPct}%) · Slot ${d.solanaEpoch.absoluteSlot.toLocaleString()}`;
  } else {
    $('solana-pill-text').textContent = 'Solana Mainnet RPC';
  }

  if (d.telemetry) {
    $('cg-pill-text').textContent = `CoinGecko API (${d.telemetry.tier.toUpperCase()}) · ${d.telemetry.endpoints.length} endpoints`;
  }

  $('footer-updated').textContent = `Live snapshot: ${new Date(d.updatedAt).toLocaleTimeString()}`;

  const banner = $('warning-banner');
  if (d.warnings?.length) {
    banner.textContent = `Upstream notice: ${d.warnings.join(' | ')}. Add a free CoinGecko Demo/Analyst key in .env for 500 RPM.`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

async function loadDashboard() {
  const btn = $('refresh-btn');
  btn.disabled = true;
  btn.textContent = 'Syncing...';
  try {
    const res = await fetch('/api/dashboard');
    const data = await res.json();
    state.dashboard = data;
    renderKpis(data);
    renderRotationChart(data.narratives || []);
    renderNarrativesTable(data.narratives || []);
    renderCoinsTable();
    renderPools();
    renderStudio(data.brief);
  } catch (err) {
    const banner = $('warning-banner');
    banner.textContent = `Failed to load dashboard: ${err.message}`;
    banner.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = '↻ Refresh';
  }
}

async function inspectWallet(address) {
  const status = $('wallet-status');
  const results = $('wallet-results');
  status.textContent = `Querying Solana Mainnet RPC & pricing holdings via CoinGecko for ${address}...`;
  status.classList.remove('hidden');
  results.classList.add('hidden');

  try {
    const res = await fetch(`/api/wallet?address=${encodeURIComponent(address)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    $('w-total-usd').textContent = fmtUsd(data.totalUsd);
    $('w-sol-bal').textContent = `${data.solBalance.toLocaleString()} SOL`;
    $('w-hhi').innerHTML = `${data.hhi.toLocaleString()} <span class="muted" style="font-size:11px;font-family:var(--sans)">${esc(data.concentrationLabel)}</span>`;
    $('w-token-count').textContent = String(data.totalTokenAccounts);

    const colors = ['#14F195', '#9945FF', '#38BDF8', '#8DC63F', '#F59E0B', '#F43F5E', '#A78BFA'];
    const bar = $('w-alloc-bar');
    bar.innerHTML = (data.positions || [])
      .filter((p) => p.weightPct > 0.5)
      .slice(0, 7)
      .map(
        (p, idx) =>
          `<div class="alloc-seg" style="width:${p.weightPct}%;background:${colors[idx % colors.length]}" title="${esc(p.symbol)}: ${p.weightPct}%"></div>`
      )
      .join('');

    $('wallet-tbody').innerHTML = (data.positions || [])
      .map(
        (p) => `<tr>
        <td>
          <strong>${esc(p.symbol)}</strong>
          <div class="coin-sym">${esc(p.name)}</div>
        </td>
        <td class="num">${p.amount.toLocaleString()}</td>
        <td class="num">${p.priced ? fmtUsd(p.priceUsd) : '<span class="muted">Unpriced</span>'}</td>
        <td class="num ${pctClass(p.change24hPct)}">${p.priced ? fmtPct(p.change24hPct) : '—'}</td>
        <td class="num">${p.priced ? fmtUsd(p.valueUsd) : '—'}</td>
        <td class="num">${p.weightPct ? `${p.weightPct.toFixed(1)}%` : '—'}</td>
      </tr>`
      )
      .join('');

    status.innerHTML = `Verified live on Solana Mainnet · <a class="ext-link" href="${esc(data.solscanUrl)}" target="_blank" rel="noopener">View on Solscan ↗</a>`;
    results.classList.remove('hidden');
  } catch (err) {
    status.textContent = `Wallet lookup error: ${err.message}`;
  }
}

async function connectSolanaWallet() {
  const provider = window.phantom?.solana || window.solana || window.solflare;
  if (!provider) {
    switchTab('wallet');
    const status = $('wallet-status');
    status.textContent =
      'No browser Solana wallet (Phantom / Solflare) detected — paste any Solana public address below or click a demo address to inspect live on-chain balances.';
    status.classList.remove('hidden');
    return;
  }
  try {
    const resp = await provider.connect();
    const pubkey = resp?.publicKey?.toString() || provider.publicKey?.toString();
    if (pubkey) {
      state.connectedWallet = pubkey;
      $('connect-wallet-btn').textContent = `${pubkey.slice(0, 4)}…${pubkey.slice(-4)} ✓`;
      $('wallet-input').value = pubkey;
      switchTab('wallet');
      await inspectWallet(pubkey);
    }
  } catch (err) {
    console.warn('Wallet connection cancelled:', err);
  }
}

function switchTab(tabName) {
  document.querySelectorAll('#main-tabs .tab').forEach((t) => {
    const active = t.dataset.tab === tabName;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.panel-view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${tabName}`);
  });
}

function initEvents() {
  document.querySelectorAll('#main-tabs .tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('refresh-btn').addEventListener('click', loadDashboard);
  $('connect-wallet-btn').addEventListener('click', connectSolanaWallet);

  $('coin-search').addEventListener('input', (e) => {
    state.coinFilter = e.target.value;
    renderCoinsTable();
  });

  $('pool-source-toggle').querySelectorAll('.seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('pool-source-toggle').querySelectorAll('.seg').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.poolSource = btn.dataset.source;
      renderPools();
    });
  });

  $('pool-verdict-filter').querySelectorAll('.seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('pool-verdict-filter').querySelectorAll('.seg').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.poolVerdict = btn.dataset.verdict;
      renderPools();
    });
  });

  $('wallet-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const addr = $('wallet-input').value.trim();
    if (addr) inspectWallet(addr);
  });

  document.querySelectorAll('.demo-wallets .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('wallet-input').value = btn.dataset.addr;
      inspectWallet(btn.dataset.addr);
    });
  });

  $('copy-thread-btn').addEventListener('click', () => {
    const text = (state.dashboard?.brief?.thread || []).join('\n\n---\n\n');
    navigator.clipboard.writeText(text);
    $('copy-thread-btn').textContent = 'Copied All ✓';
    setTimeout(() => ($('copy-thread-btn').textContent = 'Copy All 5 Posts'), 1500);
  });

  $('copy-md-btn').addEventListener('click', () => {
    navigator.clipboard.writeText(state.dashboard?.brief?.markdown || '');
    $('copy-md-btn').textContent = 'Copied ✓';
    setTimeout(() => ($('copy-md-btn').textContent = 'Copy MD'), 1500);
  });

  $('download-md-btn').addEventListener('click', () => {
    const md = state.dashboard?.brief?.markdown || '';
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `soltail-brief-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
  });

  $('embed-selector').querySelectorAll('.seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('embed-selector').querySelectorAll('.seg').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.embedKind = btn.dataset.embed;
      updateEmbedCode();
    });
  });

  $('copy-embed-btn').addEventListener('click', () => {
    navigator.clipboard.writeText($('embed-code').textContent);
    $('copy-embed-btn').textContent = 'Copied ✓';
    setTimeout(() => ($('copy-embed-btn').textContent = 'Copy Embed Code'), 1500);
  });
}

// Check ?embed=narratives|pools mode
const params = new URLSearchParams(window.location.search);
const embedMode = params.get('embed');
if (embedMode === 'narratives' || embedMode === 'pools') {
  document.body.classList.add('embed-mode');
  switchTab(embedMode);
}

initEvents();
loadDashboard();
