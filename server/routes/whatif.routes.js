const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/whatif.validator');
const controller = require('../controllers/whatif.controller');
module.exports = ({ env }) => {
  const router = express.Router();
  router.post('/what-if', createAuthMiddleware({ env }), createCsrfProtect(env.FRONTEND_ORIGINS), validate(validators.create), controller);
  return router;
};
