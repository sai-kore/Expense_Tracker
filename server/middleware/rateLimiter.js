const { errorBody } = require('../utils/response');

function createRateLimiter({ windowMs, max, keyGenerator = (req) => req.ip || req.socket.remoteAddress || 'unknown' }) {
  const buckets = new Map();
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  }, Math.min(windowMs, 60_000));
  cleanupInterval.unref?.();

  return (req, res, next) => {
    const now = Date.now();
    const key = String(keyGenerator(req));
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json(errorBody('RATE_LIMITED', 'Too many requests; try again later'));
    }
    return next();
  };
}

module.exports = { createRateLimiter };
