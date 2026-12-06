const cors = require('cors');

function createCorsOptions(origins) {
  const allowedOrigins = new Set(origins);
  return {
    credentials: true,
    origin(origin, callback) {
      // Non-browser clients do not send Origin. Browser origins must be explicitly allowed.
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      const error = new Error('Origin is not allowed by CORS');
      error.statusCode = 403;
      error.code = 'FORBIDDEN';
      return callback(error);
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key'],
    maxAge: 600,
  };
}

function createCorsMiddleware(origins) {
  return cors(createCorsOptions(origins));
}

module.exports = { createCorsOptions, createCorsMiddleware };
