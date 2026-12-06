// Rate-limit presets are exported here for the auth stage. The installed scaffold
// does not include express-rate-limit, so no middleware is created in Stage 1.
const rateLimitPresets = Object.freeze({
  auth: Object.freeze({ windowMs: 15 * 60 * 1000, max: 10 }),
  general: Object.freeze({ windowMs: 60 * 1000, max: 120 }),
});

module.exports = { rateLimitPresets };
