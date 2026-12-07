# ExpenseTracker / SmartFin — Backend Architecture

This document explains the backend as a system: how a request moves through it, what each component owns, how financial data is represented, what the product currently supports, and what remains. It is an orientation guide; use [API.md](./API.md) for exact endpoint contracts and [DATABASE.md](./DATABASE.md) for schema and index details.

## 1. Project at a glance

ExpenseTracker (also presented as SmartFin) is a student-focused personal finance API. It supports expense and income logging, student budget onboarding, cash-flow estimates, virtual savings goals, and educational investment projections.

| Area | Current state |
|---|---|
| Backend | Node.js, Express 5, JavaScript, REST API under `/api/v1` |
| Database | MongoDB with Mongoose models and indexes |
| Validation | Zod request validators; Mongoose schema validation |
| Authentication | Signed JWT in an HttpOnly cookie; server-side `authVersion` revocation |
| Currency | INR; API values in rupees, stored calculations in integer paise |
| API size | 44 operations, plus `GET /healthz` for service health |
| Frontend | Not included in this backend repository |
| ML | No Python service or trained model is included; analytics are JavaScript rules/statistics |
| Latest automated verification | 13 Jest suites, 47 tests passed against the isolated MongoDB test database |

## 2. Architecture overview

The backend uses a layered structure. Routes connect paths to middleware and controllers. Controllers handle HTTP input/output and delegate business logic to services. Services query and update Mongoose models. Shared utilities handle money, dates, pagination, and response formatting.

```mermaid
flowchart LR
    FE[Browser frontend] -->|JSON or multipart; credentials include| CORS[CORS and Express app]
    CORS --> ROUTE[Route group]
    ROUTE --> AUTH[JWT auth for protected routes]
    AUTH --> CSRF[Origin and Referer check on writes]
    CSRF --> VALID[Zod validation]
    VALID --> CTRL[Controller]
    CTRL --> SVC[Domain service]
    SVC --> MODEL[Mongoose models]
    MODEL --> DB[(MongoDB)]
    SVC --> UTIL[Money, date, pagination, formulas]
    UTIL --> SVC
    CTRL --> OK[Success response]
    ROUTE --> NF[Not-found handler]
    CTRL --> ERR[Global error handler]
    OK --> FE
    NF --> FE
    ERR --> FE
```

### Request lifecycle

1. `index.js` loads environment settings, connects MongoDB, creates the Express app, and listens on the configured port. It closes the HTTP server and database connection on shutdown signals.
2. `app.js` installs security and parsing middleware, exposes `/healthz`, and mounts route groups under `/api/v1`.
3. Public auth routes validate input and apply the auth rate limiter. Protected routes verify the cookie JWT, validate request parameters/query/body, and apply the origin check to write methods.
4. Controllers call domain services. Services enforce ownership, financial rules, idempotency, and calculations before using Mongoose.
5. Successful results use `{success:true,data:...}`; list endpoints may include `pagination` and analytics may include `meta` or `dataQuality`.
6. Unknown paths go through the not-found handler. Application errors go through the global error handler and use `{success:false,error:{code,message,details?}}`.

## 3. Code component map

| Component | Location | Responsibility |
|---|---|---|
| Startup | `index.js` | Load configuration, connect MongoDB, start server, close resources on shutdown |
| App composition | `app.js` | Install CORS, JSON parser and cookies; mount route groups and error handlers |
| Configuration | `config/` | Validate environment, connect/disconnect MongoDB, set CORS origins and rate limits |
| Routes | `routes/*.routes.js` | Define HTTP methods/paths and attach auth, write-origin and validation middleware |
| Controllers | `controllers/` | Translate request/response concerns and delegate to services |
| Validators | `validators/` | Define strict Zod shapes, accepted enums, date/money formats and pagination bounds |
| Services | `services/` | Hold business rules, persistence orchestration, analytics, imports and simulations |
| Models | `models/` | Define document fields, validation, ownership references and database indexes |
| Middleware | `middleware/` | Verify session JWTs, check unsafe request origins, validate requests, normalize errors |
| Utilities | `utils/` | Convert rupees/paise, handle timezone boundaries, paginate, format envelopes and calculate formulas |
| Constants | `constants/` | Store the server-defined investment scenario catalog |
| Tests | `tests/unit`, `tests/integration` | Cover pure functions and API/database workflows |

### Domain modules

| Domain | Route group | Main service(s) | Main stored data |
|---|---|---|---|
| Accounts | `/auth` | `auth.service.js` | `User` |
| Student profile | `/profile` | `profile.service.js` | `Profile` |
| Transactions and imports | `/transactions` | `transactions.service.js`, `csv.service.js` | `Transaction`, `ImportBatch` |
| Budgets | `/budgets` | `budgets.service.js` | `Budget` |
| Analytics and unusual spending | `/analytics` | `analytics.service.js`, `forecast.service.js`, `anomaly.service.js` | Reads transactions, profile and savings ledger |
| Planned fixed expenses | `/expenses/upcoming` | `expenses.service.js` | `Profile.fixedExpenses` |
| Virtual savings | `/savings` | `savings.service.js` | `SavingsGoal`, `SavingsRule`, append-only `SavingsEntry` |
| Investment education | `/investment-options`, `/investment-simulations` | `investment.service.js` | `InvestmentSimulation` |
| Financial health | `/financial-health` | `health.service.js` | Derived from profile, budgets, transactions, savings and risk |
| Liquidity | `/risk/liquidity` | `risk.service.js` | Derived from profile, transactions and planned expenses |
| Alerts | `/alerts` | `alerts.service.js` | Derived, user-owned `Alert` records |
| What-if planning | `/what-if` | `whatif.service.js` | Transient calculations; no financial record is created |

## 4. Data model and ownership

Every private resource is scoped to the authenticated `User`. A request body cannot select another `userId`; services take it from verified auth middleware. Cross-user resource lookups return `404` rather than revealing whether an ID exists.

```mermaid
erDiagram
    USER ||--o| PROFILE : configures
    USER ||--o{ TRANSACTION : records
    USER ||--o{ IMPORT_BATCH : imports
    IMPORT_BATCH ||--o{ TRANSACTION : contains
    USER ||--o{ BUDGET : plans
    USER ||--o{ SAVINGS_GOAL : owns
    USER ||--o| SAVINGS_RULE : configures
    SAVINGS_GOAL ||--o{ SAVINGS_ENTRY : tracks
    TRANSACTION o|--o{ SAVINGS_ENTRY : may_trigger_round_up
    USER ||--o{ INVESTMENT_SIMULATION : saves
    USER ||--o{ ALERT : receives
```

- `User` owns login identity and `authVersion`; incrementing that version invalidates previously issued JWT cookies.
- `Profile` contains planned income, the optional actual opening cash baseline, timezone, risk preference, target savings, and fixed-expense plans.
- `Transaction` contains posted income or expense records. The amount is stored as a positive paise magnitude and the `type` determines whether it adds or subtracts from cash.
- `ImportBatch` records a CSV import outcome, not the uploaded file. Exact file bytes plus resolved mapping and date format form an idempotency key.
- `Budget` stores a category/month limit. Actual spend and remaining values are computed from expense transactions.
- `SavingsGoal`, `SavingsRule` and `SavingsEntry` model virtual savings goals, rule settings, and append-only allocations/releases.
- `InvestmentSimulation` stores the assumptions/results used for a saved educational scenario, not a holding or order.
- `Alert` stores derived advisory alerts with read/dismiss state and a stable deduplication key.

See [DATABASE.md](./DATABASE.md) for all fields, indexes, invariants, and references.

## 5. Financial data rules

These rules keep planned values, actual cash, and simulations separate:

1. API money is INR in rupees, for example `125.50`. Persisted arithmetic uses integer paise (`12550`). Frontends must not multiply returned values by 100.
2. Monthly allowance, stipend, other income, and fixed-expense plans are expectations only. They never become cash or transactions automatically.
3. Actual cash is opening balance plus posted income minus posted expenses after the opening-balance date. Without an opening balance, cash-dependent values are `null`, not zero.
4. Savings allocations earmark known cash; they do not debit cash or create expenses. Releases reduce the earmark and increase available cash, but do not create bank transfers or income.
5. `availableCash = max(0, actualCash - reservedSavings)`. `availableToSpend` subtracts upcoming essential planned expenses for the endpoint’s horizon.
6. Forecasts, health scores, investment scenarios, alerts, and what-if results are estimates/advisory outputs. They do not post transactions or execute financial actions.

## 6. Feature inventory

### Implemented in the backend

| Feature | What is available |
|---|---|
| Authentication | Registration, login, current-user lookup, HTTP-only session cookie, logout revocation |
| Onboarding | Student income plan, optional opening balance, timezone/risk preference, fixed expenses, savings target |
| Transactions | Create, list/filter, read, edit, delete income and expense transactions |
| CSV import | Bounded upload, column mapping, validation, row-level outcomes, 500-row batched writes, exact-retry idempotency, identical-looking row preservation |
| Budgets | User/category/month limits with computed actual spend and remaining budget |
| Dashboard analytics | Monthly totals, category breakdown, metric-filtered monthly trends |
| Cash planning | Daily safe-to-spend, upcoming essentials, forecast based on observed expenses with planned essentials as a minimum |
| Anomaly signals | Explainable JavaScript rule flags unusually large category expenses when history is sufficient |
| Savings | Goals, ledger, bounded release, virtual manual allocations, client-triggered round-up and low-spend allocations, daily limit |
| Investment education | Server-defined index-fund/liquid-fund/digital-gold assumptions and contribution simulations |
| Risk and health | Liquidity/runway guardrail and a weighted heuristic financial-health score |
| Alerts | Derived budget, unusual-spend, cash-shortage, upcoming-expense and liquidity alerts |
| What-if | Non-mutating extra-expense, income-reduction, allowance-delay and savings-increase scenarios |

### How the calculated features work

- **Forecast:** estimates daily spending from recent transaction history (normally the prior three full months; current-month history is a fallback when available). Upcoming essential profile expenses form a minimum expense estimate when they exceed the historical estimate. Planned income is returned separately as expected income; actual cash is unchanged.
- **Anomaly signal:** compares an expense with the recent three-month average for its category and flags unusually large amounts using a transparent rule. With insufficient history, it does not invent an anomaly. It does not infer impulse intent or fraud.
- **Savings rules:** round-up amounts are checked against the linked expense and configured step. Low-spend streak rewards verify the configured run of low-spend days against a 30-day baseline and minimum history requirement. Both are API-triggered virtual ledger entries subject to the configured daily limit; no background job moves funds.
- **Investment simulator:** compares monthly contribution scenarios using server-defined return assumptions and contribution timing. Results are projections, not observed or guaranteed returns.
- **Health and alerts:** health is a weighted heuristic across budget adherence, savings consistency, expense stability, emergency liquidity, and investment affordability. Alert listing refreshes derived signals and returns advisory records.

### Partial or not included

- Automatic transaction category inference is not implemented. Manual entries need a category; a CSV row with no category becomes `other`.
- There is no trained Python/Pandas/Scikit-learn service. Forecasting and unusual-spend analysis use transparent JavaScript calculations.
- Anomaly signals do not determine impulse intent or fraud. They only flag spending patterns/rules.
- Savings rules are invoked through API requests; there is no scheduled background job that autonomously transfers money.
- CSV import currently expects one amount column and one type/direction column. Separate Debit/Credit columns and additional local date formats require preprocessing.
- Investment options are simulations using fixed illustrative assumptions; there are no live market prices, brokerage orders, holdings, or bank connections.
- Emergency mode is a client-visible state derived from liquidity, forecast, alerts and what-if responses; no persisted emergency-mode endpoint exists.
- This repository has no frontend, UI design system, deployment manifest, or production hosting configuration.

## 7. HTTP API map

All application routes start with `/api/v1`. The contract has 44 operations:

| Group | Count | Main paths |
|---|---:|---|
| Auth | 4 | `/auth/*` |
| Profile | 2 | `/profile` |
| Transactions and CSV | 6 | `/transactions*` |
| Budgets | 4 | `/budgets` |
| Analytics | 5 | `/analytics/*` |
| Upcoming expenses | 1 | `/expenses/upcoming` |
| Savings | 11 | `/savings*` including `/savings/releases` |
| Investment | 5 | `/investment-options`, `/investment-simulations*` |
| Financial health | 1 | `/financial-health` |
| Liquidity | 1 | `/risk/liquidity` |
| Alerts | 3 | `/alerts*` |
| What-if | 1 | `/what-if` |

`GET /healthz` is a liveness endpoint outside the versioned 44-operation contract. Exact queries, request bodies, response fields, and error codes are in [API.md](./API.md).

## 8. Security and configuration

- `config/env.js` validates `NODE_ENV`, `PORT`, MongoDB URI, JWT secret, CORS origins, cookie settings, and proxy trust.
- The JWT secret must be at least 32 characters and cannot be a known placeholder. Set a unique random value in `.env`; do not commit it.
- CORS only allows configured `FRONTEND_ORIGINS` and supports credentials. Browser calls must use `credentials: 'include'`.
- The cookie is HTTP-only. `COOKIE_SAME_SITE=lax` is the default; cross-site hosting requires `COOKIE_SAME_SITE=none` over HTTPS. Browser third-party-cookie restrictions may still apply.
- Unsafe browser requests are checked against the configured Origin/Referer allowlist. The backend does not issue a synchronizer CSRF token.
- Auth routes are rate-limited; request bodies are bounded; validators reject unknown fields; error responses avoid leaking stack/database details.
- Logout increments the user auth version, revoking all previously issued session cookies for that account.

## 9. Test and run workflow

Install and run locally from the backend directory:

```bash
npm ci
cp .env.example .env
# Set MONGODB_URI and a unique random JWT_SECRET in .env
npm run dev
```

`GET http://localhost:5000/healthz` returns service liveness. It does not prove MongoDB-backed user flows work. The test suite includes unit tests and integration tests using an isolated MongoDB database whose name must end in `_test`; tests clear collections between cases. Never point `MONGODB_TEST_URI` at development or production data. Full test setup is in [README.md](./README.md).

Latest verified state: **13 Jest suites, 47 tests passed** using the isolated MongoDB test container.

## 10. Frontend handoff and related documents

- [FRONTEND_GUIDE.md](./FRONTEND_GUIDE.md): browser credentials, shared API client, screen flows, form/empty states, and design decisions to confirm.
- [API.md](./API.md): endpoint-level contract for the frontend client.
- [DATABASE.md](./DATABASE.md): persistence and financial invariants.
- [FileStructure.md](./FileStructure.md): quick repository map.
- [README.md](./README.md): installation, environment, and test commands.

A good frontend starting sequence is: register/login → check `/auth/me` → handle missing profile → save `/profile` → build dashboard → add transactions/budgets → savings → simulations/alerts. Keep forecasts and simulations labeled as estimates, and show missing opening-balance data explicitly.
