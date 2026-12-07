ExpenseTracker/server/
│
├── app.js                          # Express middleware and route registration
├── index.js                        # Environment, MongoDB connection, server startup
├── .env / .env.example
├── .gitignore
├── package.json
│
├── config/
│   ├── db.js                       # Mongoose connection
│   ├── env.js                      # Validated env vars (PORT, JWT_SECRET, etc.)
│   ├── cors.js                     # CORS origin allowlist + credentials
│   └── rateLimit.js                # Rate limit presets (auth vs general)
│
├── middleware/
│   ├── auth.js                     # JWT cookie verification → req.user
│   ├── validate.js                 # Zod schema runner (params/query/body)
│   ├── errorHandler.js             # Global error → { success:false, error:{...} }
│   ├── csrfProtect.js              # Origin/Referer allowlist check
│   └── rateLimiter.js              # Express-rate-limit instances
│
├── models/                         # 10 Mongoose schemas
│   ├── User.js
│   ├── Profile.js                  # monthlyAllowance, fixedExpenses[], openingBalance
│   ├── Transaction.js              # amount in paise, fingerprint field
│   ├── ImportBatch.js              # CSV import summary and dedup metadata
│   ├── Budget.js
│   ├── SavingsGoal.js
│   ├── SavingsRule.js              # roundUp, lowSpendStreak config
│   ├── SavingsEntry.js             # append-only ledger (allocation | release)
│   ├── InvestmentSimulation.js     # frozen assumptions, educational only
│   └── Alert.js
│
├── validators/                     # Zod schemas per domain
│   ├── common.validator.js         # ObjectId, pagination, YYYY-MM, money
│   ├── auth.validator.js
│   ├── profile.validator.js
│   ├── transaction.validator.js
│   ├── budget.validator.js
│   ├── savings.validator.js
│   ├── investment.validator.js
│   ├── analytics.validator.js
│   ├── whatif.validator.js
│   ├── health.validator.js
│   ├── risk.validator.js
│   └── alerts.validator.js
│
├── routes/                         # 12 route files wired to controllers
│   ├── auth.routes.js              # /auth — 4 endpoints
│   ├── profile.routes.js           # /profile — 2 endpoints
│   ├── transactions.routes.js      # /transactions — 6 endpoints (incl. CSV import)
│   ├── budgets.routes.js           # /budgets — 4 endpoints
│   ├── analytics.routes.js         # /analytics — 5 endpoints
│   ├── expenses.routes.js          # /expenses/upcoming — 1 endpoint
│   ├── savings.routes.js           # /savings — 11 endpoints
│   ├── investment.routes.js        # /investment-* — 5 endpoints
│   ├── health.routes.js            # /financial-health — 1 endpoint
│   ├── risk.routes.js              # /risk/liquidity — 1 endpoint
│   ├── alerts.routes.js            # /alerts — 3 endpoints
│   └── whatif.routes.js            # /what-if — 1 endpoint
│
├── controllers/                    # 12 controllers — HTTP in/out only
│
├── services/                       # 15 service files — all business logic
│   ├── csv.service.js              # CSV parse, validate, fingerprint, import
│   ├── forecast.service.js         # Cash runway & month-end projection
│   ├── anomaly.service.js          # Rule-based unusual spend detection
│   └── ...one per domain
│
├── utils/
│   ├── money.js                    # Rupee↔paise safe conversion, formatting
│   ├── date.js                     # Timezone-aware month/date boundaries
│   ├── response.js                 # success() / error() envelope helpers
│   ├── pagination.js               # Page/limit parser + metadata builder
│   ├── fingerprint.js              # CSV import/source-row fingerprint generator
│   └── investmentFormula.js        # Annuity FV (beginning/end timing)
│
├── constants/
│   └── investmentOptions.js        # Catalog: index_fund, liquid_fund, digital_gold
│
└── tests/
    ├── unit/
    │   ├── authCookie.test.js
    │   ├── csv.test.js
    │   ├── env.test.js
    │   ├── expenses.test.js
    │   ├── investmentFormula.test.js
    │   ├── anomaly.test.js
    │   └── money.test.js
    └── integration/
        ├── helpers.js
        ├── auth.test.js
        ├── transactions.test.js
        ├── savings.test.js
        ├── analytics.test.js
        ├── investment.test.js
        └── stage9.test.js