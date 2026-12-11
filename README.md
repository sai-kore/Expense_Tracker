# Smart FinTech — Student Expense & Micro-Investment Support

This repository contains a React/Vite client, an Express 5/Mongoose API, and an optional Python FastAPI/scikit-learn service. It implements the six PS 8 objectives with rule-based financial decisions and two experimental ML components: spending anomaly detection and month-end discretionary-spend forecasting.

## What is implemented

1. **Profile and budgets:** student income plan, opening cash, risk tolerance, fixed bills and category budgets.
2. **Transactions:** manual entry, CSV preview/import, scored category suggestions and impulse signals. Category suggestions use merchant phrases plus a Naive Bayes tie-breaker trained on synthetic examples. The categorySource field records whether a user or automation supplied the label.
3. **Cash flow:** actual balance, daily safe-to-spend, unpaid planned bills, runway and an optional Random Forest forecast. Short history or an unavailable Python service falls back to the Node formula.
4. **Micro-savings:** virtual round-ups for recent expense dates, CSV rows and daily low-spend checks. Caps, goal limits, available cash and idempotency are checked; no bank transfer occurs.
5. **Simulator:** nine monthly-contribution projections across three educational options and three assumed return scenarios. It never places an order or predicts returns with ML.
6. **Guardrails:** rule-based liquidity recommendation and manually entered holding exposure. Investment values remain educational assumptions.

## Synthetic data and evaluation

The anomaly and forecast experiments use reproducible synthetic transactions. Their evaluation results are synthetic-only and do not establish real-user accuracy. See the ML evaluation and run instructions in ml/README.md. The category training phrases are also synthetic examples. Real consented transaction data is not required to run the project; collect it only with appropriate consent and privacy controls before making real-world model claims.

## Start Node, Python and MongoDB

Requires Docker Compose. From this repository root:

~~~bash
export JWT_SECRET="$(openssl rand -base64 48)"
docker compose up --build
~~~

The API is at http://localhost:5000/api/v1; FastAPI is at http://localhost:8001. MongoDB data is kept in the expense-mongo volume. The API and ML containers share a network namespace so the API can keep its loopback-only ML-service policy. This Compose setup is for local development only; its ports bind to loopback and it runs with development settings.

In another terminal, optionally seed a local demo account with 90 days of deterministic transactions:

~~~bash
docker compose exec api node ml/data/seed_demo.js
~~~

Credentials: demo.student@smartfintech.dev / student123. This script replaces transactions and monthly bill occurrences only for that demo account. Do not use these credentials in a public deployment.

Run the React client separately:

~~~bash
cd client
npm ci
npm run dev
~~~

It connects to http://localhost:5000/api/v1 by default. The client header labels its separate browser-only sample workspace as **Sample data**; that mode does not connect to the seeded API account. Sign in with the seed credentials to inspect persisted demo data.

## Production deployment

The repository does not include a production hosting configuration. Deploy the API and the static client to your chosen host, and use managed MongoDB (such as Atlas) with a dedicated database user, network access restricted to the API host, and backups enabled. Do not deploy the development Compose file: it uses a local Mongo service and loopback-only published ports.

Set these API environment variables in the hosting provider's secret/configuration panel:

- `NODE_ENV=production`
- `MONGODB_URI` to the production MongoDB connection string (URL-encode special characters in credentials)
- `JWT_SECRET` to a unique random value of at least 32 characters; do not reuse the local secret
- `FRONTEND_ORIGINS` to the exact deployed frontend origin, including `https://`
- `COOKIE_SAME_SITE=lax` when frontend and API are same-site; use `none` only when they are on different sites and both use HTTPS
- `TRUST_PROXY=true` only when the API is behind one trusted reverse proxy; configure the host's edge rate limiting if you run multiple API instances
- `PORT` to the port provided by the host

The Render Blueprint in `render.yaml` deploys the Node API and Python ML service together in one Docker web service. The ML process listens only on loopback and the API waits for both models to load before starting. The Docker Compose setup keeps its existing separate local ML container by setting `START_ML_SERVICE=false` for the API container. The free Render instance has 512 MB RAM, so watch its logs for out-of-memory restarts; its capacity may be too small for both processes under heavier use.

Build the client with `VITE_API_BASE_URL=/api/v1`. Configure a same-origin Vercel rewrite from `/api/v1/:path*` to `https://<your-render-service>.onrender.com/api/v1/:path*`, followed by the SPA fallback rewrite to `/index.html`. This keeps the login cookie on the frontend origin. Set Render `FRONTEND_ORIGINS` to the exact Vercel frontend origin.

Use `/healthz` for process liveness and `/readyz` for readiness; the combined container waits for both ML models before starting the API, and `/readyz` returns HTTP 503 when MongoDB is disconnected. For external monitoring, an UptimeRobot HTTP monitor can check `/readyz` every five minutes. Those requests also keep a Render free web service awake; continuous checks use about 720–744 of the workspace’s 750 monthly free instance hours for that one service, leaving little capacity for other Render free services. Monitoring does not prevent Render restarts or guarantee availability. Never point integration tests or demo seed scripts at production data.

## Local development without Docker

1. Start MongoDB locally.
2. Copy server/.env.example to server/.env, set a random JWT_SECRET of at least 32 characters, and keep ML_SERVICE_URL=http://127.0.0.1:8001.
3. Run cd server, npm ci, then npm run dev.
4. In another terminal, install ml/requirements.txt and run the FastAPI command in ml/README.md.
5. Start the client with cd client, npm ci, then npm run dev.

## Tests

The backend integration suite requires a MongoDB database whose name ends in _test. It deletes test collections. Never point MONGODB_TEST_URI at development or production data.

~~~bash
cd server
MONGODB_TEST_URI=mongodb://127.0.0.1:27017/expensetracker_test npm test
cd ..
python3 -m unittest discover -s ml/tests -v
~~~

Category regression tests include a 40-description set and the Hostel mess fee / Swiggy Instamart groceries cases. The Postman collection is in postman/SmartFin.postman_collection.json.

## API and frontend documentation

- API contract: server/API.md
- Frontend integration guide: server/FRONTEND_GUIDE.md
- Backend architecture and commands: server/README.md
- ML feature, training, evaluation and service details: ml/README.md

All currency inputs and outputs are rupees; MongoDB stores integer paise. Allowance is planned income until an income transaction is recorded. Forecasts and impulse signals are advisory, not guarantees or personal financial advice.
