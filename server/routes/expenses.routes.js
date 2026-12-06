const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const validators = require('../validators/analytics.validator');
const controller = require('../controllers/expenses.controller');

function createExpensesRoutes({ env }) {
  const router = express.Router();
  router.get('/upcoming', createAuthMiddleware({ env }), validate(validators.upcoming), controller.upcoming);
  return router;
}

module.exports = createExpensesRoutes;
