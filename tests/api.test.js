// Automated API tests. Run from the project root with: npm test
// Starts the whole backend on test ports with test databases (see stack.js),
// so it needs MONGODB_URI in .env but never touches your real data.
// AI_MODE=mock is used, so no Groq key is needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const stack = require('./stack');

const GATEWAY = stack.url('gateway');

async function api(method, path, body) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${GATEWAY}${path}`, options);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
}

const today = new Date().toISOString().slice(0, 10);

before(async () => {
  await stack.start();
});

after(async () => {
  await stack.stop();
});

test('1. GET /api/health reports every service as up', async () => {
  const res = await api('GET', '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
  assert.deepEqual(res.body.services, { expenses: 'up', budgets: 'up', ai: 'up', currency: 'up' });
});

test('2. GET /api/expenses returns the seeded expenses, newest first', async () => {
  const res = await api('GET', '/api/expenses');
  assert.equal(res.status, 200);
  assert.ok(res.body.expenses.length >= 20);
  const dates = res.body.expenses.map((e) => e.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
});

let createdId;

test('3. POST /api/expenses creates an expense (201) and returns its budget status', async () => {
  const res = await api('POST', '/api/expenses', { merchant: 'Test Cafe', amount: 9.5, category: 'Food', date: today });
  assert.equal(res.status, 201);
  assert.equal(res.body.expense.merchant, 'Test Cafe');
  assert.equal(res.body.expense.amount, 9.5);
  assert.equal(res.body.budgetStatus.category, 'Food');
  assert.equal(typeof res.body.budgetStatus.percentUsed, 'number');
  createdId = res.body.expense.id;
});

test('4. GET /api/expenses/:id returns that expense', async () => {
  const res = await api('GET', `/api/expenses/${createdId}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.expense.id, createdId);
});

test('5. PUT /api/expenses/:id updates the expense', async () => {
  const res = await api('PUT', `/api/expenses/${createdId}`, { merchant: 'Test Cafe', amount: 11, category: 'Food', date: today });
  assert.equal(res.status, 200);
  assert.equal(res.body.expense.amount, 11);
});

test('6. DELETE /api/expenses/:id returns 204 with an empty body, then the expense is gone (404)', async () => {
  const res = await api('DELETE', `/api/expenses/${createdId}`);
  assert.equal(res.status, 204);
  assert.equal(res.text, '');
  const again = await api('GET', `/api/expenses/${createdId}`);
  assert.equal(again.status, 404);
  assert.match(again.body.error, /was not found/);
});

test('7. POST /api/expenses with invalid fields returns 400 with the standard error shape', async () => {
  const res = await api('POST', '/api/expenses', { merchant: '', amount: -5, category: 'Pizza', date: 'yesterday' });
  assert.equal(res.status, 400);
  assert.equal(typeof res.body.error, 'string');
  assert.equal(res.body.errors.length, 4);
});

test('8. GET /api/expenses/abc returns 400 and GET /api/expenses/99999 returns 404', async () => {
  assert.equal((await api('GET', '/api/expenses/abc')).status, 400);
  assert.equal((await api('GET', '/api/expenses/99999')).status, 404);
});

test('9. Calling a service directly without x-api-key returns 401 (and with the right key, 200)', async () => {
  for (const name of ['expenses', 'budgets', 'ai', 'currency']) {
    const path = { expenses: '/expenses', budgets: '/budgets', ai: '/ai/insights', currency: '/currency/currencies' }[name];
    const noKey = await fetch(`${stack.url(name)}${path}`);
    assert.equal(noKey.status, 401, `${name} without key`);
    assert.deepEqual(await noKey.json(), { error: 'Missing or invalid x-api-key header.' });
    const wrongKey = await fetch(`${stack.url(name)}${path}`, { headers: { 'x-api-key': 'wrong' } });
    assert.equal(wrongKey.status, 401, `${name} with wrong key`);
  }
  const withKey = await fetch(`${stack.url('expenses')}/expenses`, { headers: { 'x-api-key': stack.API_KEY } });
  assert.equal(withKey.status, 200);
  const health = await fetch(`${stack.url('expenses')}/health`);
  assert.equal(health.status, 200, '/health needs no key');
});

test('10. Budgets: PUT sets a budget, GET returns its status, invalid category is 400, unknown budget is 404', async () => {
  const put = await api('PUT', '/api/budgets/Food', { budget: 250 });
  assert.equal(put.status, 200);
  assert.equal(put.body.budgetStatus.budget, 250);

  const list = await api('GET', '/api/budgets');
  assert.equal(list.status, 200);
  assert.ok(list.body.budgets.find((b) => b.category === 'Food' && b.budget === 250));

  assert.equal((await api('GET', '/api/budgets/Pizza')).status, 400);
  assert.equal((await api('PUT', '/api/budgets/Food', { budget: 'lots' })).status, 400);

  assert.equal((await api('DELETE', '/api/budgets/Other')).status, 204);
  assert.equal((await api('GET', '/api/budgets/Other')).status, 404);
});

test('11. Delivery is over budget in the seed data, so the budget status has a warning', async () => {
  const res = await api('GET', '/api/budgets/Delivery');
  assert.equal(res.status, 200);
  assert.ok(res.body.budgetStatus.percentUsed >= 100);
  assert.match(res.body.budgetStatus.warning, /over your Delivery budget/);
});

test('12. GET /api/currency/convert uses the external exchange-rate API', async () => {
  const res = await api('GET', '/api/currency/convert?amount=20&from=EUR&to=USD');
  assert.equal(res.status, 200);
  assert.equal(res.body.rate, 1.1);
  assert.equal(res.body.result, 22);

  const bad = await api('GET', '/api/currency/convert?amount=20&from=XYZ');
  assert.equal(bad.status, 400);
  assert.equal((await api('GET', '/api/currency/convert?amount=-1&from=EUR')).status, 400);
});

test('13. POST /api/expenses in EUR is converted to USD by the Currency Service (service-to-service)', async () => {
  const res = await api('POST', '/api/expenses', { merchant: 'Cafe Paris', amount: 10, category: 'Food', date: today, currency: 'EUR' });
  assert.equal(res.status, 201);
  assert.equal(res.body.expense.amount, 11);
  assert.equal(res.body.expense.currency, 'USD');
  assert.equal(res.body.expense.originalAmount, 10);
  assert.equal(res.body.expense.originalCurrency, 'EUR');
  assert.equal(res.body.expense.exchangeRate, 1.1);
});

test('14. GET /api/ai/insights (mock mode) returns schema-valid JSON grounded in real data', async () => {
  const res = await api('GET', '/api/ai/insights');
  assert.equal(res.status, 200);
  assert.equal(res.body.mode, 'mock');
  assert.equal(res.body.aiGenerated, true);
  assert.ok(res.body.insights.length >= 1 && res.body.insights.length <= 5);
  const tools = res.body.toolsUsed.map((t) => t.tool);
  assert.ok(tools.includes('get_spending_by_category'));
  assert.ok(tools.includes('get_budget_status'));

  // Every expense id the AI points at is a real expense
  const all = (await api('GET', '/api/expenses')).body.expenses.map((e) => e.id);
  for (const insight of res.body.insights) {
    for (const id of insight.expenseIds) assert.ok(all.includes(id), `expense ${id} exists`);
  }
  const delivery = res.body.insights.find((i) => i.category === 'Delivery');
  assert.equal(delivery.type, 'warning');
});

test('15. POST /api/ai/insights with a currency uses the convert_currency tool; a too-long question is 400', async () => {
  const res = await api('POST', '/api/ai/insights', { question: 'How am I doing?', currency: 'EUR' });
  assert.equal(res.status, 200);
  assert.ok(res.body.toolsUsed.some((t) => t.tool === 'convert_currency'));
  assert.match(res.body.summary, /EUR/);

  const tooLong = await api('POST', '/api/ai/insights', { question: 'x'.repeat(301) });
  assert.equal(tooLong.status, 400);
});

test('16. POST /api/ai/parse-text (mock mode) turns text into expense fields; empty text is 400', async () => {
  const res = await api('POST', '/api/ai/parse-text', { text: 'chipotle 13.50' });
  assert.equal(res.status, 200);
  assert.equal(res.body.amount, 13.5);
  assert.equal(res.body.category, 'Food');
  assert.equal((await api('POST', '/api/ai/parse-text', { text: '' })).status, 400);
});

test('17. Unknown gateway route returns 404 with the standard error shape', async () => {
  const res = await api('GET', '/api/nothing-here');
  assert.equal(res.status, 404);
  assert.equal(typeof res.body.error, 'string');
});

test('18. With the Currency Service stopped: 502 from the gateway, 503 health, and the rest still works', async () => {
  await stack.stopService('currency');

  const res = await api('GET', '/api/currency/convert?amount=5&from=EUR');
  assert.equal(res.status, 502);
  assert.deepEqual(res.body, { error: 'The API Gateway could not reach the currency service.' });

  const health = await api('GET', '/api/health');
  assert.equal(health.status, 503);
  assert.equal(health.body.services.currency, 'down');
  assert.equal(health.body.services.expenses, 'up');

  // A USD expense still saves; a EUR expense gets a friendly 503
  const usd = await api('POST', '/api/expenses', { merchant: 'Bus', amount: 2.75, category: 'Transit', date: today });
  assert.equal(usd.status, 201);
  const eur = await api('POST', '/api/expenses', { merchant: 'Metro', amount: 2, category: 'Transit', date: today, currency: 'EUR' });
  assert.equal(eur.status, 503);
  assert.match(eur.body.error, /Currency Service is not running/);
});

test('19. With the AI Agent Service stopped, the gateway returns 502 for AI routes and expenses still work', async () => {
  await stack.stopService('ai');
  const res = await api('GET', '/api/ai/insights');
  assert.equal(res.status, 502);
  assert.deepEqual(res.body, { error: 'The API Gateway could not reach the ai service.' });
  assert.equal((await api('GET', '/api/expenses')).status, 200);
});
