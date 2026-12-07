const { getEnv } = require('../../config/env');

describe('environment configuration', () => {
  const base = { JWT_SECRET: 'a'.repeat(40) };

  test('accepts a sufficiently long non-placeholder secret', () => {
    expect(getEnv(base).JWT_SECRET).toBe(base.JWT_SECRET);
  });

  test.each([
    'replace-with-a-random-secret-at-least-32-characters',
    'change-me-this-is-a-long-but-still-placeholder-secret',
    'short',
  ])('rejects unsafe or short JWT secret: %s', (secret) => {
    expect(() => getEnv({ ...base, JWT_SECRET: secret })).toThrow(/JWT_SECRET/);
  });
});
