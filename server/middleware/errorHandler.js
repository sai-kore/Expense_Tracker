const { errorBody } = require('../utils/response');

function notFoundHandler(req, res) {
  return res.status(404).json(errorBody('NOT_FOUND', `Route ${req.method} ${req.path} was not found`));
}

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (res.headersSent) return next(err);

  const status = Number.isInteger(err.statusCode) ? err.statusCode : Number.isInteger(err.status) ? err.status : 500;
  const safeStatus = status >= 400 && status <= 599 ? status : 500;
  const knownCodes = new Set(['BAD_REQUEST', 'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'FILE_TOO_LARGE', 'VALIDATION_ERROR', 'RATE_LIMITED', 'BUDGET_EXISTS', 'SAVINGS_DEPENDENCY', 'GOAL_TARGET_BELOW_SAVED', 'GOAL_NOT_FUNDED', 'GOAL_HAS_BALANCE', 'GOAL_NOT_ACTIVE', 'GOAL_TARGET_EXCEEDED', 'ROUND_UP_DISABLED', 'LOW_SPEND_STREAK_DISABLED', 'LOW_SPEND_HISTORY_INSUFFICIENT', 'LOW_SPEND_STREAK_NOT_MET', 'DAILY_SAVINGS_LIMIT', 'MONTHLY_SAVINGS_LIMIT', 'INSUFFICIENT_AVAILABLE_CASH', 'DUPLICATE_ALLOCATION', 'INSUFFICIENT_SAVINGS_BALANCE', 'DUPLICATE_SAVINGS_ENTRY', 'EMAIL_EXISTS', 'INVALID_CREDENTIALS', 'PROFILE_NOT_FOUND', 'OPENING_BALANCE_LOCKED']);
  const code = safeStatus === 500 ? 'INTERNAL_ERROR' : (knownCodes.has(err.code) ? err.code : statusCodeToCode(safeStatus));
  const message = safeStatus === 500 && process.env.NODE_ENV === 'production'
    ? 'An unexpected error occurred'
    : (safeStatus === 500 ? 'An unexpected error occurred' : err.message || 'Request failed');
  const details = safeStatus === 422 ? err.details : undefined;

  if (safeStatus === 500 && process.env.NODE_ENV !== 'test') {
    // Do not log request bodies, cookies, or environment values.
    console.error('Unhandled request error:', err.message);
  }
  return res.status(safeStatus).json(errorBody(code, message, details));
}

function statusCodeToCode(status) {
  return ({ 400: 'BAD_REQUEST', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'FILE_TOO_LARGE', 422: 'VALIDATION_ERROR', 429: 'RATE_LIMITED' })[status] || 'INTERNAL_ERROR';
}

module.exports = { errorHandler, notFoundHandler, statusCodeToCode };
