require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const { rateLimitPresets } = require('./config/rateLimit');
const { createRateLimiter } = require('./middleware/rateLimiter');
const { getEnv } = require('./config/env');
const { createCorsMiddleware } = require('./config/cors');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const createAuthRoutes = require('./routes/auth.routes');
const createProfileRoutes = require('./routes/profile.routes');
const createBudgetRoutes = require('./routes/budgets.routes');
const createTransactionRoutes = require('./routes/transactions.routes');
const createAnalyticsRoutes = require('./routes/analytics.routes');
const createExpensesRoutes = require('./routes/expenses.routes');
const createSavingsRoutes = require('./routes/savings.routes');
const createInvestmentRoutes = require('./routes/investment.routes');
const createHealthRoutes = require('./routes/health.routes');
const createRiskRoutes = require('./routes/risk.routes');
const createAlertsRoutes = require('./routes/alerts.routes');
const createWhatIfRoutes = require('./routes/whatif.routes');

function getReadiness(isDatabaseReady) {
  const databaseReady = Boolean(isDatabaseReady());
  return {
    statusCode: databaseReady ? 200 : 503,
    body: {
      success: databaseReady,
      data: {
        status: databaseReady ? 'ready' : 'not_ready',
        dependencies: { database: databaseReady ? 'ready' : 'unavailable' },
      },
    },
  };
}

function createApp({ env = getEnv(), isDatabaseReady = () => mongoose.connection.readyState === 1 } = {}) {
  const app = express();
  if (env.TRUST_PROXY) app.set('trust proxy', 1);

  app.disable('x-powered-by');
  app.use(createCorsMiddleware(env.FRONTEND_ORIGINS));
  app.use(express.json({ limit: '5mb', strict: true }));
  app.use(cookieParser());
  const generalLimiter = env.NODE_ENV === 'test'
    ? (_req, _res, next) => next()
    : createRateLimiter(rateLimitPresets.general);
  app.use('/api/v1', generalLimiter);

  app.get('/healthz', (req, res) => res.status(200).json({ success: true, data: { status: 'ok' } }));
  app.get('/readyz', (req, res) => {
    const readiness = getReadiness(isDatabaseReady);
    return res.status(readiness.statusCode).json(readiness.body);
  });

  app.use('/api/v1/auth', createAuthRoutes({ env }));
  app.use('/api/v1/profile', createProfileRoutes({ env }));
  app.use('/api/v1/budgets', createBudgetRoutes({ env }));
  app.use('/api/v1/transactions', createTransactionRoutes({ env }));
  app.use('/api/v1/analytics', createAnalyticsRoutes({ env }));
  app.use('/api/v1/expenses', createExpensesRoutes({ env }));
  app.use('/api/v1/savings', createSavingsRoutes({ env }));
  app.use('/api/v1', createInvestmentRoutes({ env }));
  app.use('/api/v1', createHealthRoutes({ env }));
  app.use('/api/v1', createRiskRoutes({ env }));
  app.use('/api/v1', createAlertsRoutes({ env }));
  app.use('/api/v1', createWhatIfRoutes({ env }));
  app.use('/api/v1', notFoundHandler);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp, getReadiness };
