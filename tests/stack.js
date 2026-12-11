// Starts the whole backend for the automated tests: the gateway, all four
// services, and a tiny fake Frankfurter API, on their own ports and with
// their own test databases, so your real data is never touched.
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BASE = Number(process.env.TEST_PORT_BASE || 5100);
const API_KEY = 'test-internal-key';

const PORTS = { gateway: BASE, expenses: BASE + 1, budgets: BASE + 2, ai: BASE + 3, currency: BASE + 4, frankfurter: BASE + 99 };
const url = (name) => `http://127.0.0.1:${PORTS[name]}`;

const ENV = {
  ...process.env,
  SERVICE_API_KEY: API_KEY,
  AI_MODE: 'mock',
  EXPENSE_DB_NAME: 'spendsmart_test_expenses',
  BUDGET_DB_NAME: 'spendsmart_test_budgets',
  GATEWAY_PORT: String(PORTS.gateway),
  EXPENSE_PORT: String(PORTS.expenses),
  BUDGET_PORT: String(PORTS.budgets),
  AI_PORT: String(PORTS.ai),
  CURRENCY_PORT: String(PORTS.currency),
  EXPENSE_SERVICE_URL: url('expenses'),
  BUDGET_SERVICE_URL: url('budgets'),
  AI_SERVICE_URL: url('ai'),
  CURRENCY_SERVICE_URL: url('currency'),
  FRANKFURTER_URL: url('frankfurter'),
};
if (process.env.TEST_MONGODB_URI) ENV.MONGODB_URI = process.env.TEST_MONGODB_URI;

const FOLDERS = {
  gateway: 'gateway',
  expenses: 'services/expense-service',
  budgets: 'services/budget-service',
  ai: 'services/ai-service',
  currency: 'services/currency-service',
};

// Fixed exchange rates so the tests always get the same numbers
const RATES = {
  USD: { EUR: 0.9, CAD: 1.4, MXN: 20 },
  EUR: { USD: 1.1, CAD: 1.5, MXN: 22 },
  CAD: { USD: 0.7, EUR: 0.65, MXN: 14 },
  MXN: { USD: 0.05, EUR: 0.045, CAD: 0.07 },
};
const CURRENCIES = { CAD: 'Canadian Dollar', EUR: 'Euro', MXN: 'Mexican Peso', USD: 'United States Dollar' };

function startFakeFrankfurter() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (u.pathname === '/currencies') return send(200, CURRENCIES);
    if (u.pathname === '/latest' && RATES[u.searchParams.get('base')]) {
      const base = u.searchParams.get('base');
      return send(200, { amount: 1, base, date: '2026-12-10', rates: RATES[base] });
    }
    send(404, { message: 'not found' });
  });
  return new Promise((resolve) => server.listen(PORTS.frankfurter, '127.0.0.1', () => resolve(server)));
}

async function waitFor(name, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url(name)}/health`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`The ${name} service did not start. Check MONGODB_URI in .env (run with DEBUG_TESTS=1 to see its output).`);
}

function seed() {
  for (const folder of [FOLDERS.expenses, FOLDERS.budgets]) {
    const result = spawnSync(process.execPath, ['seed.js'], { cwd: path.join(ROOT, folder), env: ENV, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`Seeding failed in ${folder}: ${result.stderr || result.stdout}`);
  }
}

const children = {};
let fake;

function startService(name) {
  const child = spawn(process.execPath, ['server.js'], { cwd: path.join(ROOT, FOLDERS[name]), env: ENV });
  if (process.env.DEBUG_TESTS) {
    child.stdout.on('data', (d) => process.stdout.write(`[${name}] ${d}`));
    child.stderr.on('data', (d) => process.stderr.write(`[${name}] ${d}`));
  } else {
    child.stdout.resume();
    child.stderr.resume();
  }
  children[name] = child;
}

async function start() {
  fake = await startFakeFrankfurter();
  seed();
  for (const name of Object.keys(FOLDERS)) startService(name);
  await Promise.all(Object.keys(FOLDERS).map((name) => waitFor(name)));
}

// Stops one service (used to test the 502 and the health check)
function stopService(name) {
  const child = children[name];
  delete children[name];
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    child.once('exit', resolve);
    child.kill();
  });
}

async function stop() {
  await Promise.all(Object.keys(children).map(stopService));
  if (fake) await new Promise((r) => fake.close(r));
}

module.exports = { start, stop, stopService, url, API_KEY, PORTS };
