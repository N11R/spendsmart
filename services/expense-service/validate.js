const { CATEGORIES } = require('../shared/categories');

// Checks an expense from the request body. Returns a list of problems.
function validateExpense({ merchant, amount, category, date, currency } = {}) {
  const errors = [];

  if (typeof merchant !== 'string' || merchant.trim() === '') errors.push('Merchant is required.');
  else if (merchant.trim().length > 100) errors.push('Merchant must be 100 characters or fewer.');
  const value = Number(amount);
  if (amount === '' || amount === null || !Number.isFinite(value) || value <= 0 || value > 1000000) {
    errors.push('Amount must be a positive number.');
  }
  if (!CATEGORIES.includes(category)) errors.push(`Category must be one of: ${CATEGORIES.join(', ')}.`);
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    errors.push('Date must be valid (YYYY-MM-DD).');
  }
  if (currency !== undefined && currency !== null && currency !== '' && !/^[A-Za-z]{3}$/.test(String(currency))) {
    errors.push('Currency must be a 3-letter code, for example USD or EUR.');
  }

  return errors;
}

// The cleaned-up version of the fields that get saved (amount still in the original currency)
function cleanExpense({ merchant, amount, category, date, currency }) {
  return {
    merchant: merchant.trim(),
    amount: Math.round(Number(amount) * 100) / 100,
    category,
    date,
    currency: currency ? String(currency).toUpperCase() : 'USD',
  };
}

// Checks the :id route parameter
function parseId(value) {
  return /^\d+$/.test(value) ? Number(value) : null;
}

module.exports = { validateExpense, cleanExpense, parseId };
