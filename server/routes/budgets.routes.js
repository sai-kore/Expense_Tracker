const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/budget.validator');
const controller = require('../controllers/budgets.controller');

function createBudgetRoutes({ env }) {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.get('/', auth, validate(validators.list), controller.list);
  router.post('/', auth, csrf, validate(validators.create), controller.create);
  router.patch('/:id', auth, csrf, validate(validators.update), controller.update);
  router.delete('/:id', auth, csrf, validate(validators.remove), controller.remove);
  return router;
}

module.exports = createBudgetRoutes;
