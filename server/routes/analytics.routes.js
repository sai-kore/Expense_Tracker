const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/analytics.validator');
const controller = require('../controllers/analytics.controller');

function createAnalyticsRoutes({ env }) {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.get('/summary', auth, validate(validators.summary), controller.summary);
  router.get('/spending-breakdown', auth, validate(validators.spendingBreakdown), controller.spendingBreakdown);
  router.get('/trends', auth, validate(validators.trends), controller.trends);
  router.get('/forecast', auth, validate(validators.forecast), controller.forecast);
  router.get('/cash-flow-timeline', auth, validate(validators.cashFlowTimeline), controller.cashFlowTimeline);
  router.get('/insights', auth, validate(validators.insights), controller.insights);
  router.get('/anomalies', auth, validate(validators.anomalies), controller.anomalies);
  router.patch('/anomalies/:transactionId/feedback', auth, csrf, validate(validators.anomalyFeedback), controller.anomalyFeedback);
  router.get('/impulse', auth, validate(validators.impulse), controller.impulse);
  router.get('/spending-intent', auth, validate(validators.spendingIntent), controller.spendingIntent);
  return router;
}

module.exports = createAnalyticsRoutes;
