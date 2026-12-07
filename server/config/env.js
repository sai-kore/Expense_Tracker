const { z } = require('zod');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/expensetracker'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must contain at least 32 characters').refine((value) => !/(replace[-_ ]with|change[-_ ]me|your[-_ ]|placeholder|example[-_ ]secret)/i.test(value), 'JWT_SECRET must not be a placeholder value'),
  FRONTEND_ORIGINS: z.string().default('http://localhost:5173'),
  COOKIE_NAME: z.string().min(1).default('smartfin_token'),
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SAME_SITE: z.enum(['lax', 'none']).default('lax'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
});

function getEnv(source = process.env) {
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
