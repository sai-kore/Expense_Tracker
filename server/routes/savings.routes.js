const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/savings.validator');
const controller = require('../controllers/savings.controller');

function createSavingsRoutes({ env }) {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.get('/goals', auth, validate(validators.listGoals), controller.listGoals);
  router.post('/goals', auth, csrf, validate(validators.createGoal), controller.createGoal);
  router.patch('/goals/:id', auth, csrf, validate(validators.updateGoal), controller.updateGoal);
  router.delete('/goals/:id', auth, csrf, validate(validators.removeGoal), controller.removeGoal);
  router.get('/rules', auth, validate(validators.getRules), controller.getRules);
  router.put('/rules', auth, csrf, validate(validators.putRules), controller.putRules);
  router.post('/streak-check', auth, csrf, validate(validators.streakCheck), controller.runDailyLowSpendCheck);
  router.post('/allocations', auth, csrf, validate(validators.createAllocation), controller.createAllocation);
  router.post('/releases', auth, csrf, validate(validators.releaseSavings), controller.releaseSavings);
  router.get('/entries', auth, validate(validators.listEntries), controller.listEntries);
  router.get('/entries/:id', auth, validate(validators.getEntry), controller.getEntry);
  router.get('/automation-safety', auth, validate(validators.automationSafety), controller.automationSafety);
  router.get('/', auth, validate(validators.overview), controller.overview);
  return router;
}

module.exports = createSavingsRoutes;
