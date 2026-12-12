// AI Agent Service (port 4003)
// The only service that talks to Groq. Its main task is spending insights:
// a tool-calling agent that looks up real data through the Expense, Budget
// and Currency services. It also reads receipt photos and short expense text.
const path = require('path');
const fs = require('fs');
const express = require('express');
const multer = require('multer');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const groq = require('./groq');
const { INSTRUCTIONS, cleanResult } = require('./receipt');
const { getInsights, validateRequest } = require('./insights');
const mock = require('./mock');
const { requireApiKey } = require('../shared/auth');

const app = express();
const PORT = process.env.AI_PORT || 4003;

app.use(express.json({ limit: '10kb' }));

// Receipt photos are kept in memory (never saved to disk), up to 5 MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, done) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) done(null, true);
    else done(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'receipt'));
  },
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'ai-service',
    mode: groq.isMock() ? 'mock' : 'live',
    model: groq.MODEL,
    groqKeyConfigured: groq.hasKey(),
  });
});

const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));

// Every route below needs the internal x-api-key header
app.use(requireApiKey);

// GET /ai/test: a simple Groq call to check that the key and model work
app.get('/ai/test', async (req, res) => {
  if (groq.isMock()) return res.json({ ok: true, mode: 'mock', reply: 'Mock mode: no Groq call was made.' });
  const reply = await groq.chat([
    { role: 'user', content: 'In one short sentence, give a college student one tip for sticking to a monthly budget.' },
  ]);
  res.json({ ok: true, model: groq.MODEL, reply });
});

// POST /ai/receipt (multipart form, field "receipt"): read a receipt photo
app.post('/ai/receipt', upload.single('receipt'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Upload a receipt image (JPEG, PNG, or WebP) in the "receipt" field.' });
  }

  if (groq.isMock()) return res.json(cleanResult(mock.receipt()));

  const imageUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  const reply = await groq.chat(
    [
      { role: 'system', content: INSTRUCTIONS },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read this receipt.' },
          { type: 'image_url', image_url: { url: imageUrl } },
        ],
      },
    ],
    { json: true }
  );

  res.json(cleanResult(groq.parseJson(reply)));
});

// POST /ai/parse-text  { "text": "chipotle 13.50" }: turn quick text into expense fields
app.post('/ai/parse-text', async (req, res) => {
  const text = req.body?.text;
  if (typeof text !== 'string' || text.trim() === '') {
    return res.status(400).json({ error: 'Send the expense as text, for example { "text": "chipotle 13.50" }.' });
  }
  if (text.length > 300) {
    return res.status(400).json({ error: 'Keep the text under 300 characters.' });
  }

  if (groq.isMock()) return res.json(cleanResult(mock.parseText(text)));

  const today = new Date().toISOString().slice(0, 10);
  const reply = await groq.chat(
    [
      { role: 'system', content: `${INSTRUCTIONS}\nIf no date is given, use today's date: ${today}.` },
      { role: 'user', content: `Expense: ${text.trim()}` },
    ],
    { json: true }
  );

  res.json(cleanResult(groq.parseJson(reply)));
});

// GET /ai/insights: the agent calls our services through tools and returns structured JSON
app.get('/ai/insights', async (req, res) => {
  const input = { currency: req.query.currency };
  const errors = validateRequest(input);
  if (errors.length) return res.status(400).json({ error: errors.join(' '), errors });
  res.json(await getInsights(input));
});

// POST /ai/insights  { "question": "...", "currency": "EUR" }: same, with an optional question
app.post('/ai/insights', async (req, res) => {
  const input = { question: req.body?.question, currency: req.body?.currency };
  const errors = validateRequest(input);
  if (errors.length) return res.status(400).json({ error: errors.join(' '), errors });
  res.json(await getInsights(input));
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

// Upload problems, Groq problems, and anything unexpected
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'The receipt image must be 5 MB or smaller.'
        : 'Upload one receipt image (JPEG, PNG, or WebP) in the "receipt" field.';
    return res.status(400).json({ error: message });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(400).json({ error: 'Request body is too large.' });
  }
  if (err instanceof groq.GroqError) {
    // 429 when Groq is rate-limited, 503 for any other AI problem
    return res.status(err.status === 429 ? 429 : 503).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong in the AI Agent Service.' });
});

app.listen(PORT, (err) => {
    // Express 5 passes listen errors here, e.g. the port is already used by an old server
    if (err) {
      console.error(`AI Agent Service could not start on port ${PORT}: ${err.code === 'EADDRINUSE' ? 'the port is already in use (an old server is still running)' : err.message}`);
      process.exit(1);
    }
  const keyNote = groq.isMock()
    ? 'AI_MODE=mock, Groq is not called'
    : groq.hasKey() ? 'Groq key loaded' : 'WARNING: GROQ_API_KEY is not set';
  console.log(`AI Agent Service running on http://localhost:${PORT} (model: ${groq.MODEL}, ${keyNote})`);
});
