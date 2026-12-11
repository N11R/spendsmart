// Tools the AI agent can call. Each tool calls one of our own services over
// HTTP (with the internal x-api-key), never another service's database, so
// the AI works with the user's real expenses and budgets.
const { CATEGORIES } = require('../shared/categories');
const { internalHeaders } = require('../shared/auth');

const EXPENSE_SERVICE_URL = process.env.EXPENSE_SERVICE_URL || 'http://localhost:4001';
const BUDGET_SERVICE_URL = process.env.BUDGET_SERVICE_URL || 'http://localhost:4002';
const CURRENCY_SERVICE_URL = process.env.CURRENCY_SERVICE_URL || 'http://localhost:4004';

async function callService(url) {
  const response = await fetch(url, { headers: internalHeaders(), signal: AbortSignal.timeout(6000) });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data };
}

// What the model sees: name, description and JSON Schema parameters
const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_spending_by_category',
      description: 'Get the total amount (USD) the student has spent in each category. Calls the Expense Service.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_budget_status',
      description:
        'Get how much of one category budget is used: budget, spent, remaining, percentUsed, and a warning. Calls the Budget Service.',
      parameters: {
        type: 'object',
        properties: { category: { type: 'string', enum: CATEGORIES } },
        required: ['category'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_recent_expenses',
      description:
        'Get the most recent expenses (id, merchant, amount in USD, category, date), optionally for one category. Use the ids to point at real expenses. Calls the Expense Service.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 20 },
          category: { type: 'string', enum: CATEGORIES },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'convert_currency',
      description:
        'Convert a USD amount into another currency with today\'s exchange rate. Only use this when the student asks for amounts in a currency other than USD. Calls the Currency Service (Frankfurter API).',
      parameters: {
        type: 'object',
        properties: {
          amount: { type: 'number', exclusiveMinimum: 0 },
          to: { type: 'string', description: '3-letter currency code, for example EUR' },
        },
        required: ['amount', 'to'],
      },
    },
  },
];

// The code that actually runs each tool
const TOOL_HANDLERS = {
  async get_spending_by_category() {
    const { ok, status, data } = await callService(`${EXPENSE_SERVICE_URL}/expenses/totals`);
    if (!ok) throw new Error(`Expense Service returned ${status}`);
    return data.totals;
  },

  async get_budget_status({ category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category ${category}. Use one of: ${CATEGORIES.join(', ')}.` };
    const { ok, status, data } = await callService(`${BUDGET_SERVICE_URL}/budgets/${encodeURIComponent(category)}`);
    if (status === 404) return { category, error: 'No budget is set for this category.' };
    if (!ok) throw new Error(`Budget Service returned ${status}`);
    return data.budgetStatus;
  },

  async get_recent_expenses({ limit = 10, category } = {}) {
    const n = Math.min(20, Math.max(1, Math.round(Number(limit)) || 10));
    const query = new URLSearchParams({ limit: String(n) });
    if (CATEGORIES.includes(category)) query.set('category', category);
    const { ok, status, data } = await callService(`${EXPENSE_SERVICE_URL}/expenses?${query}`);
    if (!ok) throw new Error(`Expense Service returned ${status}`);
    // Only the fields the model needs
    return data.expenses.map(({ id, merchant, amount, category: c, date }) => ({ id, merchant, amount, category: c, date }));
  },

  async convert_currency({ amount, to }) {
    const query = new URLSearchParams({ amount: String(amount), from: 'USD', to: String(to || '').toUpperCase() });
    const { ok, data } = await callService(`${CURRENCY_SERVICE_URL}/currency/convert?${query}`);
    if (!ok) return { error: data.error || 'The currency conversion failed.' };
    return { amount: data.amount, from: data.from, to: data.to, rate: data.rate, result: data.result, date: data.date };
  },
};

// Runs one tool by name. Errors are returned to the model as data, not thrown.
async function runTool(name, args) {
  const handler = TOOL_HANDLERS[name];
  if (!handler) return { error: `Unknown tool ${name}` };
  try {
    return await handler(args || {});
  } catch (err) {
    return { error: `The ${name} tool failed: ${err.message}` };
  }
}

module.exports = { TOOL_DEFINITIONS, runTool };
