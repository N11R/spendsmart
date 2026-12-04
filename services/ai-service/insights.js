// AI spending insights: an agent loop where the model calls our tools
// (which call the Expense and Budget services), then returns structured JSON.
const groq = require('./groq');
const { TOOL_DEFINITIONS, runTool } = require('./tools');
const { CATEGORIES } = require('../shared/categories');

const MAX_ROUNDS = 5;

const SYSTEM_PROMPT = `You are a friendly budgeting assistant for a college student using the SpendSmart app.
Use the tools to look up the student's real spending and budgets before answering. Do not guess numbers.
Check spending by category first, then check the budget status of the categories that matter most.
Then reply with ONLY a JSON object in this exact format:
{
  "summary": "One or two sentences about the student's spending overall.",
  "insights": [
    { "type": "warning", "category": "Delivery", "message": "A short, specific message that uses the real numbers." },
    { "type": "tip", "category": "Food", "message": "A short, practical way to save money." }
  ]
}
Rules: "type" is "warning" or "tip". "category" is one of ${CATEGORIES.join(', ')}, or null for general advice.
Give 2 to 5 insights. Use a warning when a budget is 80% or more used. Keep each message under 200 characters.`;

// Makes sure the final answer matches the documented shape
function cleanInsights(raw = {}) {
  const summary =
    typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : 'Here is an overview of your spending.';
  const list = Array.isArray(raw.insights) ? raw.insights : [];
  const insights = list
    .filter((i) => i && typeof i.message === 'string' && i.message.trim())
    .slice(0, 5)
    .map((i) => ({
      type: i.type === 'warning' ? 'warning' : 'tip',
      category: CATEGORIES.includes(i.category) ? i.category : null,
      message: i.message.trim().slice(0, 300),
    }));
  return { summary, insights };
}

// Live mode: let the model decide which tools to call
async function liveInsights() {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: 'Look at my spending and budgets and give me insights.' },
  ];
  const toolsUsed = [];

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const message = await groq.complete({ messages, tools: TOOL_DEFINITIONS });

    if (!message.tool_calls?.length) {
      return { ...cleanInsights(groq.parseJson(message.content || '')), toolsUsed };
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
      const result = await runTool(call.function.name, args);
      toolsUsed.push({ name: call.function.name, args });
      messages.push({ role: 'tool', tool_call_id: call.id, name: call.function.name, content: JSON.stringify(result) });
    }
  }

  throw new groq.GroqError('The AI did not finish after several tool calls.');
}

// Mock mode: call the same tools (so the services are still used), then
// build the insights with simple rules instead of the model
async function mockInsights() {
  const toolsUsed = [{ name: 'get_spending_by_category', args: {} }];
  const totals = await runTool('get_spending_by_category', {});
  if (totals.error) throw new groq.GroqError(totals.error);

  const ranked = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const insights = [];

  for (const [category] of ranked.slice(0, 3)) {
    toolsUsed.push({ name: 'get_budget_status', args: { category } });
    const status = await runTool('get_budget_status', { category });
    if (status.error) continue;
    if (status.percentUsed >= 100) {
      insights.push({ type: 'warning', category, message: `You are over your ${category} budget: $${status.spent} of $${status.budget}.` });
    } else if (status.percentUsed >= 80) {
      insights.push({ type: 'warning', category, message: `You have used ${status.percentUsed}% of your ${category} budget ($${status.remaining} left).` });
    } else {
      insights.push({ type: 'tip', category, message: `${category} is on track: ${status.percentUsed}% used, $${status.remaining} left.` });
    }
  }

  if (ranked.length) {
    const [top, amount] = ranked[0];
    insights.push({ type: 'tip', category: top, message: `${top} is your biggest category at $${amount}. Small cuts here save the most.` });
  }

  const spent = ranked.reduce((sum, [, v]) => sum + v, 0);
  return {
    ...cleanInsights({ summary: `You have spent $${spent.toFixed(2)} across ${ranked.length} categories.`, insights }),
    toolsUsed,
  };
}

async function getInsights() {
  const result = groq.isMock() ? await mockInsights() : await liveInsights();
  return { mode: groq.isMock() ? 'mock' : 'live', ...result };
}

module.exports = { getInsights, cleanInsights };
