/**
 * claimcheck.js — parsing + verification logic for the "Claim Check" strip.
 *
 * Shared between the browser app (window.ClaimCheck) and the Node test suite
 * (module.exports). Pure functions only: no network, no DOM.
 *
 * A claim is a sentence containing a number about a token, e.g.:
 *   "BONK is up 40% this week"
 *   "SOL is trading at $182"
 *   "JUP's market cap is $1.2B"
 *   "WIF volume is $300M today"
 *
 * verifyClaim compares the parsed claim against a CoinGecko /coins/markets
 * entry and returns verified / flagged / unverifiable with the live figure.
 */
(function (global) {
  'use strict';

  var SUFFIX_MULT = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };

  function parseMoney(str) {
    if (str == null) return null;
    var m = String(str).replace(/,/g, '').match(/(-?[\d.]+)\s*([kmbt])?/i);
    if (!m) return null;
    var v = parseFloat(m[1]);
    if (isNaN(v)) return null;
    if (m[2]) v *= SUFFIX_MULT[m[2].toLowerCase()];
    return v;
  }

  /**
   * Parse a claim sentence.
   * knownTokens: array of { id, symbol, name } used to find the token mention.
   * Returns null if no token or no number is found, else:
   * { token, metric, value, direction, raw }
   * metric: 'pct24h' | 'pct7d' | 'price' | 'marketcap' | 'volume' | 'rank'
   */
  function parseClaim(text, knownTokens) {
    if (!text || typeof text !== 'string') return null;
    var lower = text.toLowerCase();

    // --- find token (longest match wins, symbols matched on word boundary) ---
    var token = null;
    (knownTokens || []).forEach(function (t) {
      var symHit = new RegExp('\\b' + escapeRe(t.symbol) + '\\b', 'i').test(text);
      var nameHit = lower.indexOf(t.name.toLowerCase()) !== -1;
      if ((symHit || nameHit) && (!token || t.name.length > token.name.length)) token = t;
    });
    if (!token) return null;

    // --- percentage change claims ---
    var pct = text.match(/(-?[\d.]+)\s*%/);
    if (pct) {
      var val = parseFloat(pct[1]);
      var week = /\b(week|7\s*d|7-day|seven days)\b/i.test(text);
      var day = /\b(today|24\s*h|24-hour|past day|this day)\b/i.test(text);
      var metric = week ? 'pct7d' : 'pct24h';
      if (day && !week) metric = 'pct24h';
      // direction words: "up 40%" means +40; "down 12%" means -12
      var dir = null;
      if (/\b(up|gained|grew|rallied|jumped|rose|soared|pumped)\b/i.test(text)) dir = 1;
      if (/\b(down|dropped|fell|lost|dumped|crashed|slid)\b/i.test(text)) dir = -1;
      if (dir !== null && val > 0) val = val * dir;
      return { token: token, metric: metric, value: val, raw: text };
    }

    // --- rank claim: "#3", "ranked 5", "number 4" ---
    var rank = text.match(/(?:#|rank(?:ed)?\s*(?:at\s*)?|number\s*)(\d{1,5})\b/i);
    if (rank && /(#|rank|largest|biggest)/i.test(text)) {
      return { token: token, metric: 'rank', value: parseInt(rank[1], 10), raw: text };
    }

    // --- money claims: decide metric by keywords ---
    var money = text.match(/\$\s*([\d.,]+\s*[kmbt]?)/i);
    if (money) {
      var amount = parseMoney(money[1]);
      if (amount === null) return null;
      var metric2 = 'price';
      if (/\b(market\s*cap|mcap|valuation|worth|valued)\b/i.test(text)) metric2 = 'marketcap';
      else if (/\b(volume|vol|traded|trading volume)\b/i.test(text)) metric2 = 'volume';
      return { token: token, metric: metric2, value: amount, raw: text };
    }

    return null;
  }

  function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function actualFor(metric, coin) {
    switch (metric) {
      case 'pct24h': return coin.price_change_percentage_24h;
      case 'pct7d':
        return coin.price_change_percentage_7d_in_currency != null
          ? coin.price_change_percentage_7d_in_currency
          : (coin.price_change_percentage_7d != null ? coin.price_change_percentage_7d : null);
      case 'price': return coin.current_price;
      case 'marketcap': return coin.market_cap;
      case 'volume': return coin.total_volume;
      case 'rank': return coin.market_cap_rank;
      default: return null;
    }
  }

  var METRIC_LABEL = {
    pct24h: '24h change',
    pct7d: '7d change',
    price: 'price',
    marketcap: 'market cap',
    volume: '24h volume',
    rank: 'market cap rank'
  };

  /**
   * Verify a parsed claim against a CoinGecko /coins/markets entry.
   * Tolerances: percentage claims ±2.5 points; money claims ±5% relative;
   * rank must match exactly. Returns { status, message, actual, claimed }.
   */
  function verifyClaim(claim, coin) {
    if (!claim || !coin) {
      return { status: 'unverifiable', message: 'Missing claim or live data.', actual: null, claimed: claim ? claim.value : null };
    }
    var actual = actualFor(claim.metric, coin);
    if (actual == null || (typeof actual === 'number' && isNaN(actual))) {
      return {
        status: 'unverifiable',
        message: 'CoinGecko did not return a live ' + METRIC_LABEL[claim.metric] + ' for ' + claim.token.symbol + ' — cannot verify.',
        actual: null, claimed: claim.value
      };
    }
    var ok;
    if (claim.metric === 'rank') {
      ok = Math.round(actual) === Math.round(claim.value);
    } else if (claim.metric === 'pct24h' || claim.metric === 'pct7d') {
      ok = Math.abs(actual - claim.value) <= 2.5;
    } else {
      ok = Math.abs(actual - claim.value) / Math.max(Math.abs(actual), 1e-12) <= 0.05;
    }
    return {
      status: ok ? 'verified' : 'flagged',
      message: ok
        ? 'Matches live CoinGecko data.'
        : 'Does NOT match live CoinGecko data.',
      actual: actual,
      claimed: claim.value,
      metric: claim.metric,
      label: METRIC_LABEL[claim.metric]
    };
  }

  var api = { parseClaim: parseClaim, verifyClaim: verifyClaim, parseMoney: parseMoney, METRIC_LABEL: METRIC_LABEL };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ClaimCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
