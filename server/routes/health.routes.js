const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const validator = require('../validators/health.validator');
const controller = require('../controllers/health.controller');
module.exports = ({ env }) => {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  router.get('/financial-health', auth, validate({ query: validator.query }), controller.current);
  router.get('/financial-health/history', auth, validate({ query: validator.historyQuery }), controller.history);
  return router;
};
