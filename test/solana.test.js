/*
 * Solana onchain supply tests. Run: node --test test/solana.test.js
 * All RPC payloads are MOCKED fixtures shaped exactly like real Solana
 * mainnet JSON-RPC responses — no network is touched, and no fixture
 * number here is claimed as a live figure.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const S = require('../solana.js');

// Mocked getTokenSupply response (shape: result.context.slot + result.value).
const JUP_PAYLOAD = {
  jsonrpc: '2.0',
  result: {
    context: { apiVersion: '2.0.0', slot: 310000001 },
    value: { amount: '7000000000000000', decimals: 6, uiAmount: 7000000000, uiAmountString: '7000000000' }
  },
  id: 1
};

// Mocked getSupply response: total/circulating in lamports.
const SOL_PAYLOAD = {
  jsonrpc: '2.0',
  result: {
    context: { apiVersion: '2.0.0', slot: 310000002 },
    value: {
      total: 612345678901234567,
      circulating: 543210987654321098,
      nonCirculating: 69134691234513469,
      nonCirculatingAccounts: []
    }
  },
  id: 1
};

test('the four presets map to the verified mints; SOL is native', () => {
  assert.strictEqual(S.TOKENS['jupiter-exchange-solana'].mint, 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN');
  assert.strictEqual(S.TOKENS['bonk'].mint, 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263');
  assert.strictEqual(S.TOKENS['pyth-network'].mint, 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3');
  assert.strictEqual(S.TOKENS['solana'].mint, null);
  assert.strictEqual(S.TOKENS['solana'].native, true);
  assert.strictEqual(S.isSupported('raydium'), false);
});

test('buildRequest uses getTokenSupply with the mint for SPL tokens', () => {
  const req = S.buildRequest('bonk');
  assert.strictEqual(req.method, 'getTokenSupply');
  assert.deepStrictEqual(req.params, ['DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263']);
  assert.strictEqual(req.jsonrpc, '2.0');
});

test('buildRequest uses getSupply for native SOL, never wrapped SOL', () => {
  const req = S.buildRequest('solana');
  assert.strictEqual(req.method, 'getSupply');
  assert.deepStrictEqual(req.params, []);
  assert.ok(!JSON.stringify(req).includes('So11111111111111111111111111111111111111112'));
});

test('buildRequest returns null for coins outside the four presets', () => {
  assert.strictEqual(S.buildRequest('bitcoin'), null);
  assert.strictEqual(S.methodFor('bitcoin'), null);
});

test('parseResponse reads SPL uiAmountString, decimals and slot', () => {
  const r = S.parseResponse('jupiter-exchange-solana', JUP_PAYLOAD);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.symbol, 'JUP');
  assert.strictEqual(r.supply, 7000000000);
  assert.strictEqual(r.supplyFormatted, '7,000,000,000');
  assert.strictEqual(r.decimals, 6);
  assert.strictEqual(r.slot, 310000001);
  assert.strictEqual(r.method, 'getTokenSupply');
});

test('parseResponse converts SOL lamports to SOL for total and circulating', () => {
  const r = S.parseResponse('solana', SOL_PAYLOAD);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.native, true);
  assert.strictEqual(r.method, 'getSupply');
  assert.strictEqual(r.slot, 310000002);
  // 543210987654321098 lamports / 1e9, within float precision of the fixture.
  assert.ok(Math.abs(r.circulating - 543210987.6543211) < 0.001);
  assert.ok(Math.abs(r.total - 612345678.9012346) < 0.001);
  assert.match(r.circulatingFormatted, /^543,210,987/);
  assert.match(r.totalFormatted, /^612,345,678/);
});

test('an RPC error payload is an honest failure with no supply figure', () => {
  const r = S.parseResponse('bonk', {
    jsonrpc: '2.0',
    error: { code: -32602, message: 'Invalid param: WrongSize' },
    id: 1
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.supply, null);
  assert.match(r.error, /Solana RPC error/);
  assert.match(S.summaryLine(r), /unavailable right now/);
  assert.match(S.summaryLine(r), /CoinGecko figures still stand/);
});

test('malformed payloads never produce a number', () => {
  [null, undefined, {}, { result: {} }, { result: { context: { slot: 1 }, value: {} } }]
    .forEach((payload) => {
      const r = S.parseResponse('pyth-network', payload);
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.supply, null);
      assert.ok(r.error);
    });
});

test('unsupported coins get the honest presets-only note', () => {
  const r = S.parseResponse('raydium', JUP_PAYLOAD);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.unsupported, true);
  assert.match(S.summaryLine(r), /covers the four Solana presets/);
});

test('formatSupply groups digits and trims trailing zeros without rounding up', () => {
  assert.strictEqual(S.formatSupply('93000000000000'), '93,000,000,000,000');
  assert.strictEqual(S.formatSupply('1234567.500000'), '1,234,567.5');
  assert.strictEqual(S.formatSupply('0.000001'), '0.000001');
  assert.strictEqual(S.formatSupply('not-a-number'), null);
  assert.strictEqual(S.formatSupply(null), null);
});

test('summaryLine names the method and slot the figure was read at', () => {
  const spl = S.summaryLine(S.parseResponse('jupiter-exchange-solana', JUP_PAYLOAD));
  assert.match(spl, /7,000,000,000 JUP/);
  assert.match(spl, /getTokenSupply, slot 310000001/);
  const sol = S.summaryLine(S.parseResponse('solana', SOL_PAYLOAD));
  assert.match(sol, /circulating of/);
  assert.match(sol, /getSupply, slot 310000002/);
});

test('fetchSupply POSTs the JSON-RPC request to Solana mainnet (mocked fetch)', async () => {
  let seen = null;
  const mockFetch = (url, opts) => {
    seen = { url, opts };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JUP_PAYLOAD) });
  };
  const r = await S.fetchSupply('jupiter-exchange-solana', mockFetch);
  assert.strictEqual(seen.url, 'https://api.mainnet-beta.solana.com');
  assert.strictEqual(seen.opts.method, 'POST');
  const body = JSON.parse(seen.opts.body);
  assert.strictEqual(body.method, 'getTokenSupply');
  assert.deepStrictEqual(body.params, ['JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN']);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.slot, 310000001);
});

test('fetchSupply turns HTTP 429 and network failure into honest errors', async () => {
  const rateLimited = await S.fetchSupply('bonk', () =>
    Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({}) }));
  assert.strictEqual(rateLimited.ok, false);
  assert.strictEqual(rateLimited.supply, null);
  assert.match(rateLimited.error, /rate limit/);

  const offline = await S.fetchSupply('bonk', () => Promise.reject(new Error('Failed to fetch')));
  assert.strictEqual(offline.ok, false);
  assert.strictEqual(offline.supply, null);
  assert.match(offline.error, /network error/);
});

test('fetchSupply never calls the network for unsupported coins', async () => {
  let called = false;
  const r = await S.fetchSupply('bitcoin', () => { called = true; return Promise.reject(new Error('x')); });
  assert.strictEqual(called, false);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.unsupported, true);
});
