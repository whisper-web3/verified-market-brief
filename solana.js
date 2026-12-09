/*
 * Solana onchain supply check — real Solana mainnet data, read live.
 *
 * Queries the public Solana mainnet JSON-RPC endpoint
 * (https://api.mainnet-beta.solana.com) from the browser:
 *   - SPL tokens (JUP, BONK, PYTH): getTokenSupply for the token's mint
 *   - Native SOL: getSupply (total / circulating, in lamports -> SOL).
 *     Wrapped SOL is deliberately NOT used: SOL itself is the native asset.
 *
 * Shared by the browser app (window.SolanaOnchain) and the Node tests
 * (module.exports), same UMD style as the verdict logic.
 *
 * Honesty rules baked in:
 *  - Only the four Solana presets are covered. Any other coin returns an
 *    explicit "unsupported" result — never a guessed mint or figure.
 *  - An RPC error, HTTP failure, rate limit or malformed response returns
 *    { ok: false, error: ... } with NO supply figure. Nothing is invented,
 *    and the caller keeps its CoinGecko verdict standing.
 *  - Every successful figure carries the RPC context slot it was read at.
 */
(function (global) {
  'use strict';

  var RPC_URL = 'https://api.mainnet-beta.solana.com';
  var LAMPORTS_PER_SOL = 1000000000;

  // CoinGecko coin id -> Solana mint. SOL is native (mint: null).
  var TOKENS = {
    'solana': { symbol: 'SOL', name: 'Solana', mint: null, native: true },
    'jupiter-exchange-solana': {
      symbol: 'JUP', name: 'Jupiter', native: false,
      mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
    },
    'bonk': {
      symbol: 'BONK', name: 'Bonk', native: false,
      mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    },
    'pyth-network': {
      symbol: 'PYTH', name: 'Pyth Network', native: false,
      mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3'
    }
  };

  function tokenFor(coinId) {
    return Object.prototype.hasOwnProperty.call(TOKENS, coinId) ? TOKENS[coinId] : null;
  }

  function isSupported(coinId) { return tokenFor(coinId) !== null; }

  function methodFor(coinId) {
    var t = tokenFor(coinId);
    if (!t) return null;
    return t.native ? 'getSupply' : 'getTokenSupply';
  }

  /* JSON-RPC request body for a coin, or null if the coin is not covered. */
  function buildRequest(coinId, id) {
    var t = tokenFor(coinId);
    if (!t) return null;
    return {
      jsonrpc: '2.0',
      id: id == null ? 1 : id,
      method: methodFor(coinId),
      params: t.native ? [] : [t.mint]
    };
  }

  function groupDigits(intPart) {
    return String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /*
   * Format a supply given as a decimal string (SPL uiAmountString) or a
   * number (SOL after lamport conversion): thousands separators, trailing
   * fractional zeros trimmed, never rounded up into a different figure.
   */
  function formatSupply(value) {
    if (value == null) return null;
    var s = String(value).trim();
    if (!/^-?\d+(\.\d+)?$/.test(s)) {
      var n = Number(value);
      if (!isFinite(n)) return null;
      s = n.toFixed(9);
    }
    var neg = s.charAt(0) === '-';
    if (neg) s = s.slice(1);
    var parts = s.split('.');
    var frac = (parts[1] || '').replace(/0+$/, '');
    return (neg ? '-' : '') + groupDigits(parts[0]) + (frac ? '.' + frac : '');
  }

  function failure(coinId, message, extra) {
    var t = tokenFor(coinId);
    var out = {
      ok: false,
      coinId: coinId,
      symbol: t ? t.symbol : null,
      mint: t ? t.mint : null,
      native: t ? t.native : false,
      method: methodFor(coinId),
      slot: null,
      supply: null,
      supplyFormatted: null,
      error: message
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    }
    return out;
  }

  /*
   * Parse a JSON-RPC response payload for a coin into a supply result.
   * Pure function — the tests feed it mocked payloads shaped exactly like
   * real Solana RPC responses. Any shape we do not recognise is an honest
   * failure, never a number.
   */
  function parseResponse(coinId, payload) {
    var t = tokenFor(coinId);
    if (!t) {
      return failure(coinId,
        'Solana onchain check covers the four Solana presets (SOL, JUP, BONK, PYTH); ' +
        'no onchain figure is shown for this coin.',
        { unsupported: true });
    }
    if (!payload || typeof payload !== 'object') {
      return failure(coinId, 'Solana RPC returned an unreadable response.');
    }
    if (payload.error) {
      var msg = payload.error.message || JSON.stringify(payload.error);
      return failure(coinId, 'Solana RPC error: ' + msg);
    }
    var result = payload.result;
    if (!result || typeof result !== 'object' || !result.value ||
        !result.context || typeof result.context.slot !== 'number') {
      return failure(coinId, 'Solana RPC response was missing the supply value or slot.');
    }
    var slot = result.context.slot;
    var v = result.value;

    if (t.native) {
      // getSupply: lamports. 1 SOL = 1,000,000,000 lamports.
      if (typeof v.total !== 'number' || typeof v.circulating !== 'number') {
        return failure(coinId, 'Solana RPC getSupply response was missing total/circulating lamports.');
      }
      var totalSol = v.total / LAMPORTS_PER_SOL;
      var circulatingSol = v.circulating / LAMPORTS_PER_SOL;
      return {
        ok: true,
        coinId: coinId,
        symbol: t.symbol,
        mint: null,
        native: true,
        method: 'getSupply',
        slot: slot,
        decimals: 9,
        supply: circulatingSol,
        supplyFormatted: formatSupply(circulatingSol.toFixed(9)),
        circulating: circulatingSol,
        circulatingFormatted: formatSupply(circulatingSol.toFixed(9)),
        total: totalSol,
        totalFormatted: formatSupply(totalSol.toFixed(9)),
        error: null
      };
    }

    // getTokenSupply: value = { amount, decimals, uiAmount, uiAmountString }.
    // uiAmountString is the exact decimal string; prefer it over uiAmount.
    var uiString = typeof v.uiAmountString === 'string' && v.uiAmountString !== ''
      ? v.uiAmountString
      : (typeof v.uiAmount === 'number' ? String(v.uiAmount) : null);
    if (uiString === null || !isFinite(Number(uiString))) {
      return failure(coinId, 'Solana RPC getTokenSupply response was missing a usable supply amount.');
    }
    return {
      ok: true,
      coinId: coinId,
      symbol: t.symbol,
      mint: t.mint,
      native: false,
      method: 'getTokenSupply',
      slot: slot,
      decimals: typeof v.decimals === 'number' ? v.decimals : null,
      supply: Number(uiString),
      supplyFormatted: formatSupply(uiString),
      error: null
    };
  }

  /* One plain-language line describing a result, for receipts and reports. */
  function summaryLine(result) {
    if (!result) return 'Solana onchain check unavailable right now. The CoinGecko figures still stand.';
    if (result.ok && result.native) {
      return 'Onchain SOL supply: ' + result.circulatingFormatted + ' SOL circulating of ' +
        result.totalFormatted + ' SOL total — read live from Solana mainnet RPC (' +
        result.method + ', slot ' + result.slot + ').';
    }
    if (result.ok) {
      return 'Onchain supply: ' + result.supplyFormatted + ' ' + result.symbol +
        ' — read live from Solana mainnet RPC (' + result.method + ', slot ' + result.slot + ').';
    }
    if (result.unsupported) return result.error;
    return 'Solana onchain check unavailable right now (' + result.error +
      '). The CoinGecko figures still stand.';
  }

  /*
   * Fetch the onchain supply for a coin. Never throws and never invents:
   * every failure path resolves to { ok: false, error: ... }.
   * fetchImpl is injectable so the Node tests can mock the network.
   */
  function fetchSupply(coinId, fetchImpl) {
    var t = tokenFor(coinId);
    if (!t) {
      return Promise.resolve(parseResponse(coinId, null));
    }
    var doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!doFetch) {
      return Promise.resolve(failure(coinId, 'no fetch implementation available in this environment'));
    }
    var request;
    try {
      request = doFetch(RPC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildRequest(coinId))
      });
    } catch (e) {
      return Promise.resolve(failure(coinId, 'network error (' + e.message + ')'));
    }
    return Promise.resolve(request).then(function (res) {
      if (!res || !res.ok) {
        var status = res ? res.status : 'unknown';
        return failure(coinId, 'HTTP ' + status + (status === 429
          ? ' — Solana public RPC rate limit hit. Wait a moment and try again.'
          : ' from Solana mainnet RPC'));
      }
      return res.json().then(function (payload) {
        return parseResponse(coinId, payload);
      }, function () {
        return failure(coinId, 'Solana RPC returned invalid JSON.');
      });
    }).catch(function (e) {
      return failure(coinId, 'network error (' + (e && e.message ? e.message : 'unreachable') + ')');
    });
  }

  var api = {
    RPC_URL: RPC_URL,
    LAMPORTS_PER_SOL: LAMPORTS_PER_SOL,
    TOKENS: TOKENS,
    tokenFor: tokenFor,
    isSupported: isSupported,
    methodFor: methodFor,
    buildRequest: buildRequest,
    formatSupply: formatSupply,
    parseResponse: parseResponse,
    summaryLine: summaryLine,
    fetchSupply: fetchSupply
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.SolanaOnchain = api;
})(typeof window !== 'undefined' ? window : globalThis);
