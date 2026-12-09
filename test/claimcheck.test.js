/**
 * Tests for claimcheck.js — run with:  node --test test/
 * Fixtures are shaped exactly like CoinGecko /coins/markets entries.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseClaim, verifyClaim, parseMoney } = require('../claimcheck.js');

const TOKENS = [
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'bonk', symbol: 'BONK', name: 'Bonk' },
  { id: 'jupiter-exchange-solana', symbol: 'JUP', name: 'Jupiter' },
  { id: 'dogwifcoin', symbol: 'WIF', name: 'dogwifhat' }
];

// Fixture: a CoinGecko /coins/markets row (values fixed for the test).
const BONK = {
  id: 'bonk', symbol: 'bonk', name: 'Bonk',
  current_price: 0.00001234,
  price_change_percentage_24h: 3.21,
  price_change_percentage_7d_in_currency: 38.4,
  market_cap: 950_000_000,
  total_volume: 88_000_000,
  market_cap_rank: 82
};
const SOL = {
  id: 'solana', symbol: 'sol', name: 'Solana',
  current_price: 182.45,
  price_change_percentage_24h: -1.8,
  price_change_percentage_7d_in_currency: 6.2,
  market_cap: 105_000_000_000,
  total_volume: 3_400_000_000,
  market_cap_rank: 5
};

test('parseMoney handles suffixes and commas', () => {
  assert.strictEqual(parseMoney('1.2B'), 1.2e9);
  assert.strictEqual(parseMoney('300M'), 300e6);
  assert.strictEqual(parseMoney('45k'), 45e3);
  assert.strictEqual(parseMoney('1,234.5'), 1234.5);
  assert.strictEqual(parseMoney('abc'), null);
});

test('parses a weekly percentage claim with direction', () => {
  const c = parseClaim('BONK is up 40% this week', TOKENS);
  assert.ok(c);
  assert.strictEqual(c.token.symbol, 'BONK');
  assert.strictEqual(c.metric, 'pct7d');
  assert.strictEqual(c.value, 40);
});

test('parses a "down" claim as negative 24h change', () => {
  const c = parseClaim('SOL is down 2% today', TOKENS);
  assert.strictEqual(c.metric, 'pct24h');
  assert.strictEqual(c.value, -2);
});

test('parses a price claim', () => {
  const c = parseClaim('SOL is trading at $180', TOKENS);
  assert.strictEqual(c.metric, 'price');
  assert.strictEqual(c.value, 180);
});

test('parses a market cap claim with suffix', () => {
  const c = parseClaim("JUP's market cap is $1.2B", TOKENS);
  assert.strictEqual(c.metric, 'marketcap');
  assert.strictEqual(c.value, 1.2e9);
});

test('parses a volume claim', () => {
  const c = parseClaim('WIF volume is $300M today', TOKENS);
  assert.strictEqual(c.metric, 'volume');
  assert.strictEqual(c.value, 300e6);
});

test('parses a rank claim', () => {
  const c = parseClaim('SOL is ranked #5 by market cap', TOKENS);
  assert.strictEqual(c.metric, 'rank');
  assert.strictEqual(c.value, 5);
});

test('returns null when there is no known token or no number', () => {
  assert.strictEqual(parseClaim('Bitcoin is great', TOKENS), null);
  assert.strictEqual(parseClaim('BONK to the moon', TOKENS), null);
  assert.strictEqual(parseClaim('', TOKENS), null);
});

test('verifies a true weekly claim within tolerance', () => {
  const c = parseClaim('BONK is up 40% this week', TOKENS); // actual 38.4
  const r = verifyClaim(c, BONK);
  assert.strictEqual(r.status, 'verified');
  assert.strictEqual(r.actual, 38.4);
});

test('flags an exaggerated weekly claim', () => {
  const c = parseClaim('BONK is up 90% this week', TOKENS);
  const r = verifyClaim(c, BONK);
  assert.strictEqual(r.status, 'flagged');
});

test('flags a wrong-direction claim', () => {
  const c = parseClaim('SOL is up 5% today', TOKENS); // actual -1.8
  const r = verifyClaim(c, SOL);
  assert.strictEqual(r.status, 'flagged');
});

test('verifies a price claim within 5% relative tolerance', () => {
  const c = parseClaim('SOL is trading at $180', TOKENS); // actual 182.45
  assert.strictEqual(verifyClaim(c, SOL).status, 'verified');
  const c2 = parseClaim('SOL is trading at $250', TOKENS);
  assert.strictEqual(verifyClaim(c2, SOL).status, 'flagged');
});

test('verifies market cap and rank claims', () => {
  assert.strictEqual(verifyClaim(parseClaim("BONK's market cap is $950M", TOKENS), BONK).status, 'verified');
  assert.strictEqual(verifyClaim(parseClaim('SOL is ranked #5 by market cap', TOKENS), SOL).status, 'verified');
  assert.strictEqual(verifyClaim(parseClaim('SOL is ranked #2 by market cap', TOKENS), SOL).status, 'flagged');
});

test('missing live metric is unverifiable, never guessed', () => {
  const broken = { ...BONK, price_change_percentage_7d_in_currency: null, price_change_percentage_7d: undefined };
  const c = parseClaim('BONK is up 40% this week', TOKENS);
  const r = verifyClaim(c, broken);
  assert.strictEqual(r.status, 'unverifiable');
  assert.strictEqual(r.actual, null);
});
