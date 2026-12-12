// API Gateway (port 4000)
// The React frontend only ever talks to this server. It forwards each
// /api/... request to the service that owns it, so the frontend never
// needs to know where the services run.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const http = require('http');
const fs = require('fs');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const cors = require('cors');
const { serviceKey, usingDevKey } = require('../services/shared/auth');

const app = express();
const PORT = process.env.GATEWAY_PORT || process.env.PORT || 4000;

// Where each service lives. /api/<prefix> is forwarded to <url>/<prefix>.
const SERVICES = {
  expenses: process.env.EXPENSE_SERVICE_URL || 'http://localhost:4001',
  budgets: process.env.BUDGET_SERVICE_URL || 'http://localhost:4002',
  ai: process.env.AI_SERVICE_URL || 'http://localhost:4003',
  currency: process.env.CURRENCY_SERVICE_URL || 'http://localhost:4004',
};

app.use(cors());

// API documentation (Swagger UI) at http://localhost:4000/docs
const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
// No express.json() here on purpose: the gateway passes request bodies
// (JSON or receipt images) straight through to the services.

// Simple request log, e.g. "POST /api/expenses -> 201 (12 ms)"
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start} ms)`);
  });
  next();
});

// GET /health: the gateway process itself is running (no service checks)
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'gateway' });
});

// GET /api/health: checks the gateway and every service behind it.
// 200 when everything is up, 503 when any service is down.
app.get('/api/health', async (req, res) => {
  const services = {};
  await Promise.all(
    Object.entries(SERVICES).map(async ([name, url]) => {
      try {
        const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500) });
        services[name] = response.ok ? 'up' : 'down';
      } catch {
        services[name] = 'down';
      }
    })
  );
  const allUp = Object.values(services).every((s) => s === 'up');
  const ordered = Object.fromEntries(Object.keys(SERVICES).map((name) => [name, services[name]]));
  res.status(allUp ? 200 : 503).json({ status: allUp ? 'ok' : 'degraded', gateway: 'up', services: ordered });
});

// Headers that describe one hop only and must not be copied to the next one
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer'];

// Forwards the request to a service and streams the answer back unchanged
// (same status code and body, including 204 with an empty body).
function forwardTo(serviceUrl, serviceName) {
  return (req, res) => {
    const target = new URL(req.originalUrl.replace(/^\/api/, ''), serviceUrl);

    const headers = { ...req.headers, host: target.host };
    for (const name of HOP_BY_HOP) delete headers[name];
    // Only the gateway knows the internal key; whatever the browser sent is replaced
    headers['x-api-key'] = serviceKey();

    const proxyReq = http.request(target, { method: req.method, headers }, (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.setTimeout(60000, () => proxyReq.destroy(new Error('timeout')));
    proxyReq.on('error', () => {
      if (!res.headersSent) {
        res.status(502).json({ error: `The API Gateway could not reach the ${serviceName} service.` });
      } else {
        res.end();
      }
    });

    req.pipe(proxyReq);
  };
}

app.use('/api/expenses', forwardTo(SERVICES.expenses, 'expense'));
app.use('/api/budgets', forwardTo(SERVICES.budgets, 'budget'));
app.use('/api/ai', forwardTo(SERVICES.ai, 'ai'));
app.use('/api/currency', forwardTo(SERVICES.currency, 'currency'));

// Anything else doesn't exist
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

app.listen(PORT, (err) => {
    // Express 5 passes listen errors here, e.g. the port is already used by an old server
    if (err) {
      console.error(`API Gateway could not start on port ${PORT}: ${err.code === 'EADDRINUSE' ? 'the port is already in use (an old server is still running)' : err.message}`);
      process.exit(1);
    }
  console.log(`API Gateway running on http://localhost:${PORT} (docs: http://localhost:${PORT}/docs)`);
  if (usingDevKey()) console.log('Note: SERVICE_API_KEY is not set in .env, so the built-in local development key is used.');
});
