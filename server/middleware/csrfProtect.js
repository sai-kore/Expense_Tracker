const { HttpError } = require('../utils/errors');

function createCsrfProtect(allowedOrigins) {
  const allowlist = new Set(allowedOrigins);
  return (req, res, next) => {
    const origin = req.get('origin');
    const referer = req.get('referer');
    let requestOrigin = origin;
    if (!requestOrigin && referer) {
      try { requestOrigin = new URL(referer).origin; }
      catch { return next(new HttpError(403, 'FORBIDDEN', 'Request origin is not allowed')); }
    }
    // Browser requests include Origin or Referer for unsafe methods. Origin-less
    // requests are allowed for non-browser clients; a supplied origin must match.
    if (requestOrigin && !allowlist.has(requestOrigin)) {
      return next(new HttpError(403, 'FORBIDDEN', 'Request origin is not allowed'));
    }
    return next();
  };
}

module.exports = { createCsrfProtect };
