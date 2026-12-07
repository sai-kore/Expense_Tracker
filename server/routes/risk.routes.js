const express = require('express');
const { createAuthMiddleware } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const validator = require('../validators/risk.validator');
const controller = require('../controllers/risk.controller');
module.exports = ({ env }) => {
  const router = express.Router();
  router.get('/risk/liquidity', createAuthMiddleware({ env }), validate({ query: validator.query }), controller);
  return router;
};
