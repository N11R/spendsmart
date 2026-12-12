// Currency Service (port 4004)
// Our integration service. It wraps the external Frankfurter exchange-rate API
// so the rest of the app can convert prices, e.g. an expense paid in euros
// or pesos is saved in US dollars.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
const fs = require('fs');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const { requireApiKey } = require('../shared/auth');
const frankfurter = require('./frankfurter');

const app = express();
const PORT = process.env.CURRENCY_PORT || 4004;
const SOURCE = 'Frankfurter API (European Central Bank reference rates)';

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'currency-service' });
});

const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));

app.use(requireApiKey);

// Reads and checks a 3-letter currency code from the query string
async function readCode(value, name, errors) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(code)) {
    errors.push(`${name} must be a 3-letter currency code, for example USD.`);
    return null;
  }
  const currencies = await frankfurter.getCurrencies();
  if (!currencies[code]) {
    errors.push(`${code} is not a supported currency. See GET /currency/currencies.`);
    return null;
  }
  return code;
}

// GET /currency/currencies: every supported currency code and its name
app.get('/currency/currencies', async (req, res) => {
  res.json({ currencies: await frankfurter.getCurrencies(), source: SOURCE });
});

// GET /currency/rates?base=USD: today's rates from one currency to all others
app.get('/currency/rates', async (req, res) => {
  const errors = [];
  const base = await readCode(req.query.base ?? 'USD', 'base', errors);
  if (errors.length) return res.status(400).json({ error: errors.join(' '), errors });

  const data = await frankfurter.getRates(base);
  res.json({ base, date: data.date, rates: data.rates, source: SOURCE });
});

// GET /currency/convert?amount=20&from=EUR&to=USD
app.get('/currency/convert', async (req, res) => {
  const errors = [];
  const amount = Number(req.query.amount);
  if (req.query.amount === undefined || req.query.amount === '' || !Number.isFinite(amount) || amount <= 0 || amount > 1e9) {
    errors.push('amount must be a positive number.');
  }
  const from = await readCode(req.query.from, 'from', errors);
  const to = await readCode(req.query.to ?? 'USD', 'to', errors);
  if (errors.length) return res.status(400).json({ error: errors.join(' '), errors });

  let rate = 1;
  let date = new Date().toISOString().slice(0, 10);
  if (from !== to) {
    const data = await frankfurter.getRates(from);
    rate = data.rates[to];
    date = data.date;
  }

  res.json({
    amount,
    from,
    to,
    rate,
    result: Math.round(amount * rate * 100) / 100,
    date,
    source: SOURCE,
  });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

app.use((err, req, res, next) => {
  if (err instanceof frankfurter.ExternalApiError) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong in the Currency Service.' });
});

app.listen(PORT, (err) => {
    // Express 5 passes listen errors here, e.g. the port is already used by an old server
    if (err) {
      console.error(`Currency Service could not start on port ${PORT}: ${err.code === 'EADDRINUSE' ? 'the port is already in use (an old server is still running)' : err.message}`);
      process.exit(1);
    }
  console.log(`Currency Service running on http://localhost:${PORT} (external API: ${frankfurter.BASE_URL})`);
});
