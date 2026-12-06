const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const { getEnv } = require('../config/env');
const { HttpError } = require('../utils/errors');

function createAuthMiddleware({ env = getEnv() } = {}) {
  return async function authenticate(req, res, next) {
    const token = req.cookies?.[env.COOKIE_NAME];
    if (!token) return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required'));
    let payload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET, { issuer: 'ExpenseTracker', audience: 'ExpenseTracker-Web' });
    } catch {
      return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required'));
    }
    if (typeof payload.sub !== 'string' || !mongoose.isValidObjectId(payload.sub) || !Number.isSafeInteger(payload.ver)) {
      return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required'));
    }
    try {
      const user = await User.findById(payload.sub).select('name email authVersion').lean();
      if (!user || user.authVersion !== payload.ver) return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required'));
      req.user = { id: String(user._id), name: user.name, email: user.email };
      return next();
    } catch (err) { return next(err); }
  };
}

module.exports = { createAuthMiddleware };
