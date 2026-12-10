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
| API size | 56 operations, plus `GET /healthz` for service health |
| Frontend | React/Vite app in the project-level `client/` directory |
| ML | Optional loopback FastAPI/scikit-learn service for synthetic-trained anomaly and forecast models, with rules/formula fallback |
| Latest automated verification | 14 Jest suites / 62 tests, 13 Python tests, and the Vite production build passed |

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
| Investment education and holdings | `/investment-options`, `/investment-simulations`, `/investment-holdings` | `investment.service.js`, `investmentHoldings.service.js` | `InvestmentSimulation`, `InvestmentHolding` |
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
- `InvestmentSimulation` stores assumptions/results for educational scenarios. `InvestmentHolding` stores manually entered values for an exposure guide; it is not connected to market pricing or orders.
- `BillOccurrence` tracks each monthly fixed-bill occurrence, its planned/paid status, and an optional linked expense transaction.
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
| CSV import | Bounded upload, preview with merchant-keyword category suggestions, user-reviewed categories, column mapping, row-level outcomes, exact-retry idempotency, identical-looking row preservation |
| Budgets | User/category/month limits with computed actual spend and remaining budget |
| Dashboard analytics | Monthly totals, category breakdown, trends, self-reported planned/impulse summaries, financial health score |
| Cash planning | Daily safe-to-spend, monthly bill status, upcoming essentials, formula forecast and optional current-month Random Forest discretionary-spend forecast with unpaid bills handled separately |
| Anomaly signals | Explainable JavaScript fallback plus optional Isolation Forest signal; synthetic evaluation only, advisory review prompts with per-flag evidence and user feedback |
| Savings | Goals, ledger, bounded release, virtual manual allocations, round-up, weekly contribution and daily low-spend rules, daily limit, scheduled idempotent checks |
| Investment education | Server-defined index-fund/liquid-fund/digital-gold assumptions, contribution simulations, manually entered holdings, and an assessed-profile exposure threshold |
| Risk and health | Student risk-profile assessment, profile-aware liquidity/runway guardrails, and a weighted heuristic financial-health score |
| Alerts | Derived budget, unusual-spend, cash-shortage, upcoming-expense and liquidity alerts |
| What-if | Non-mutating extra-expense, income-reduction, allowance-delay and savings-increase scenarios |

### How the calculated features work

- **Forecast:** an optional current-month Random Forest predicts discretionary daily spend only after its history gate passes. It does not predict account balance; month-end cash is a separately calculated projection. The response identifies the Random Forest or formula method and ML service status. Unpaid planned bill occurrences are included separately.
- **Anomaly signal:** explainable category rules remain the fallback. When enabled and history passes the minimum gate, a loopback Isolation Forest can add an experimental unusual-spend signal. It uses synthetic training data, reports per-flag evidence and model/fallback source, and does not infer impulse intent or fraud. User feedback is stored but is not used for training.
- **Savings rules:** round-ups, weekly contributions and low-spend rewards are virtual ledger entries with transaction/date/week idempotency, cash/goal/daily-limit safeguards. Enabled rules are checked on startup and hourly; weekly contributions are limited to one per user-local Monday–Sunday week and may retry after an affordability skip. No rule transfers money.
- **Risk profile:** five equally weighted factors (income regularity, essential-expense burden, savings runway, investment horizon, and loss comfort) produce a transparent 0–100 score and conservative/balanced/growth-oriented tier. The tier informs educational option fit and one-to-three-month essential liquidity reserves; self-declared loss comfort alone is not used to determine affordability.
- **Investment simulator:** compares monthly contribution scenarios using server-defined return assumptions and contribution timing. Results are projections, not observed or guaranteed returns.
- **Health and alerts:** health is a weighted heuristic across budget adherence, savings consistency, expense stability, emergency liquidity, and investment affordability. Alert listing refreshes derived signals and returns advisory records.

### Partial or not included

- Category suggestions use merchant hints plus a Naive Bayes classifier trained on synthetic examples; users review suggestions, and the classifier has not been validated on real spending data.
- The optional Python/scikit-learn service is experimental and trained on synthetic data. Versioned model artifacts and pinned scikit-learn/joblib dependencies are included in the repository. `/healthz` reports process liveness; `/readyz` reports model readiness and returns `503` unless both artifacts load. Node rules/formulas remain visible as the fallback when the service is unavailable or history is too short.
- Impulse labels are self-reported. Unusual-spend rules/models provide separate review prompts and do not establish intent or fraud.
- Savings automation is an idempotent in-process scheduled evaluation; it creates only virtual entries and does not transfer money.
- CSV import currently expects one amount column and one type/direction column. Separate Debit/Credit columns and additional local date formats require preprocessing.
- Investment options use fixed illustrative assumptions; manual holdings support a threshold warning only. There are no live prices, brokerage orders, or bank connections.
- Emergency mode is a session-local client reminder and non-mutating simulator; it does not persist or block savings calls.
- The frontend is a basic React/Vite app, but a production build was not verified because dependencies are not installed. Deployment/hosting is not configured.

## 7. HTTP API map

All application routes start with `/api/v1`. The contract has 56 operations:

| Group | Count | Main paths |
|---|---:|---|
| Auth | 4 | `/auth/*` |
| Profile | 2 | `/profile` |
| Transactions and CSV | 8 | `/transactions*` including category suggestion and import preview |
| Budgets | 4 | `/budgets` |
| Analytics | 6 | `/analytics/*` including spending intent |
| Upcoming expenses | 2 | `/expenses/upcoming`, `/expenses/occurrences/:id` |
| Savings | 12 | `/savings*` including streak checks and releases |
| Investment | 9 | `/investment-options`, `/investment-simulations*`, `/investment-holdings*` |
| Financial health | 1 | `/financial-health` |
| Liquidity | 1 | `/risk/liquidity` |
| Alerts | 3 | `/alerts*` |
| What-if | 1 | `/what-if` |

`GET /healthz` is a liveness endpoint outside the versioned 56-operation contract. Exact queries, request bodies, response fields, and error codes are in [API.md](./API.md).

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

Verified during this audit: **14 Jest suites / 62 tests passed** on `expensetracker_stage56_test`; **13 Python tests passed**. All 14 client JS/JSX files parse and the production bundle builds successfully.

## 10. Frontend handoff and related documents

- [FRONTEND_GUIDE.md](./FRONTEND_GUIDE.md): browser credentials, shared API client, screen flows, form/empty states, and design decisions to confirm.
- [API.md](./API.md): endpoint-level contract for the frontend client.
- [DATABASE.md](./DATABASE.md): persistence and financial invariants.
- [FileStructure.md](./FileStructure.md): quick repository map.
- [README.md](./README.md): installation, environment, and test commands.

A good frontend starting sequence is: register/login → check `/auth/me` → handle missing profile → save `/profile` → build dashboard → add transactions/budgets → savings → simulations/alerts. Keep forecasts and simulations labeled as estimates, and show missing opening-balance data explicitly.
