# ExpenseTracker — SmartFin Student Finance API

SmartFin is a student-focused finance backend for tracking expenses, planning budgets and savings, forecasting cash flow, and exploring educational micro-investment scenarios. This repository contains the **Node.js/Express backend**. It does not include a connected web frontend.

## Current project status

The `/api/v1` backend contract contains 44 authenticated or public operations across onboarding, transactions, budgets, analytics, savings, simulations, health, liquidity, alerts, and what-if scenarios. The route groups are implemented and covered by automated unit/integration tests. See [`API.md`](./API.md) for request/response details, [`DATABASE.md`](./DATABASE.md) for persistence rules, and [`FRONTEND_GUIDE.md`](./FRONTEND_GUIDE.md) for the frontend integration handoff.

Most project logic uses transparent calculations and rules. An optional loopback FastAPI service now serves an experimental scikit-learn unusual-spending model trained and evaluated on synthetic data; the Node API keeps its rule-based behavior when that service is disabled or unavailable. The project does not automatically infer transaction categories or claim to detect impulse spending. Micro-savings and investment features are simulations; no money is transferred or invested.

## Features

- Student registration, cookie-based sessions, profile onboarding, income plans, fixed expenses, budgets, and savings goals.
- Manual transactions, CSV statement import with validation and duplicate detection, searchable transaction history, budget totals, category breakdowns, and monthly trends.
- Cash-flow forecasting, safe-to-spend estimates, upcoming essential expenses, rule and optional experimental ML unusual-spend signals, liquidity/runway checks, and a heuristic financial-health score.
- Virtual savings goals and allocations, configurable round-up and low-spend rules, and a savings ledger. Allocation requests are explicit and never debit a bank account.
- Educational projections for index-fund, liquid-fund, and digital-gold scenarios using server-defined return assumptions and beginning/end contribution timing.
- Derived alerts and non-mutating what-if scenarios for extra expenses, reduced income, allowance delays, and increased savings.

### Known product boundaries

- The public savings release operation appends a positive release to the virtual ledger and updates available cash; it does not move money through a bank.
- Round-up and low-spend allocations are initiated by the client through the savings API; they do not trigger a bank transfer.
- Investment returns are illustrative assumptions, not live product data, guarantees, personalized recommendations, or actual holdings.
- Alerts are refreshed from current analytics when `GET /alerts` is called. Financial health, anomaly, savings, and liquidity scores/signals are project heuristics, not validated financial standards.
- The Python model and service live in the project-level `ml/` directory. Synthetic evaluation is not real-world validation; anomaly results are advisory review prompts.

## Technology

- Node.js, Express 5, MongoDB, and Mongoose
- Zod request validation
- JWT in an HTTP-only cookie, bcrypt password hashing, CORS and request-origin checks
- `csv-parser` and `multer` for bounded CSV imports
- Jest and Supertest for tests

## API endpoint groups

Base URL: `http://localhost:5000/api/v1`.

| Group | Operations |
|---|---:|
| Auth | 4 |
| Profile | 2 |
| Transactions and CSV import | 6 |
| Budgets | 4 |
| Analytics and upcoming expenses | 6 |
| Savings | 11 |
| Investment options and simulations | 5 |
| Financial health | 1 |
| Liquidity risk | 1 |
| Alerts | 3 |
| What-if | 1 |
| **Total** | **44** |

All paths, schemas, validation rules, response shapes, and errors are documented in [`API.md`](./API.md).

## Run locally

Prerequisites: Node.js, npm, and a MongoDB instance (local or hosted).

From the cloned repository root, enter the backend directory first (skip `cd server` if the backend folder itself is the repository root):

```bash
cd server
npm ci
cp .env.example .env
```

Edit `.env` and set a MongoDB URI, a random `JWT_SECRET` of at least 32 characters, and the frontend origin(s). For a local MongoDB and frontend on port 5173, the example environment values are suitable after replacing the JWT secret.

Start the API:

```bash
npm run dev
```

The API listens on port `5000` by default. Check it with:

```bash
curl -i http://localhost:5000/healthz
```

The frontend must send requests with credentials enabled so the browser includes the session cookie. Its exact origin must appear in `FRONTEND_ORIGINS`. Use `COOKIE_SAME_SITE=lax` for same-site hosting or `none` over HTTPS for cross-site hosting; browser third-party-cookie policy can still block cross-site cookies. The frontend must never store or send the JWT itself.

```js
fetch('http://localhost:5000/api/v1/auth/me', {
  credentials: 'include',
});
```

For unsafe browser requests, send a same-site `Origin` or `Referer` that matches the configured allowlist. See `config/cors.js` and `middleware/csrfProtect.js`.

## Optional local anomaly ML service

The backend can call the project-level FastAPI service on loopback. From the project root, install the Python packages, generate synthetic data, train/evaluate once, then start the service:

```bash
python3 -m pip install -r ml/requirements.txt
python3 ml/data/generate_synthetic.py
python3 ml/train_anomaly.py
uvicorn ml.service:app --host 127.0.0.1 --port 8001
```

Set `ML_SERVICE_URL=http://127.0.0.1:8001` in `server/.env`. The service address is restricted to loopback. Analytics keeps its Node rule results if ML is off, unavailable, or times out. Repeated model selection should use `python3 ml/train_anomaly.py --validation-only`; run the full training command once for final test metrics on that generated split.

## Latest verification

Last verified on 2026-12-08: **14 Jest suites passed, 56 tests passed** using the isolated MongoDB test database.

## Run the full test suite

Tests use a separate MongoDB database whose name **must end in `_test`**. The test helpers clear their collections between tests; never point `MONGODB_TEST_URI` at development or production data.

Create a temporary local test database container (or start the existing one if you already created it):

```bash
docker start expensetracker-test-db || docker run -d --name expensetracker-test-db -p 27017:27017 mongo:8 --bind_ip_all
```

Run every unit and integration test:

```bash
MONGODB_TEST_URI='mongodb://127.0.0.1:27017/expensetracker_test' npm test
```

Stop the container after testing:

```bash
docker stop expensetracker-test-db
```

## Data and safety rules

- API money values are rupees with at most two decimal places; stored arithmetic uses integer paise.
- Planned income is not actual cash until recorded as an income transaction. Actual cash derives from opening balance plus posted income minus posted expenses.
- Virtual savings allocations reserve cash for planning but do not change actual cash or create transactions.
- Investment and what-if records are educational projections only. They do not create orders, holdings, actual transactions, or savings ledger entries.
- User-owned resources are scoped by the authenticated account. Cross-user resource IDs return `404`.

## Project documentation

- [`ARCHITECTURE.md`](./ARCHITECTURE.md): component architecture, feature inventory, data flows, and design boundaries

- [`API.md`](./API.md): complete `/api/v1` contract
- [`DATABASE.md`](./DATABASE.md): models, indexes, and derived-value rules
- [`FileStructure.md`](./FileStructure.md): server layout
- [`FRONTEND_GUIDE.md`](./FRONTEND_GUIDE.md): frontend workflows, API integration rules, and known product boundaries

For cross-site frontend/API hosting, set `COOKIE_SAME_SITE=none` and use HTTPS. Same-site deployments should keep `COOKIE_SAME_SITE=lax`. Browser third-party-cookie restrictions may still affect cross-site sessions.
