const express = require('express');
const { getEnv } = require('../config/env');
const { rateLimitPresets } = require('../config/rateLimit');
const { createRateLimiter } = require('../middleware/rateLimiter');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/auth.validator');
const { createAuthController } = require('../controllers/auth.controller');

function createAuthRoutes({ env = getEnv() } = {}) {
  const router = express.Router();
  const controller = createAuthController({ env });
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  const authLimiter = env.NODE_ENV === 'test'
    ? (_req, _res, next) => next()
    : createRateLimiter(rateLimitPresets.auth);

  router.post('/register', authLimiter, validate(validators.register), controller.register);
  router.post('/login', authLimiter, validate(validators.login), controller.login);
  router.post('/logout', auth, csrf, validate(validators.empty), controller.logout);
  router.get('/me', auth, validate(validators.empty), controller.me);
  return router;
}

module.exports = createAuthRoutes;
