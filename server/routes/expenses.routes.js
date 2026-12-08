const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/analytics.validator');
const billValidator = require('../validators/billOccurrence.validator');
const controller = require('../controllers/expenses.controller');

function createExpensesRoutes({ env }) {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.get('/upcoming', auth, validate(validators.upcoming), controller.upcoming);
  router.patch('/occurrences/:id', auth, csrf, validate(billValidator.update), controller.updateOccurrence);
  return router;
}

module.exports = createExpensesRoutes;
