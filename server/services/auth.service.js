const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Profile = require('../models/Profile');
const { HttpError } = require('../utils/errors');

const publicUser = (user) => ({ id: String(user._id), name: user.name, email: user.email });

function createToken(user, secret) {
  return jwt.sign({ ver: user.authVersion }, secret, {
    subject: String(user._id), issuer: 'ExpenseTracker', audience: 'ExpenseTracker-Web', expiresIn: '7d',
  });
}

async function register({ name, email, password }, secret) {
  const passwordHash = await bcrypt.hash(password, 12);
  let user;
  try {
    user = await User.create({ name, email, passwordHash });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    throw err;
  }
  return { user: publicUser(user), profileComplete: false, token: createToken(user, secret) };
}

async function login({ email, password }, secret) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!passwordMatches) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  user.lastLoginAt = new Date();
  await user.save();
  return {
    user: publicUser(user),
    profileComplete: Boolean(await Profile.exists({ userId: user._id })),
    token: createToken(user, secret),
  };
}

async function currentUser(userId) {
  const user = await User.findById(userId).select('name email').lean();
  if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required');
  return { user: publicUser(user), profileComplete: Boolean(await Profile.exists({ userId: user._id })) };
}

module.exports = { register, login, currentUser };
