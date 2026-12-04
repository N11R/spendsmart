// Tools the AI agent can call. Each tool calls one of our own services over
// HTTP, so the AI works with the user's real expenses and budgets.
const EXPENSE_SERVICE_URL = process.env.EXPENSE_SERVICE_URL || 'http://localhost:4001';
const BUDGET_SERVICE_URL = process.env.BUDGET_SERVICE_URL || 'http://localhost:4002';
const { CATEGORIES } = require('../shared/categories');

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

// What the model sees: name, description and JSON Schema parameters
const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_spending_by_category',
      description: 'Get the total amount the student has spent in each category (from the Expense Service).',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_budget_status',
      description: 'Get how much of one category budget is used: budget, spent, remaining, percentUsed, and a warning (from the Budget Service).',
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
      description: 'Get the most recent expenses (merchant, amount, category, date) to spot patterns (from the Expense Service).',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'integer', minimum: 1, maximum: 20 } },
      },
    },
  },
];

// The code that actually runs each tool
const TOOL_HANDLERS = {
  async get_spending_by_category() {
    return (await getJson(`${EXPENSE_SERVICE_URL}/expenses/totals`)).totals;
  },
  async get_budget_status({ category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category ${category}` };
    const response = await fetch(`${BUDGET_SERVICE_URL}/budgets/${encodeURIComponent(category)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return { category, error: 'No budget set for this category.' };
    if (!response.ok) throw new Error(`Budget Service returned ${response.status}`);
    return (await response.json()).budgetStatus;
  },
  async get_recent_expenses({ limit = 10 } = {}) {
    const n = Math.min(20, Math.max(1, Number(limit) || 10));
    return (await getJson(`${EXPENSE_SERVICE_URL}/expenses`)).expenses.slice(0, n);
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
