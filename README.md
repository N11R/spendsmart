# SpendSmart

**The Penny Pinchers · Group 11** · TCSS 460: Client/Server Programming for Internet Applications · Autumn 2026

**Members:** Mariam Hussein (frontend) · Nasra Hussein (backend and AI)

**Demo video:** [`docs/thepennypinchers_demo.mp4`](docs/thepennypinchers_demo.mp4) (in the submission ZIP; too large for GitHub) · **Slides:** [`docs/thepennypinchers_slides.pdf`](docs/thepennypinchers_slides.pdf) · **Repository:** https://github.com/N11R/spendsmart

---

## 1. Overview

College students on tight budgets often don't know where their money goes. Budgeting apps can cost money, need a bank login, or make users sort every purchase by hand. **SpendSmart** is a free, simple budget tracker for college students and young adults managing their own money for the first time. Students log expenses by typing them or scanning a receipt, set a monthly budget per category, get warned at 80% used, and ask an AI assistant that looks at their real spending and budgets before giving advice.

### Final feature status

| Feature (from Phase II) | Status | Notes |
|---|---|---|
| Add, edit and delete expenses | Implemented | Full CRUD through the gateway, with client and server validation |
| Category budgets with an 80% warning | Implemented | One monthly budget per category. Warning at 80% and when over budget |
| AI receipt scanning | Implemented | Groq vision model reads the photo; the student reviews the fields before saving |
| Spending dashboard | Implemented | Totals, budget bars per category and recent expenses |
| AI spending insights (tips and warnings) | Implemented | `/api/ai/insights` is a tool-calling agent. The React Insights page shows warnings and tips as cards labeled AI-generated, the linked expenses, and a "How this answer was produced" list of the tools used |
| Expenses in other currencies | Implemented (backend) | New in Phase III: our external API. Expenses paid in EUR, CAD, MXN, etc. are converted to USD |
| Quick-text entry ("chipotle 13.50") | Implemented (backend) | `/api/ai/parse-text` |
| User accounts and login | Deferred | Optional in Phase III. The app runs for one demo student (see Setup) |
| Cheaper-option suggestions | Deferred | Partly covered by the AI's money-saving tips |
| Budget alert notifications | Partially implemented | In-app warnings only, no email or push notifications |

**What changed:** In Phase II we planned Google Gemini for receipts. We switched to **Groq** (used in the course activities), which also supports tool calling. Since an AI API does not count as the external API, we added the **Frankfurter exchange-rate API** through a new Currency Service. Budgets are per category instead of per month and category, which kept the data model simple for a one-month view.

### Phase II feedback response

| Feedback | How we addressed it |
|---|---|
| Groq/AI does not count as the required external (non-AI) API | Added the Currency Service, which wraps the Frankfurter API (ECB exchange rates). Expenses in other currencies are converted to USD, and the AI has a `convert_currency` tool |
| AI tools must call our own services, not only answer prompts | The agent has 4 tools. Each one calls the Expense, Budget or Currency Service over HTTP with the internal key (see [AI Agent](#5-ai-agent)) |
| Make receipt scanning the first AI milestone (Phase I) | Done in Sprint 1: `POST /api/ai/receipt` with a review screen before saving |

---

## 2. Architecture

The React app talks **only** to the API Gateway. The gateway forwards each `/api/...` route to the service that owns it and adds the internal `x-api-key` header. Each data service has its own database, and services use each other's data only through their APIs.

### Service catalog

| Service | Port | Single responsibility | Data it owns | Calls | Owner |
|---|---|---|---|---|---|
| React frontend | 5173 | Pages, forms, receipt review, AI insights UI | — | API Gateway only | Mariam |
| API Gateway | 4000 | Public entry point: routing, internal key, 502 handling, `/api/health`, Swagger UI | — | All four services | Nasra |
| Expense Service | 4001 | Expenses CRUD and spending totals | MongoDB `spendsmart_expenses` | Budget Service, Currency Service | Nasra |
| Budget Service | 4002 | Category budgets, percent used and warnings | MongoDB `spendsmart_budgets` | Expense Service | Nasra |
| AI Agent Service | 4003 | Groq tool-calling insights, receipt and text reading | — (no database) | Groq API; Expense, Budget and Currency services (tools) | Nasra |
| Currency Service | 4004 | Exchange rates and conversion (integration service) | — (in-memory cache) | Frankfurter API | Nasra |

### Microservices architecture

![Microservices architecture](docs/diagrams/architecture.png)

### AI agent sequence

![AI agent sequence diagram](docs/diagrams/ai_agent_sequence.png)

Diagram sources (Mermaid) are in [`docs/diagrams/src/`](docs/diagrams/src).

---

## 3. Data

Two related collections, each owned by one service, linked by `category`. Budgets need spending totals, so the Budget Service asks the Expense Service for them (it never reads the expenses database). Every amount is stored in USD.

| Service | Collection | Fields |
|---|---|---|
| Expense Service | `expenses` | `id` (number), `merchant`, `amount` (USD), `category`, `date` (YYYY-MM-DD), `currency` ("USD"), `originalAmount`, `originalCurrency`, `exchangeRate` (only for converted expenses), `createdAt`, `updatedAt` |
| Expense Service | `counters` | Next expense id (`{ _id: "expenseId", seq }`) |
| Budget Service | `budgets` | `category` (unique), `budget` (USD per month) |

Categories: `Food`, `Groceries`, `Delivery`, `Transit`, `Rent`, `Other` (`services/shared/categories.js`).

**Sample expenses**

```json
{ "id": 24, "merchant": "DoorDash", "amount": 34, "category": "Delivery", "currency": "USD", "date": "2026-12-10" }
{ "id": 13, "merchant": "Tim Hortons (Vancouver trip)", "amount": 9.58, "category": "Food", "currency": "USD",
  "originalAmount": 13.25, "originalCurrency": "CAD", "exchangeRate": 0.723, "date": "2026-11-26" }
{ "id": 2, "merchant": "Safeway", "amount": 41.27, "category": "Groceries", "currency": "USD", "date": "2026-11-13" }
```

**Sample budgets**

```json
{ "category": "Delivery", "budget": 150 }
{ "category": "Rent", "budget": 900 }
{ "category": "Food", "budget": 200 }
```

**Seed data:** `npm run seed` loads 24 expenses over the last 28 days (dates are relative to today, so the data always looks current) and 6 budgets. Delivery and Groceries start over budget and Rent at 94%, so the warnings and AI insights have something to show.

**Why MongoDB (Atlas):** expenses and AI results are JSON-like documents, the driver works well with Node.js, and we practiced it in Activity 5B. Each data service uses its own database on the cluster (database-per-service). Queries live in each service's `db.js`/route handlers through the official MongoDB driver with filter objects (no string-built queries). For grading without Atlas, any local MongoDB works: set `MONGODB_URI=mongodb://127.0.0.1:27017`.

---

## 4. API

Base URL: `http://localhost:4000`. Interactive docs (Swagger UI, "Try it out" works):

| Spec | Swagger UI | File |
|---|---|---|
| **API Gateway (all public routes)** | http://localhost:4000/docs | [`gateway/openapi.yaml`](gateway/openapi.yaml) |
| Expense Service | http://localhost:4001/docs | [`services/expense-service/openapi.yaml`](services/expense-service/openapi.yaml) |
| Budget Service | http://localhost:4002/docs | [`services/budget-service/openapi.yaml`](services/budget-service/openapi.yaml) |
| AI Agent Service | http://localhost:4003/docs | [`services/ai-service/openapi.yaml`](services/ai-service/openapi.yaml) |
| Currency Service | http://localhost:4004/docs | [`services/currency-service/openapi.yaml`](services/currency-service/openapi.yaml) |

Service specs document the `x-api-key` security scheme. In a service's Swagger UI, click **Authorize** and enter your `SERVICE_API_KEY`.

### Public routes

| Method | Path | Service | Purpose |
|---|---|---|---|
| GET | `/api/health` | Gateway | Status of every service (200, or 503 if any is down) |
| GET | `/api/expenses?category=&limit=` | Expense | List expenses, newest first |
| POST | `/api/expenses` | Expense | Add an expense (optional `currency`). Returns `{ expense, budgetStatus }` |
| GET | `/api/expenses/totals` | Expense | Total spent per category |
| GET | `/api/expenses/:id` | Expense | One expense |
| PUT | `/api/expenses/:id` | Expense | Edit an expense |
| DELETE | `/api/expenses/:id` | Expense | Delete an expense (204) |
| GET | `/api/budgets` | Budget | Every budget with spent, remaining, percent used, warning |
| GET | `/api/budgets/:category` | Budget | One budget's status |
| PUT | `/api/budgets/:category` | Budget | Set or change a budget `{ "budget": 200 }` |
| DELETE | `/api/budgets/:category` | Budget | Remove a budget (204) |
| GET / POST | `/api/ai/insights` | AI Agent | Tool-calling spending insights (POST takes `{ question, currency }`) |
| POST | `/api/ai/receipt` | AI Agent | Read a receipt photo (multipart field `receipt`) |
| POST | `/api/ai/parse-text` | AI Agent | Read quick text like `chipotle 13.50` |
| GET | `/api/ai/test` | AI Agent | One small Groq call to check the key |
| GET | `/api/currency/convert?amount=&from=&to=` | Currency | Convert an amount (Frankfurter API) |
| GET | `/api/currency/rates?base=` | Currency | Today's exchange rates |
| GET | `/api/currency/currencies` | Currency | Supported currency codes |

**Errors** use one shape everywhere: `{ "error": "Expense 999 was not found." }`. Validation errors (400) also list each problem in `errors`. Status codes: 200, 201, 204, 400, 401 (service called without the key), 404, 429 (Groq or Frankfurter rate limit), 500, 502 (gateway can't reach a service), 503 (AI or exchange-rate API unavailable).

**Service-to-service composition:** When a student saves an expense paid in euros, the **Expense Service** calls the **Currency Service**, which gets today's rate from the Frankfurter API, and saves the amount in USD with the original amount and rate. After saving, the Expense Service asks the **Budget Service** for that category's status, and the Budget Service in turn asks the Expense Service for spending totals, so one `POST /api/expenses` returns the saved expense together with an up-to-date budget warning. The AI agent's tools are further service-to-service calls.

**`npm run lint:api`** (Redocly CLI, all five specs):

```
validating gateway/openapi.yaml using lint rules for api 'gateway'...
gateway/openapi.yaml: validated in 95ms
validating services/expense-service/openapi.yaml using lint rules for api 'expense-service'...
services/expense-service/openapi.yaml: validated in 19ms
validating services/budget-service/openapi.yaml using lint rules for api 'budget-service'...
services/budget-service/openapi.yaml: validated in 14ms
validating services/ai-service/openapi.yaml using lint rules for api 'ai-service'...
services/ai-service/openapi.yaml: validated in 23ms
validating services/currency-service/openapi.yaml using lint rules for api 'currency-service'...
services/currency-service/openapi.yaml: validated in 22ms
Woohoo! Your API descriptions are valid. 🎉
```

---

## 5. AI Agent

**User task:** "Look at my spending and budgets and tell me where I'm overspending and how to save." The student opens AI Insights (optionally with a question and a currency), and the agent looks up their real data through our services before answering.

**How it works:** `GET or POST /api/ai/insights` → AI Agent Service sends the request and 4 tool definitions to Groq (`qwen/qwen3.8-27b`, set in `GROQ_MODEL`). Groq decides which tools to call; the service runs them, sends the results back, and repeats until Groq returns the final JSON. Code: [`services/ai-service/insights.js`](services/ai-service/insights.js) (agent loop) and [`tools.js`](services/ai-service/tools.js) (tool schemas and handlers).

### Tools

| Tool | Purpose | Arguments | Calls |
|---|---|---|---|
| `get_spending_by_category` | Total spent per category | none | Expense Service `GET /expenses/totals` |
| `get_budget_status` | Budget, spent, remaining, percent used, warning | `category` (enum) | Budget Service `GET /budgets/:category` (which calls the Expense Service) |
| `get_recent_expenses` | Real expenses with ids, to point at specific purchases | `limit` (1–20), `category` (optional) | Expense Service `GET /expenses?category=&limit=` |
| `convert_currency` | Show amounts in another currency (only when asked) | `amount`, `to` | Currency Service `GET /currency/convert` → Frankfurter API |

Every tool sends the internal `x-api-key`. Tool errors are returned to the model as data, so one failing service doesn't crash the agent.

### Output schema

`InsightsResponse` in [`services/ai-service/openapi.yaml`](services/ai-service/openapi.yaml) (also in the gateway spec). The service **validates every answer against this same schema with Ajv** ([`schema.js`](services/ai-service/schema.js)) before returning it, so the docs and the validation can't drift apart.

```json
{
  "mode": "live | mock",
  "summary": "string",
  "insights": [ { "type": "warning | tip", "category": "Delivery | ... | null", "message": "string", "expenseIds": [24, 22] } ],
  "toolsUsed": [ { "tool": "get_budget_status", "args": { "category": "Delivery" } } ],
  "aiGenerated": true,
  "generatedAt": "2026-12-10T19:02:11.000Z"
}
```

### Sample trace

From the seed data (`GET /api/ai/insights`):

```json
{
  "summary": "You have spent $1372.91 across 6 categories.",
  "insights": [
    { "type": "warning", "category": "Rent", "message": "You have used 94% of your Rent budget ($50 left).", "expenseIds": [1] },
    { "type": "warning", "category": "Delivery", "message": "You are over your Delivery budget: $197.35 of $150.", "expenseIds": [24, 22, 19] },
    { "type": "warning", "category": "Groceries", "message": "You are over your Groceries budget: $160.27 of $150.", "expenseIds": [20, 15, 8] },
    { "type": "tip", "category": "Rent", "message": "Rent is your biggest category at $850. Small cuts here save the most.", "expenseIds": [] }
  ],
  "toolsUsed": [
    { "tool": "get_spending_by_category", "args": {} },
    { "tool": "get_budget_status", "args": { "category": "Rent" } },
    { "tool": "get_recent_expenses", "args": { "category": "Rent", "limit": 3 } },
    { "tool": "get_budget_status", "args": { "category": "Delivery" } },
    { "tool": "get_recent_expenses", "args": { "category": "Delivery", "limit": 3 } },
    { "tool": "get_budget_status", "args": { "category": "Groceries" } },
    { "tool": "get_recent_expenses", "args": { "category": "Groceries", "limit": 3 } }
  ],
  "aiGenerated": true
}
```

### Guardrails

- **Grounding:** the prompt tells the model to use only tool results and never invent expenses. `expenseIds` that no tool returned are removed before the answer is sent.
- **Step limit:** at most 5 Groq round trips per request, and 60 seconds in total (30-second timeout per Groq call).
- **Input limits:** `question` up to 300 characters, `currency` must be a 3-letter code, quick text up to 300 characters, receipt images up to 5 MB (JPEG, PNG, WebP), JSON bodies up to 10 KB.
- **Validated output:** answers that don't match `InsightsResponse` return 503 instead of bad data.
- **Friendly errors:** 429 when Groq is rate-limited ("The AI is busy…"), 503 for any other AI failure. If the AI Agent Service is stopped, the gateway returns 502 and the rest of the app keeps working.
- **Model fallback:** if `GROQ_MODEL` is removed, the service retries with `GROQ_FALLBACK_MODEL` (`openai/gpt-oss-20b`).
- **Key safety:** only the AI Agent Service has the Groq key, read from `.env`. It is never sent to the browser.
- **Mock mode:** with `AI_MODE=mock`, no Groq call is made. The service still calls the real tools (so it uses our services and data) and builds a schema-valid answer with simple rules. Receipts return a fixed "Campus Market (mock)" receipt.

**Exemplary enhancement:** the JSON-schema output reused from `openapi.yaml` for validation, plus grounding checks on expense ids.

### Limitations and ethical considerations

- **Not financial advice:** tips are general budgeting suggestions. The UI labels them as AI-generated so students can judge them.
- **Overreliance:** the AI can phrase things too confidently. Numbers come from our services, but the wording is the model's, so students should check the linked expenses.
- **Bias:** the model may assume a "typical" student (for example, that delivery is always optional) and miss people with dietary, disability or schedule reasons.
- **Privacy:** spending data is sent to Groq to generate insights, and receipt photos are sent for reading (kept in memory only, never saved). Students shouldn't upload receipts with personal details. The demo uses seeded data.
- **Preview model:** `qwen/qwen3.8-27b` is a Groq preview model and may be removed; the fallback model covers this.

---

## 6. Setup and Run

**Prerequisites:** Node.js 24 or newer (20.19+ also works), and a MongoDB database: a free MongoDB Atlas cluster or a local MongoDB. A Groq API key is only needed for live AI (`AI_MODE=live`).

```bash
git clone https://github.com/N11R/spendsmart.git
cd spendsmart
npm run install-all       # installs the root tools, the gateway, all four services and the frontend
cp .env.example .env      # then edit .env (see below)
npm run seed              # loads 24 expenses and 6 budgets
npm start                 # starts the gateway, all four services and the React app
```

Open **http://localhost:5173**.

### `.env` (one file in the project root, read by every service)

Everything is listed in [`.env.example`](.env.example):

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | Yes | Atlas URI, or `mongodb://127.0.0.1:27017` for a local MongoDB |
| `SERVICE_API_KEY` | Recommended | Internal key for `x-api-key`. If it's missing, a built-in local development key is used (the gateway prints a note) |
| `AI_MODE` | No | `mock` (default in `.env.example`, no Groq key needed) or `live` |
| `GROQ_API_KEY` | Only for live AI | From https://console.groq.com/keys |
| `GROQ_MODEL` / `GROQ_FALLBACK_MODEL` | No | Default `qwen/qwen3.8-27b` / `openai/gpt-oss-20b` |
| `FRANKFURTER_URL` | No | Default `https://api.frankfurter.dev/v1` (no key needed) |
| `*_PORT`, `*_SERVICE_URL` | No | Ports and service URLs (defaults in the table below) |

`.env` is ignored by Git. **Graders:** with `AI_MODE=mock` and any MongoDB, the whole app runs without our keys.

**Demo user:** login is not part of this version. The app works for one demo student, and the seed data is that student's month.

### URLs and ports

| What | URL |
|---|---|
| React app | http://localhost:5173 |
| API Gateway + Swagger UI | http://localhost:4000 · http://localhost:4000/docs |
| Health of every service | http://localhost:4000/api/health |
| Expense / Budget / AI / Currency services | ports 4001 / 4002 / 4003 / 4004 (Swagger UI at `/docs` on each) |

### How to test the main features

1. **Dashboard:** open http://localhost:5173. You'll see totals, budget bars (Delivery and Groceries over budget) and recent expenses.
2. **Expenses:** add an expense, edit it, then delete it. Try an empty merchant to see validation.
3. **Receipt:** Expenses → scan a receipt. Check the fields, then save.
4. **Budgets:** set the Food budget to 250 and watch the bar change.
5. **Currency:** in Swagger (http://localhost:4000/docs) run `POST /api/expenses` with the "euros" example. The saved expense shows the USD amount, the original amount and the rate.
6. **AI insights:** open the **Insights** page and click **Get my insights**. Open "How this answer was produced" to see the tools the AI called (raw JSON: http://localhost:4000/api/ai/insights).
7. **Resilience:** while `npm start` is running, stop one service from a second terminal, for example the AI Agent Service: `kill $(lsof -ti :4003)` (macOS/Linux). Open http://localhost:4000/api/health: it returns 503 with `ai: down`, `/api/ai/insights` returns 502, and the other pages keep working. Restart with `npm start --prefix services/ai-service`.

**Troubleshooting:** a page says a service is "not connected" → check the `npm start` terminal for that service's error (usually `MONGODB_URI`). "Address already in use" → an old server is still running; close it and run `npm start` again. Groq errors → `npm run test-groq` (401 = wrong key, 429 = rate limit), or set `AI_MODE=mock`.

---

## 7. Testing

**Automated tests:** `npm test` (Node's built-in test runner, [`tests/api.test.js`](tests/api.test.js)).

The test run starts the gateway and all four services on separate ports (5100–5104), with separate test databases (`spendsmart_test_expenses`, `spendsmart_test_budgets`), a fake Frankfurter API with fixed rates, and `AI_MODE=mock`. It seeds the test databases, runs every test through the gateway (except the direct 401 calls), stops services to test failures, and shuts everything down. It only needs `MONGODB_URI` in `.env` and never touches your real data.

| # | Test (request) | Expected | Result |
|---|---|---|---|
| 1 | `GET /api/health` | 200, all four services `up` | Pass |
| 2 | `GET /api/expenses` | 200, 20+ seeded expenses, newest first | Pass |
| 3 | `POST /api/expenses` (valid) | 201 with `expense` and `budgetStatus` | Pass |
| 4 | `GET /api/expenses/:id` | 200 with that expense | Pass |
| 5 | `PUT /api/expenses/:id` | 200, amount updated | Pass |
| 6 | `DELETE /api/expenses/:id`, then `GET` | 204 with empty body, then 404 | Pass |
| 7 | `POST /api/expenses` (empty merchant, negative amount, bad category and date) | 400 `{ error, errors[4] }` | Pass |
| 8 | `GET /api/expenses/abc` and `/api/expenses/99999` | 400 and 404 | Pass |
| 9 | Each service called **directly** without / with a wrong `x-api-key` | 401 `{ "error": "Missing or invalid x-api-key header." }`; `/health` 200 without a key | Pass |
| 10 | `PUT`, `GET`, `DELETE /api/budgets/...`, invalid category, non-number budget | 200, 200, 204 then 404, 400, 400 | Pass |
| 11 | `GET /api/budgets/Delivery` (seed data) | 200, ≥100% used, "over your Delivery budget" warning | Pass |
| 12 | `GET /api/currency/convert?amount=20&from=EUR&to=USD`, then `from=XYZ`, then `amount=-1` | 200 (rate 1.1, result 22), 400, 400 | Pass |
| 13 | `POST /api/expenses` with `currency: "EUR"` | 201, amount 11 USD, original 10 EUR, rate 1.1 | Pass |
| 14 | `GET /api/ai/insights` (mock mode) | 200, schema-valid, `aiGenerated`, tools used, every `expenseId` is a real expense, Delivery warning | Pass |
| 15 | `POST /api/ai/insights` with `currency: "EUR"`, then a 301-character question | 200 using `convert_currency`, then 400 | Pass |
| 16 | `POST /api/ai/parse-text` "chipotle 13.50", then empty text | 200 (13.5, Food), then 400 | Pass |
| 17 | `GET /api/nothing-here` | 404 `{ error }` | Pass |
| 18 | Currency Service **stopped**: convert, health, USD expense, EUR expense | 502 "could not reach the currency service", health 503, USD expense 201, EUR expense 503 friendly message | Pass |
| 19 | AI Agent Service **stopped**: `GET /api/ai/insights`, `GET /api/expenses` | 502 "could not reach the ai service", expenses still 200 | Pass |

```
$ npm test
ok 1 - 1. GET /api/health reports every service as up
...
ok 19 - 19. With the AI Agent Service stopped, the gateway returns 502 for AI routes and expenses still work
# tests 19
# pass 19
# fail 0
```

**Live AI check:** `npm run test-groq` makes one real Groq call. With `AI_MODE=live`, `GET /api/ai/insights` made 7 tool calls in one request (Dec 4) and returned real numbers from our services.

---

## 8. Team

### Contributions and service ownership

| Member | Owns | Main work |
|---|---|---|
| **Nasra Hussein** (Scrum Master, Phase III) | API Gateway, Expense, Budget, AI Agent and Currency services, databases, OpenAPI specs, tests | Gateway with internal key, 502 handling and health; MongoDB data services with seed scripts and service-to-service calls; Groq receipt reading and text parsing; tool-calling agent with schema validation and mock mode; Currency Service with the Frankfurter API; five OpenAPI specs with Swagger UI; 19 automated tests; README and diagrams |
| **Mariam Hussein** (Team Leader, Sprint 2) | React frontend | Routed pages (Dashboard, Expenses, Receipt Review, Budgets, Insights), API client, expense add/edit/delete, budget form, receipt review screen, loading/error/empty states, styling |

Team Leader rotated each sprint (Sprint 1: Nasra, Sprint 2: Mariam). We met at least weekly and used Discord for daily updates.

### AI Assistance

| | |
|---|---|
| **Tools used** | Claude (Anthropic) |
| **What it helped with** | Clarifying the Phase III requirements and checking our plan against them; brainstorming ideas (for example the currency conversion feature and the AI agent's tools); finding and fixing bugs and debugging errors while we built and tested the services |
| **Significant AI-suggested code** | Parts of the backend, such as the internal x-api-key check, the Currency Service, the AI output validation and the automated test setup |
| **How we reviewed it** | We read and understood every change before committing it, ran all services locally, ran `npm test` and `npm run lint:api`, tried each route in Swagger UI, and tested the live Groq agent and mock mode ourselves |
| **What we did ourselves** | The project idea, features and service design, budget rules and categories, testing with real receipts and data, the React frontend, and the demo |

### Final Sprint Review (Sprint 3, Dec 5 – Dec 11)

| | |
|---|---|
| **Team status** | 🟢 On track. All services, the React frontend and the AI feature are done and tested |
| **Sprint goal** | Add the external API, harden the services (internal key, errors, health, AI guardrails), finish OpenAPI and tests, and record the demo |
| **Service status** | Gateway, Expense, Budget, AI Agent and Currency services: working and documented. React frontend: working, including the AI Insights page |
| **Completed** | Currency Service with the Frankfurter API and EUR→USD expenses; x-api-key on every service (401 without it); 502 from the gateway and 503 health; AI guardrails, `toolsUsed`/`aiGenerated`, grounding check and schema validation; model fallback; OpenAPI + Swagger UI for every service; `npm run lint:api` for all specs; 19 automated tests; 24-expense seed; README with diagrams; slides |
| **Added / changed** | Added the Currency Service and the `convert_currency` tool (grader feedback). Added `POST /api/ai/insights` with an optional question. Changed AI errors from 422 to the required 429/503 |
| **Carried over / deferred** | Login and per-user data, notifications, cheaper-option suggestions |
| **Who did what** | Nasra: all backend work above. Mariam: frontend pages, AI Insights page with the tool trace and linked expenses, success messages, mobile layout, demo flow |
| **Risks** | Groq preview model or rate limits during the demo → mock mode and a fallback model. Atlas network access for graders → a local MongoDB works too |

**Retrospective**

- **Went well:** agreeing on the API early let us work in parallel (backend vs. frontend). Mock mode let us build and test without using our Groq quota. Automated tests caught problems before the demo.
- **Didn't go well:** we lost time over the break and had few commits between Nov 21 and Dec 3, which pushed work into the last sprint. We also picked an AI API as our "external API" before checking the rules.
- **Would change:** push small commits daily, write each service's `openapi.yaml` before building it, and set up the automated tests in Sprint 1 instead of Sprint 3.

### Challenges and future work

- **Challenges:** getting the Groq tool-calling message format right (tool results need `tool_call_id`), stripping `<think>` reasoning from replies, keeping one error shape across five processes, and making the gateway pass 204 responses through unchanged.
- **Future work:** login with per-user data (JWT at the gateway), saving AI insights and their traces in a database, human-in-the-loop "apply this suggestion" actions, monthly budget history, Docker Compose, and deployment.
