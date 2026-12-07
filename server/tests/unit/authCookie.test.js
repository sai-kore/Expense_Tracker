const { cookieOptions } = require('../../controllers/auth.controller');

describe('session cookie deployment settings', () => {
  test('uses SameSite=None and Secure for cross-site cookies', () => {
    expect(cookieOptions({ NODE_ENV: 'production', COOKIE_SAME_SITE: 'none' })).toMatchObject({ sameSite: 'none', secure: true, httpOnly: true });
  });

  test('keeps local same-site cookies usable over HTTP', () => {
    expect(cookieOptions({ NODE_ENV: 'development', COOKIE_SAME_SITE: 'lax' })).toMatchObject({ sameSite: 'lax', secure: false, httpOnly: true });
  });
});
