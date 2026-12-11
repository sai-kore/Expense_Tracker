const { getEnv } = require('../../config/env');

describe('environment configuration', () => {
  const base = { JWT_SECRET: 'a'.repeat(40) };

  test('accepts a sufficiently long non-placeholder secret', () => {
    expect(getEnv(base).JWT_SECRET).toBe(base.JWT_SECRET);
  });

  test('requires an explicit MongoDB URI and frontend origin in production', () => {
    expect(() => getEnv({ ...base, NODE_ENV: 'production' })).toThrow(/MONGODB_URI, FRONTEND_ORIGINS/);
    expect(() => getEnv({ ...base, NODE_ENV: 'production', MONGODB_URI: 'mongodb+srv://db.example/expense' })).toThrow(/FRONTEND_ORIGINS/);
    expect(getEnv({
      ...base,
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://db.example/expense',
      FRONTEND_ORIGINS: 'https://app.example.com',
    }).NODE_ENV).toBe('production');
  });

  test('allows only a local loopback ML service address', () => {
    expect(getEnv({ ...base, ML_SERVICE_URL: 'http://127.0.0.1:8001' }).ML_SERVICE_URL).toBe('http://127.0.0.1:8001');
    expect(() => getEnv({ ...base, ML_SERVICE_URL: 'https://example.com' })).toThrow(/local loopback/);
  });

  test.each([
    'replace-with-a-random-secret-at-least-32-characters',
    'change-me-this-is-a-long-but-still-placeholder-secret',
    'short',
  ])('rejects unsafe or short JWT secret: %s', (secret) => {
    expect(() => getEnv({ ...base, JWT_SECRET: secret })).toThrow(/JWT_SECRET/);
  });
});
