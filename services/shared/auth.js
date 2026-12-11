// Internal API key shared by the gateway and every service.
// The gateway adds the x-api-key header to every request it forwards, and
// services add it when they call each other. The browser never sees it.
const crypto = require('crypto');

// Fallback so the project still runs on a fresh clone without SERVICE_API_KEY.
// Set your own value in .env for anything beyond local development.
const DEV_KEY = 'spendsmart-local-dev-key';

function serviceKey() {
  return process.env.SERVICE_API_KEY || DEV_KEY;
}

function sameKey(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Express middleware: every route except GET /health and /docs needs the key
function requireApiKey(req, res, next) {
  if (req.path === '/health' || req.path === '/docs' || req.path.startsWith('/docs/')) return next();
  if (!sameKey(req.get('x-api-key'), serviceKey())) {
    return res.status(401).json({ error: 'Missing or invalid x-api-key header.' });
  }
  next();
}

// Headers for a service-to-service request
function internalHeaders(extra = {}) {
  return { 'x-api-key': serviceKey(), ...extra };
}

function usingDevKey() {
  return !process.env.SERVICE_API_KEY;
}

module.exports = { requireApiKey, internalHeaders, serviceKey, usingDevKey };
