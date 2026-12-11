// These in-process limits protect a single API instance. When running multiple
// instances, also configure a shared rate limit at the hosting edge or proxy.
const rateLimitPresets = Object.freeze({
  auth: Object.freeze({ windowMs: 15 * 60 * 1000, max: 10 }),
  general: Object.freeze({ windowMs: 60 * 1000, max: 120 }),
});

module.exports = { rateLimitPresets };
