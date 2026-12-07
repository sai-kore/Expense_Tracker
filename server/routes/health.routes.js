const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const validator = require('../validators/health.validator');
const controller = require('../controllers/health.controller');
module.exports = ({ env }) => {
  const router = express.Router();
  router.get('/financial-health', createAuthMiddleware({ env }), validate({ query: validator.query }), controller);
  return router;
};
