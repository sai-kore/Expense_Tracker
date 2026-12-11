const { z } = require('zod');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/expensetracker'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must contain at least 32 characters').refine((value) => !/(replace[-_ ]with|change[-_ ]me|your[-_ ]|placeholder|example[-_ ]secret)/i.test(value), 'JWT_SECRET must not be a placeholder value'),
  FRONTEND_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174'),
  COOKIE_NAME: z.string().min(1).default('smartfin_token'),
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SAME_SITE: z.enum(['lax', 'none']).default('lax'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  ML_SERVICE_URL: z.string().url().optional().refine((value) => {
    if (!value) return true;
    try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname.toLowerCase()); }
    catch (_error) { return false; }
  }, 'ML_SERVICE_URL must point to a local loopback service'),
  ML_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(50).max(3000).default(500),
});

function getEnv(source = process.env) {
  if (source.NODE_ENV === 'production') {
    const missing = ['MONGODB_URI', 'FRONTEND_ORIGINS'].filter((key) => !String(source[key] || '').trim());
    if (missing.length) {
      const error = new Error(`Invalid environment configuration: ${missing.join(', ')} must be set in production`);
      error.code = 'INVALID_ENV';
      error.statusCode = 500;
      throw error;
    }
  }

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`);
    const error = new Error(`Invalid environment configuration: ${details.join('; ')}`);
    error.code = 'INVALID_ENV';
    error.statusCode = 500;
    throw error;
  }

  return {
    ...parsed.data,
    FRONTEND_ORIGINS: parsed.data.FRONTEND_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
    TRUST_PROXY: parsed.data.TRUST_PROXY === 'true',
  };
}

module.exports = { envSchema, getEnv };
