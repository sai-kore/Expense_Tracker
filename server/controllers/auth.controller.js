const authService = require('../services/auth.service');
const { sendSuccess } = require('../utils/response');

function cookieOptions(env) {
  const sameSite = env.COOKIE_SAME_SITE || 'lax';
  const options = { httpOnly: true, secure: env.NODE_ENV === 'production' || sameSite === 'none', sameSite, path: '/', maxAge: 7 * 24 * 60 * 60 * 1000 };
  if (env.COOKIE_DOMAIN) options.domain = env.COOKIE_DOMAIN;
  return options;
}

function createAuthController({ env }) {
  return {
    register: async (req, res, next) => {
      try {
        const result = await authService.register(req.body, env.JWT_SECRET);
        res.cookie(env.COOKIE_NAME, result.token, cookieOptions(env));
        delete result.token;
        return sendSuccess(res, result, { status: 201 });
      } catch (err) { return next(err); }
    },
    login: async (req, res, next) => {
      try {
        const result = await authService.login(req.body, env.JWT_SECRET);
        try { await require('../services/savings.service').runDailyLowSpendCheck(result.user.id); } catch (_error) { /* Login should remain available if savings automation is unavailable. */ }
        res.cookie(env.COOKIE_NAME, result.token, cookieOptions(env));
        delete result.token;
        return sendSuccess(res, result);
      } catch (err) { return next(err); }
    },
    logout: async (req, res, next) => {
      try {
        await authService.logout(req.user.id);
        const options = cookieOptions(env);
        delete options.maxAge;
        res.clearCookie(env.COOKIE_NAME, options);
        return sendSuccess(res, { loggedOut: true });
      } catch (err) { return next(err); }
    },
    me: async (req, res, next) => {
      try { return sendSuccess(res, await authService.currentUser(req.user.id)); }
      catch (err) { return next(err); }
    },
  };
}

module.exports = { createAuthController, cookieOptions };
