const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { Deposit } = require('../dist/models');
const { sendDeposit, checkDeposit } = require('../dist/controllers/controller');

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('deposit IDs remain unique UUIDv4 values and API requests preserve their contract', async t => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, headers: req.headers, body });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.method === 'POST' ? { status: 'ACCEPTED' } : [{ status: 'COMPLETED' }]));
  });
  const previous = { API_URL: process.env.API_URL, API_KEY: process.env.API_KEY };
  t.after(() => {
    server.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.API_URL = await listen(server);
  process.env.API_KEY = 'local-test-token';
  const deposit = new Deposit('100', 'XOF', 'MTN_MOMO_BEN', '22912345678', 'Test', 'BEN');
  assert.match(deposit.depositId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(deposit.depositId, new Deposit('100', 'XOF', 'MTN_MOMO_BEN', '22912345678', 'Test').depositId);
  assert.equal((await sendDeposit(deposit)).data.status, 'ACCEPTED');
  assert.equal((await checkDeposit(deposit)).data[0].status, 'COMPLETED');
  assert.equal(requests[0].url, '/deposits');
  assert.equal(requests[0].headers.authorization, 'Bearer local-test-token');
  assert.deepEqual(JSON.parse(requests[0].body), {
    depositId: deposit.depositId, amount: '100', currency: 'XOF', correspondent: 'MTN_MOMO_BEN',
    payer: { type: 'MSISDN', address: { value: '22912345678' } },
    customerTimestamp: deposit.customerTimestamp, statementDescription: 'Test'
  });
  assert.equal(requests[1].method, 'GET');
  assert.equal(requests[1].url, `/deposits/${deposit.depositId}`);
  assert.equal(requests[1].headers.authorization, 'Bearer local-test-token');
});

test('production parser configuration and Mustache preserve normal and hostile input behavior', async t => {
  const app = express();
  app.use(express.urlencoded());
  app.post('/', (req, res) => res.json(req.body));
  app.set('views', path.join(__dirname, '../dist/views'));
  app.set('view engine', 'mustache');
  app.engine('mustache', require('mustache-express')());
  app.get('/', (req, res) => res.render('order', { country: 'BEN', description: '<script>alert(1)</script>' }));
  // Expose parser rejection status here; the demo app maps errors to 500.
  app.use((err, req, res, next) => res.sendStatus(err.status || 500));
  const server = http.createServer(app);
  t.after(() => server.close());
  const base = await listen(server);
  const post = body => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const normal = await post('amount=100&country=BEN&description=Test');
  assert.deepEqual(await normal.json(), { amount: '100', country: 'BEN', description: 'Test' });
  const polluted = await post('__proto__[polluted]=yes&amount=100');
  assert.deepEqual(await polluted.json(), { amount: '100' });
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal((await post('description=' + 'x'.repeat(110000))).status, 413);
  assert.equal((await post(Array.from({ length: 1001 }, (_, i) => `x${i}=1`).join('&'))).status, 413);
  const rendered = await fetch(base);
  assert.equal(rendered.status, 200);
  const html = await rendered.text();
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
});
