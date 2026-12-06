require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const { getEnv } = require('./config/env');
const { createCorsMiddleware } = require('./config/cors');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');

function createApp({ env = getEnv() } = {}) {
  const app = express();
  if (env.TRUST_PROXY) app.set('trust proxy', 1);

  app.disable('x-powered-by');
  app.use(createCorsMiddleware(env.FRONTEND_ORIGINS));
  app.use(express.json({ limit: '1mb', strict: true }));
  app.use(cookieParser());

  app.get('/healthz', (req, res) => res.status(200).json({ success: true, data: { status: 'ok' } }));

  // Feature routers are mounted here in subsequent implementation stages.
  app.use('/api/v1', (req, res, next) => {
    const error = new Error('API route is not implemented yet');
    error.statusCode = 404;
    error.code = 'NOT_FOUND';
    next(error);
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
