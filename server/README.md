# Smart FinTech API

Node.js and Express 5 API for the Smart FinTech student budgeting project. The full repository also includes a React/Vite client and a Python FastAPI service; see the repository README for the project overview and one-command Docker startup.

## API capabilities

- Cookie-based authentication, student profile onboarding, monthly budgets and transaction management.
- CSV preview and import with duplicate-row protection, category scoring, auto-category source tracking and optional automatic savings round-ups.
- Monthly cash-flow forecasts, unpaid planned-bill accounting, safe-to-spend and liquidity guardrails.
- Explainable impulse triggers compared with user-planned/impulse labels.
- Virtual savings goals, round-up automation and daily low-spend streak checks. No bank transfers occur.
- Educational monthly investment projections, three-option comparison, manually entered holdings and volatile exposure checks. No investment orders occur.
- Optional local FastAPI/scikit-learn anomaly and forecast service. When disabled or cold-started, the API uses Node rules/formulas.

## Local API startup

Prerequisites: Node.js 22+, npm, MongoDB.

~~~bash
npm ci
cp .env.example .env
npm run dev
~~~

Set MONGODB_URI, a random JWT_SECRET of at least 32 characters, and FRONTEND_ORIGINS in .env. The default API port is 5000. For the Python service, set ML_SERVICE_URL=http://127.0.0.1:8001. Only loopback ML URLs are accepted.

For integration tests, MONGODB_TEST_URI must use a database name ending in _test. Tests clear its collections.

~~~bash
MONGODB_TEST_URI=mongodb://127.0.0.1:27017/expensetracker_test npm test
~~~

Seed a local, synthetic, 90-day demo dataset when MongoDB is running:

~~~bash
npm run seed:demo
~~~

Default demo credentials are demo.student@smartfintech.dev / student123. Do not use them outside local development. The seed script refuses NODE_ENV=production.

## Main files

- app.js and routes/: route registration and middleware
- controllers/: HTTP response handling
- services/: business rules and calculations
- models/: strict Mongoose schemas and indexes
- validators/: Zod request contracts
- tests/: Jest unit and Mongo-backed integration tests
- ../ml/: synthetic feature generation, training scripts and FastAPI service

See API.md for endpoints and response shapes, FRONTEND_GUIDE.md for the connected client, and DATABASE.md for persistence notes.

## Data and limitations

Category training examples and ML model training/evaluation are synthetic. The measured ML metrics are not real-user accuracy. Anomaly and impulse signals are review prompts. The cash-flow and investment outputs are estimates; they are not financial advice. Investments are never executed, and savings are virtual ledger entries only.
