const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/investment.validator');
const controller = require('../controllers/investment.controller');

function createInvestmentRoutes({ env }) {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.get('/investment-options', auth, validate(validators.options), controller.options);
  router.get('/investment-holdings', auth, validate(validators.holdingsList), controller.listHoldings);
  router.post('/investment-holdings', auth, csrf, validate(validators.holdingCreate), controller.createHolding);
  router.patch('/investment-holdings/:id', auth, csrf, validate(validators.holdingUpdate), controller.updateHolding);
  router.delete('/investment-holdings/:id', auth, csrf, validate(validators.holdingRemove), controller.removeHolding);
  router.post('/investment-simulations', auth, csrf, validate(validators.create), controller.create);
  router.post('/investment-simulations/compare', auth, csrf, validate(validators.compare), controller.compare);
  router.get('/investment-simulations', auth, validate(validators.list), controller.list);
  router.get('/investment-simulations/:id', auth, validate(validators.get), controller.get);
  router.delete('/investment-simulations/:id', auth, csrf, validate(validators.remove), controller.remove);
  return router;
}

module.exports = createInvestmentRoutes;
