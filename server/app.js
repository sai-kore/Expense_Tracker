require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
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

function createApp({ env = getEnv() } = {}) {
  const app = express();
  if (env.TRUST_PROXY) app.set('trust proxy', 1);

  app.disable('x-powered-by');
  app.use(createCorsMiddleware(env.FRONTEND_ORIGINS));
  app.use(express.json({ limit: '1mb', strict: true }));
  app.use(cookieParser());

  app.get('/healthz', (req, res) => res.status(200).json({ success: true, data: { status: 'ok' } }));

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

module.exports = { createApp };
