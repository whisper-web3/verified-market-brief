/**
 * app.js — Verified Market Brief.
 * All data comes live from the CoinGecko public API, fetched in the browser.
 * If a fetch fails (offline / rate limit / API down) the UI says so plainly.
 * Nothing on this page is ever estimated, cached-silently, or invented.
 */
(function () {
  'use strict';

  var API = 'https://api.coingecko.com/api/v3';

  // Solana-ecosystem starter list (CoinGecko ids). Any other coin can be
  // found through the search box, which uses the live /search endpoint.
  var KNOWN_TOKENS = [
    { id: 'solana', symbol: 'SOL', name: 'Solana' },
    { id: 'jupiter-exchange-solana', symbol: 'JUP', name: 'Jupiter' },
    { id: 'bonk', symbol: 'BONK', name: 'Bonk' },
    { id: 'dogwifcoin', symbol: 'WIF', name: 'dogwifhat' },
    { id: 'pyth-network', symbol: 'PYTH', name: 'Pyth Network' },
    { id: 'jito-governance-token', symbol: 'JTO', name: 'Jito' },
    { id: 'raydium', symbol: 'RAY', name: 'Raydium' },
    { id: 'orca', symbol: 'ORCA', name: 'Orca' },
    { id: 'drift-protocol', symbol: 'DRIFT', name: 'Drift Protocol' },
    { id: 'marinade', symbol: 'MNDE', name: 'Marinade' },
    { id: 'helium', symbol: 'HNT', name: 'Helium' },
    { id: 'render-token', symbol: 'RENDER', name: 'Render' }
  ];

  var $ = function (id) { return document.getElementById(id); };
  var SOL = window.SolanaOnchain;
  var onchainCache = {}; // coinId -> Promise<onchain supply result>
  var currentCoin = null;   // last /coins/markets entry rendered
  var currentFetchedAt = null;

  // ---------- formatting ----------
  function fmtUSD(v, decimals) {
    if (v == null || isNaN(v)) return '—';
    if (Math.abs(v) >= 1) {
      return '$' + v.toLocaleString('en-US', { minimumFractionDigits: decimals != null ? decimals : 2, maximumFractionDigits: decimals != null ? decimals : 2 });
    }
    return '$' + v.toPrecision(4);
  }
  function fmtBig(v) {
    if (v == null || isNaN(v)) return '—';
    var abs = Math.abs(v);
    if (abs >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
    if (abs >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return '$' + (v / 1e3).toFixed(2) + 'K';
    return fmtUSD(v);
  }
  function fmtPct(v) {
    if (v == null || isNaN(v)) return '—';
    return (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
  }
  function stamp(d) {
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' local';
  }

  // ---------- API ----------
  function apiGet(path) {
    return fetch(API + path, { headers: { 'Accept': 'application/json' } }).then(function (res) {
      if (res.status === 429) {
        var e = new Error('CoinGecko rate limit hit (HTTP 429). Wait ~60 seconds and try again — free public API limits are shared.');
        e.rateLimit = true;
        throw e;
      }
      if (!res.ok) throw new Error('CoinGecko API error: HTTP ' + res.status + ' on ' + path);
      return res.json();
    });
  }

  function showBanner(msg) {
    var b = $('apiBanner');
    b.textContent = msg;
    b.classList.remove('hidden');
  }
  function hideBanner() { $('apiBanner').classList.add('hidden'); }

  function statHTML(label, value, cite) {
    return '<div class="stat"><div class="label">' + label + '</div><div class="value">' + value +
      '</div><div class="cite">' + cite + '</div></div>';
  }

  // ---------- market overview ----------
  function loadOverview() {
    var path = '/global';
    apiGet(path).then(function (json) {
      hideBanner();
      var d = json.data;
      var at = new Date();
      var cite = 'CoinGecko ' + path + ' · ' + stamp(at);
      $('overviewGrid').innerHTML =
        statHTML('Total market cap', fmtBig(d.total_market_cap.usd), cite) +
        statHTML('24h market cap change', '<span class="' + (d.market_cap_change_percentage_24h_usd >= 0 ? 'up' : 'down') + '">' + fmtPct(d.market_cap_change_percentage_24h_usd) + '</span>', cite) +
        statHTML('BTC dominance', d.market_cap_percentage.btc.toFixed(2) + '%', cite) +
        statHTML('SOL dominance', d.market_cap_percentage.sol != null ? d.market_cap_percentage.sol.toFixed(2) + '%' : '—', cite) +
        statHTML('24h volume', fmtBig(d.total_volume.usd), cite) +
        statHTML('Active cryptocurrencies', d.active_cryptocurrencies.toLocaleString('en-US'), cite);
      $('overviewSrc').textContent = 'Source: CoinGecko ' + path + ' · fetched ' + stamp(at);
    }).catch(function (err) {
      $('overviewGrid').innerHTML = '<div class="stat skeleton">Market overview unavailable right now. ' + err.message + '</div>';
      showBanner('Live data problem: ' + err.message + ' No numbers have been substituted — this tool would rather show nothing than show invented figures.');
    });
  }

  // ---------- token brief ----------
  function marketsPath(ids) {
    return '/coins/markets?vs_currency=usd&ids=' + encodeURIComponent(ids) +
      '&price_change_percentage=24h,7d&precision=full';
  }

  function loadBrief(id) {
    var path = marketsPath(id);
    apiGet(path).then(function (rows) {
      if (!rows || !rows.length) throw new Error('CoinGecko returned no market row for "' + id + '".');
      hideBanner();
      currentCoin = rows[0];
      currentFetchedAt = new Date();
      renderBrief(currentCoin, path, currentFetchedAt);
    }).catch(function (err) {
      showBanner('Could not load the brief: ' + err.message);
    });
  }

  function citeLine(path, at) {
    return 'Source: CoinGecko ' + path + ' · fetched ' + stamp(at);
  }

  function renderBrief(c, path, at) {
    var cite = citeLine(path, at);
    $('briefName').textContent = c.name;
    $('briefSymbol').textContent = c.symbol.toUpperCase() + '/USD';
    $('briefRank').textContent = c.market_cap_rank != null ? 'Rank #' + c.market_cap_rank : 'Unranked';
    $('briefPrice').textContent = fmtUSD(c.current_price, c.current_price >= 1 ? 2 : undefined);
    var p24 = c.price_change_percentage_24h;
    var p7 = c.price_change_percentage_7d_in_currency;
    $('briefGrid').innerHTML =
      statHTML('24h change', '<span class="' + (p24 >= 0 ? 'up' : 'down') + '">' + fmtPct(p24) + '</span>', cite) +
      statHTML('7d change', '<span class="' + (p7 >= 0 ? 'up' : 'down') + '">' + fmtPct(p7) + '</span>', cite) +
      statHTML('Market cap', fmtBig(c.market_cap), cite) +
      statHTML('24h volume', fmtBig(c.total_volume), cite) +
      statHTML('Circulating supply', c.circulating_supply != null ? Number(c.circulating_supply).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ' + c.symbol.toUpperCase() : '—', cite) +
      statHTML('All-time high', fmtUSD(c.ath) + (c.ath_change_percentage != null ? ' (' + fmtPct(c.ath_change_percentage) + ')' : ''), cite);
    $('briefFoot').textContent = cite + ' · Endpoint: ' + API + path;
    $('briefCard').classList.remove('hidden');

    var lines = [
      '📊 ' + c.name + ' (' + c.symbol.toUpperCase() + ') market brief',
      '',
      'Price: ' + fmtUSD(c.current_price, c.current_price >= 1 ? 2 : undefined),
      '24h: ' + fmtPct(p24) + ' · 7d: ' + fmtPct(p7),
      'Market cap: ' + fmtBig(c.market_cap) + ' (rank #' + (c.market_cap_rank != null ? c.market_cap_rank : '—') + ')',
      '24h volume: ' + fmtBig(c.total_volume),
      '',
      'Source: CoinGecko ' + path,
      'Fetched: ' + stamp(at) + '. Figures move — check the timestamp.'
    ];
    $('postText').value = lines.join('\n');
    $('postBox').classList.remove('hidden');
    attachOnchain(c);
  }

  /* Solana onchain supply tile on the brief card. Never blocks the brief:
   * if RPC is unreachable the tile says so and the CoinGecko figures stand. */
  function attachOnchain(c) {
    if (!SOL) return;
    var tile = document.createElement('div');
    tile.className = 'stat onchain-stat';
    tile.innerHTML = '<div class="label">Onchain supply (Solana)</div>' +
      '<div class="value">Checking Solana…</div>' +
      '<div class="cite">Solana mainnet RPC · ' + (SOL.methodFor(c.id) || 'presets only') + '</div>';
    $('briefGrid').appendChild(tile);
    var hit = onchainCache[c.id];
    if (!hit || Date.now() - hit.at > 60000) {
      hit = onchainCache[c.id] = { promise: SOL.fetchSupply(c.id), at: Date.now() };
    }
    hit.promise.then(function (result) {
      if (!tile.isConnected || !currentCoin || currentCoin.id !== c.id) return;
      var valueEl = tile.querySelector('.value');
      var citeEl = tile.querySelector('.cite');
      if (result.ok) {
        valueEl.textContent = result.supplyFormatted + ' ' + result.symbol +
          (result.native ? ' circulating' : '');
        citeEl.textContent = 'Read live from Solana mainnet RPC · ' + result.method +
          ' · slot ' + result.slot;
        $('postText').value += '\n' + SOL.summaryLine(result);
      } else {
        valueEl.textContent = result.unsupported ? '—' : 'Unavailable';
        citeEl.textContent = SOL.summaryLine(result);
      }
    });
  }

  // ---------- search ----------
  function searchCoins(q) {
    var path = '/search?query=' + encodeURIComponent(q);
    apiGet(path).then(function (json) {
      hideBanner();
      var box = $('searchResults');
      var coins = (json.coins || []).slice(0, 6);
      if (!coins.length) { box.innerHTML = '<p>No coins matched "' + q + '" on CoinGecko.</p>'; return; }
      box.innerHTML = '';
      coins.forEach(function (coin) {
        // keep claim-check aware of searched tokens too
        if (!KNOWN_TOKENS.some(function (t) { return t.id === coin.id; })) {
          KNOWN_TOKENS.push({ id: coin.id, symbol: coin.symbol.toUpperCase(), name: coin.name });
        }
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = coin.name + ' (' + coin.symbol.toUpperCase() + ')';
        b.addEventListener('click', function () { loadBrief(coin.id); });
        box.appendChild(b);
      });
    }).catch(function (err) { showBanner('Search failed: ' + err.message); });
  }

  // ---------- claim check ----------
  function runClaimCheck() {
    var text = $('claimInput').value.trim();
    var box = $('claimResult');
    box.classList.remove('hidden', 'verified', 'flagged', 'unverifiable');

    var claim = ClaimCheck.parseClaim(text, KNOWN_TOKENS);
    if (!claim) {
      box.classList.add('unverifiable');
      box.innerHTML = '<span class="stamp">Could not parse</span><br>We couldn\'t find a known token plus a number in that sentence. Try e.g. "BONK is up 40% this week" or "SOL is trading at $180". Tokens known here: the dropdown list, plus any coin you have searched for.';
      return;
    }
    var path = marketsPath(claim.token.id);
    box.classList.add('unverifiable');
    box.innerHTML = '<span class="stamp">Checking…</span><br>Fetching live ' + claim.token.symbol + ' data from CoinGecko.';
    apiGet(path).then(function (rows) {
      if (!rows || !rows.length) throw new Error('no market row returned');
      var at = new Date();
      var res = ClaimCheck.verifyClaim(claim, rows[0]);
      box.classList.remove('unverifiable');
      box.classList.add(res.status);
      var actualStr;
      if (res.actual == null) actualStr = 'not returned';
      else if (claim.metric === 'pct24h' || claim.metric === 'pct7d') actualStr = fmtPct(res.actual);
      else if (claim.metric === 'rank') actualStr = '#' + res.actual;
      else actualStr = fmtBig(res.actual) + ' (exact: ' + fmtUSD(res.actual) + ')';
      var stampTxt = res.status === 'verified' ? '✓ Verified' : (res.status === 'flagged' ? '✗ Flagged' : '? Unverifiable');
      box.innerHTML = '<span class="stamp">' + stampTxt + '</span><br>' +
        'Claim: "' + escapeHtml(text) + '"<br>' +
        'Live ' + claim.token.symbol + ' ' + (res.label || claim.metric) + ': <strong>' + actualStr + '</strong>. ' + res.message + '<br>' +
        '<span class="src">' + citeLine(path, at) + '</span>';
    }).catch(function (err) {
      box.classList.remove('unverifiable');
      box.classList.add('unverifiable');
      box.innerHTML = '<span class="stamp">? Unverifiable</span><br>Could not fetch live data to check this claim (' + err.message + '). An unchecked claim is not a verified one — do not post it as fact.';
    });
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  // ---------- wiring ----------
  function init() {
    var now = new Date();
    $('dateline').innerHTML = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
      '<br>Edition generated live in your browser';

    var sel = $('tokenSelect');
    KNOWN_TOKENS.forEach(function (t) {
      var o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name + ' (' + t.symbol + ')';
      sel.appendChild(o);
    });

    $('refreshBtn').addEventListener('click', function () { loadBrief(sel.value); });
    sel.addEventListener('change', function () { loadBrief(sel.value); });
    $('searchBtn').addEventListener('click', function () {
      var q = $('tokenSearch').value.trim();
      if (q) searchCoins(q);
    });
    $('tokenSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('searchBtn').click(); });
    $('copyBtn').addEventListener('click', function () {
      $('postText').select();
      var done = function () { $('copyBtn').textContent = 'Copied ✓'; setTimeout(function () { $('copyBtn').textContent = 'Copy post'; }, 1600); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText($('postText').value).then(done, function () { document.execCommand('copy'); done(); });
      } else { document.execCommand('copy'); done(); }
    });
    $('claimBtn').addEventListener('click', runClaimCheck);
    $('claimInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') runClaimCheck(); });

    loadOverview();
    loadBrief(sel.value);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
