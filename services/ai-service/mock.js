// Predictable answers for AI_MODE=mock (no Groq call, no API key needed)
const { CATEGORIES } = require('../shared/categories');

const today = () => new Date().toISOString().slice(0, 10);

// A receipt "read" in mock mode
function receipt() {
  return { merchant: 'Campus Market (mock)', amount: 12.5, date: today(), category: 'Groceries' };
}

// Quick text like "chipotle 13.50": first number is the amount, the rest is the merchant
const KEYWORDS = {
  Delivery: ['doordash', 'uber eats', 'ubereats', 'grubhub', 'postmates'],
  Groceries: ['safeway', 'qfc', 'trader', 'costco', 'grocery', 'market', 'fred meyer'],
  Transit: ['orca', 'bus', 'uber', 'lyft', 'light rail', 'metro'],
  Rent: ['rent', 'apartment'],
  Food: ['chipotle', 'starbucks', 'coffee', 'pizza', 'cafe', 'burger', 'restaurant'],
};

function parseText(text) {
  const lower = text.toLowerCase();
  const match = text.match(/\$?(\d+(?:\.\d{1,2})?)/);
  const merchant = text.replace(/\$?\d+(?:\.\d{1,2})?/, '').trim();
  const category =
    Object.keys(KEYWORDS).find((c) => KEYWORDS[c].some((k) => lower.includes(k))) || (merchant ? 'Other' : null);
  return {
    merchant: merchant ? merchant.replace(/\b\w/g, (c) => c.toUpperCase()) : null,
    amount: match ? Number(match[1]) : null,
    date: today(),
    category: CATEGORIES.includes(category) ? category : null,
  };
}

module.exports = { receipt, parseText };
