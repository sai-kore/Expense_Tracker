const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/profile.validator');
const controller = require('../controllers/profile.controller');

function createProfileRoutes({ env }) {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.get('/', auth, validate(validators.get), controller.get);
  router.put('/', auth, csrf, validate(validators.put), controller.put);
  return router;
}

module.exports = createProfileRoutes;
