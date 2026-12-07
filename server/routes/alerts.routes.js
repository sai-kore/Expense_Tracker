const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/alerts.validator');
const controller = require('../controllers/alerts.controller');
module.exports = ({ env }) => {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.get('/alerts', auth, validate(validators.list), controller.list);
  router.patch('/alerts/:id/read', auth, csrf, validate(validators.read), controller.read);
  router.delete('/alerts/:id', auth, csrf, validate(validators.remove), controller.remove);
  return router;
};
