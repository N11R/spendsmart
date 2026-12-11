// Client for the Frankfurter API (https://frankfurter.dev): free exchange rates
// published by the European Central Bank. No API key is needed.
// Responses are cached so we stay well under any rate limit.
const BASE_URL = (process.env.FRANKFURTER_URL || 'https://api.frankfurter.dev/v1').replace(/\/$/, '');
const RATES_TTL_MS = 60 * 60 * 1000; // rates change once a day, so 1 hour is plenty
const CURRENCIES_TTL_MS = 24 * 60 * 60 * 1000;

// Thrown when Frankfurter can't be reached or answers with an error
class ExternalApiError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.status = status;
  }
}

const cache = new Map();

async function getJson(path) {
  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new ExternalApiError('The exchange-rate API could not be reached. Try again later.');
  }
  if (response.status === 429) {
    throw new ExternalApiError('The exchange-rate API is busy. Wait a minute and try again.', 429);
  }
  if (!response.ok) {
    throw new ExternalApiError(`The exchange-rate API returned an error (${response.status}).`);
  }
  return response.json();
}

async function cached(key, ttl, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = await load();
  cache.set(key, { value, at: Date.now() });
  return value;
}

// { USD: "United States Dollar", EUR: "Euro", ... }
function getCurrencies() {
  return cached('currencies', CURRENCIES_TTL_MS, () => getJson('/currencies'));
}

// { base, date, rates: { EUR: 0.92, ... } }
function getRates(base) {
  return cached(`rates:${base}`, RATES_TTL_MS, () => getJson(`/latest?base=${encodeURIComponent(base)}`));
}

function clearCache() {
  cache.clear();
}

module.exports = { getCurrencies, getRates, clearCache, ExternalApiError, BASE_URL };
