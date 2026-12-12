// Expense Service (port 4001)
// Owns the expenses data. Saves, loads, edits, and deletes expenses
// in its own MongoDB database (spendsmart_expenses).
// Calls the Budget Service (budget status after saving) and the
// Currency Service (to convert expenses paid in another currency to USD).
const path = require('path');
const fs = require('fs');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const db = require('./db');
const { validateExpense, cleanExpense, parseId } = require('./validate');
const { requireApiKey, internalHeaders } = require('../shared/auth');
const { CATEGORIES } = require('../shared/categories');

const app = express();
const PORT = process.env.EXPENSE_PORT || 4001;
const BUDGET_SERVICE_URL = process.env.BUDGET_SERVICE_URL || 'http://localhost:4002';
const CURRENCY_SERVICE_URL = process.env.CURRENCY_SERVICE_URL || 'http://localhost:4004';

app.use(express.json({ limit: '20kb' }));

// Hide MongoDB's internal _id from responses
const NO_MONGO_ID = { projection: { _id: 0 } };

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'expense-service' });
});

const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));

// Every route below needs the internal x-api-key header
app.use(requireApiKey);

function badRequest(res, errors) {
  return res.status(400).json({ error: errors.join(' '), errors });
}

// GET /expenses?category=Food&limit=10: expenses, newest first
app.get('/expenses', async (req, res) => {
  const { category, limit } = req.query;
  const errors = [];
  if (category !== undefined && !CATEGORIES.includes(category)) {
    errors.push(`category must be one of: ${CATEGORIES.join(', ')}.`);
  }
  const max = limit === undefined ? 0 : Number(limit);
  if (limit !== undefined && (!Number.isInteger(max) || max < 1 || max > 500)) {
    errors.push('limit must be a whole number from 1 to 500.');
  }
  if (errors.length) return badRequest(res, errors);

  const filter = category ? { category } : {};
  const list = await db.expenses().find(filter, NO_MONGO_ID).sort({ date: -1, id: -1 }).limit(max).toArray();
  res.json({ expenses: list });
});

// GET /expenses/totals: total spent per category in USD (used by the Budget Service and the AI)
// Defined before /expenses/:id so "totals" isn't read as an id.
app.get('/expenses/totals', async (req, res) => {
  const rows = await db
    .expenses()
    .aggregate([{ $group: { _id: '$category', total: { $sum: '$amount' } } }])
    .toArray();
  const totals = {};
  for (const row of rows) totals[row._id] = Math.round(row.total * 100) / 100;
  res.json({ totals });
});

// GET /expenses/:id: one expense
app.get('/expenses/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return badRequest(res, ['Expense id must be a whole number.']);
  const expense = await db.expenses().findOne({ id }, NO_MONGO_ID);
  if (!expense) return res.status(404).json({ error: `Expense ${id} was not found.` });
  res.json({ expense });
});

// Asks the Budget Service how much of this category's budget is used now
async function getBudgetStatus(category) {
  try {
    const response = await fetch(`${BUDGET_SERVICE_URL}/budgets/${encodeURIComponent(category)}`, {
      headers: internalHeaders(),
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) return (await response.json()).budgetStatus;
  } catch {
    // Budget Service is down; fall through
  }
  // Still send something the frontend can display
  return { category, spent: 0, budget: 0, remaining: 0, percentUsed: 0, warning: 'Budget status is unavailable right now.' };
}

// Error the route handlers turn into a response
class ConversionError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// Asks the Currency Service to convert an amount to USD.
// All amounts are stored in USD so totals and budgets add up.
async function toUsd(fields) {
  const { amount, currency } = fields;
  if (currency === 'USD') {
    return { ...fields, originalAmount: null, originalCurrency: null, exchangeRate: null };
  }

  const url = `${CURRENCY_SERVICE_URL}/currency/convert?amount=${amount}&from=${currency}&to=USD`;
  let response;
  try {
    response = await fetch(url, { headers: internalHeaders(), signal: AbortSignal.timeout(6000) });
  } catch {
    throw new ConversionError(`Could not convert ${currency} to USD because the Currency Service is not running. Enter the amount in USD or try again later.`, 503);
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 400) throw new ConversionError(data.error || `${currency} is not a supported currency.`, 400);
  if (!response.ok) throw new ConversionError(data.error || `Could not convert ${currency} to USD right now.`, 503);

  return {
    ...fields,
    amount: data.result,
    currency: 'USD',
    originalAmount: amount,
    originalCurrency: currency,
    exchangeRate: data.rate,
  };
}

// Stored fields: drop the null "original" fields for plain USD expenses
function splitForSave(fields) {
  const set = {};
  const unset = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) unset[key] = '';
    else set[key] = value;
  }
  return { set, unset };
}

// POST /expenses: add an expense, then return its budget status
app.post('/expenses', async (req, res) => {
  const errors = validateExpense(req.body);
  if (errors.length > 0) return badRequest(res, errors);

  let fields;
  try {
    fields = await toUsd(cleanExpense(req.body));
  } catch (err) {
    if (err instanceof ConversionError) return res.status(err.status).json({ error: err.message });
    throw err;
  }

  const { set } = splitForSave(fields);
  const expense = { id: await db.nextExpenseId(), ...set, createdAt: new Date().toISOString() };
  await db.expenses().insertOne({ ...expense });

  const budgetStatus = await getBudgetStatus(expense.category);
  res.status(201).json({ expense, budgetStatus });
});

// PUT /expenses/:id: edit an expense
app.put('/expenses/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return badRequest(res, ['Expense id must be a whole number.']);
  const errors = validateExpense(req.body);
  if (errors.length > 0) return badRequest(res, errors);

  const existing = await db.expenses().findOne({ id }, NO_MONGO_ID);
  if (!existing) return res.status(404).json({ error: `Expense ${id} was not found.` });

  let fields;
  try {
    fields = await toUsd(cleanExpense(req.body));
  } catch (err) {
    if (err instanceof ConversionError) return res.status(err.status).json({ error: err.message });
    throw err;
  }

  const { set, unset } = splitForSave(fields);
  const update = { $set: { ...set, updatedAt: new Date().toISOString() } };
  if (Object.keys(unset).length) update.$unset = unset;
  const updated = await db.expenses().findOneAndUpdate({ id }, update, { returnDocument: 'after', ...NO_MONGO_ID });
  res.json({ expense: updated });
});

// DELETE /expenses/:id: remove an expense
app.delete('/expenses/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return badRequest(res, ['Expense id must be a whole number.']);
  const result = await db.expenses().deleteOne({ id });
  if (result.deletedCount === 0) return res.status(404).json({ error: `Expense ${id} was not found.` });
  res.status(204).end();
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

// Bad JSON and unexpected errors (Express 5 passes async errors here)
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(400).json({ error: 'Request body is too large.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong in the Expense Service.' });
});

db.connect()
  .then(() => {
    app.listen(PORT, (err) => {
    // Express 5 passes listen errors here, e.g. the port is already used by an old server
    if (err) {
      console.error(`Expense Service could not start on port ${PORT}: ${err.code === 'EADDRINUSE' ? 'the port is already in use (an old server is still running)' : err.message}`);
      process.exit(1);
    }
      console.log(`Expense Service running on http://localhost:${PORT} (database: ${db.DB_NAME})`);
    });
  })
  .catch((err) => {
    console.error(`Expense Service could not connect to MongoDB: ${err.message}`);
    process.exit(1);
  });
