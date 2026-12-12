// AI spending insights: an agent loop where the model calls our tools
// (which call the Expense, Budget and Currency services), then returns
// structured JSON that is validated against the schema in openapi.yaml.
const groq = require('./groq');
const { TOOL_DEFINITIONS, runTool } = require('./tools');
const { checkInsightsResponse } = require('./schema');
const { CATEGORIES } = require('../shared/categories');

const MAX_STEPS = 5; // at most 5 round trips to Groq per request
const TIME_LIMIT_MS = 60000; // give up after 60 seconds in total
const MAX_QUESTION_LENGTH = 300;

const SYSTEM_PROMPT = `You are a friendly budgeting assistant for a college student using the SpendSmart app.
Use the tools to look up the student's real spending and budgets before answering.
Only use numbers and expenses that come from tool results. Never invent expenses, amounts or budgets.
Check spending by category first, then check the budget status of the categories that matter most.
Call get_recent_expenses to find the specific expenses behind a warning, and list their ids in "expenseIds".
All amounts from the tools are in USD. Only call convert_currency if the student asks for another currency.
Then reply with ONLY a JSON object in this exact format:
{
  "summary": "One or two sentences about the student's spending overall.",
  "insights": [
    { "type": "warning", "category": "Delivery", "message": "A short, specific message that uses the real numbers.", "expenseIds": [4, 7] },
    { "type": "tip", "category": "Food", "message": "A short, practical way to save money.", "expenseIds": [] }
  ]
}
Rules: "type" is "warning" or "tip". "category" is one of ${CATEGORIES.join(', ')}, or null for general advice.
"expenseIds" only contains ids returned by get_recent_expenses.
Give 2 to 5 insights. Use a warning when a budget is 80% or more used. Keep each message under 200 characters.`;

// Checks the optional input from the user. Returns a list of problems.
function validateRequest({ question, currency } = {}) {
  const errors = [];
  if (question !== undefined && question !== null) {
    if (typeof question !== 'string') errors.push('question must be text.');
    else if (question.length > MAX_QUESTION_LENGTH) errors.push(`question must be ${MAX_QUESTION_LENGTH} characters or fewer.`);
  }
  if (currency !== undefined && currency !== null && currency !== '' && !/^[A-Za-z]{3}$/.test(String(currency))) {
    errors.push('currency must be a 3-letter code, for example EUR.');
  }
  return errors;
}

// Keeps track of the tools that ran and every expense id they returned
function createTrace() {
  const toolsUsed = [];
  const seenExpenseIds = new Set();
  return {
    toolsUsed,
    seenExpenseIds,
    async run(name, args) {
      const result = await runTool(name, args);
      // `name` repeats `tool` because the Insights page reads tool.name
      toolsUsed.push({ tool: name, name, args });
      if (name === 'get_recent_expenses' && Array.isArray(result)) {
        for (const e of result) seenExpenseIds.add(e.id);
      }
      return result;
    },
  };
}

// Puts the model's answer into the documented shape. Drops anything that is
// not grounded in tool results (expense ids the tools never returned).
function cleanInsights(raw = {}, seenExpenseIds = new Set()) {
  const summary =
    typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim().slice(0, 500) : 'Here is an overview of your spending.';
  const list = Array.isArray(raw.insights) ? raw.insights : [];
  const insights = list
    .filter((i) => i && typeof i.message === 'string' && i.message.trim())
    .slice(0, 5)
    .map((i) => ({
      type: i.type === 'warning' ? 'warning' : 'tip',
      category: CATEGORIES.includes(i.category) ? i.category : null,
      message: i.message.trim().slice(0, 300),
      expenseIds: (Array.isArray(i.expenseIds) ? i.expenseIds : [])
        .map(Number)
        .filter((id) => seenExpenseIds.has(id))
        .slice(0, 10),
    }));
  return { summary, insights };
}

// Live mode: let the model decide which tools to call
async function liveInsights({ question, currency }) {
  let request = 'Look at my spending and budgets and give me insights.';
  if (question) request += ` My question: ${question.trim()}`;
  if (currency && currency !== 'USD') request += ` Also show the key amounts in ${currency}.`;

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: request },
  ];
  const trace = createTrace();
  const deadline = Date.now() + TIME_LIMIT_MS;

  for (let step = 0; step < MAX_STEPS; step++) {
    if (Date.now() > deadline) throw new groq.GroqError('The assistant took too long to answer.', 503);
    const message = await groq.complete({ messages, tools: TOOL_DEFINITIONS });

    if (!message.tool_calls?.length) {
      return { ...cleanInsights(groq.parseJson(message.content || ''), trace.seenExpenseIds), toolsUsed: trace.toolsUsed };
    }

    // Run every tool the model asked for, then send the results back
    messages.push({ role: 'assistant', content: message.content || '', tool_calls: message.tool_calls });
    for (const call of message.tool_calls) {
      let args = {};
      try {
        args = JSON.parse(call.function.arguments || '{}');
      } catch {
        // leave args empty; the tool will report the problem
      }
      const result = await trace.run(call.function.name, args);
      messages.push({ role: 'tool', tool_call_id: call.id, name: call.function.name, content: JSON.stringify(result) });
    }
  }

  throw new groq.GroqError(`The assistant did not finish within ${MAX_STEPS} steps.`, 503);
}

// Mock mode: call the same tools (so the services are still used), then
// build the insights with simple rules instead of the model
async function mockInsights({ currency }) {
  const trace = createTrace();
  const totals = await trace.run('get_spending_by_category', {});
  if (totals.error) throw new groq.GroqError(totals.error, 503);

  const ranked = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const insights = [];

  for (const [category] of ranked.slice(0, 3)) {
    const status = await trace.run('get_budget_status', { category });
    if (status.error) continue;
    const recent = await trace.run('get_recent_expenses', { category, limit: 3 });
    const expenseIds = Array.isArray(recent) ? recent.map((e) => e.id) : [];
    if (status.percentUsed >= 100) {
      insights.push({ type: 'warning', category, expenseIds, message: `You are over your ${category} budget: $${status.spent} of $${status.budget}.` });
    } else if (status.percentUsed >= 80) {
      insights.push({ type: 'warning', category, expenseIds, message: `You have used ${status.percentUsed}% of your ${category} budget ($${status.remaining} left).` });
    } else {
      insights.push({ type: 'tip', category, expenseIds, message: `${category} is on track: ${status.percentUsed}% used, $${status.remaining} left.` });
    }
  }

  if (ranked.length) {
    const [top, amount] = ranked[0];
    insights.push({ type: 'tip', category: top, expenseIds: [], message: `${top} is your biggest category at $${amount}. Small cuts here save the most.` });
  }

  if (insights.length === 0) {
    insights.push({ type: 'tip', category: null, expenseIds: [], message: 'No expenses yet. Add a few expenses or scan a receipt to get insights.' });
  }

  const spent = ranked.reduce((sum, [, v]) => sum + v, 0);
  let summary = `You have spent $${spent.toFixed(2)} across ${ranked.length} categories.`;
  if (currency && currency !== 'USD' && spent > 0) {
    const converted = await trace.run('convert_currency', { amount: Math.round(spent * 100) / 100, to: currency });
    if (!converted.error) summary += ` That is about ${converted.result} ${converted.to}.`;
  }

  return { ...cleanInsights({ summary, insights }, trace.seenExpenseIds), toolsUsed: trace.toolsUsed };
}

// Runs the agent and returns a response that matches InsightsResponse in openapi.yaml
async function getInsights(input = {}) {
  const currency = input.currency ? String(input.currency).toUpperCase() : null;
  const question = typeof input.question === 'string' && input.question.trim() ? input.question.trim() : null;
  const mode = groq.isMock() ? 'mock' : 'live';

  const result = mode === 'mock' ? await mockInsights({ currency }) : await liveInsights({ question, currency });
  const body = { mode, ...result, aiGenerated: true, generatedAt: new Date().toISOString() };

  const problems = checkInsightsResponse(body);
  if (problems.length || body.insights.length === 0) {
    console.error('AI response failed schema validation:', problems.join('; ') || 'no insights');
    throw new groq.GroqError('The assistant returned an answer in the wrong format.', 503);
  }
  return body;
}

module.exports = { getInsights, cleanInsights, validateRequest, MAX_STEPS };
