const profileService = require('../services/profile.service');
const { sendSuccess } = require('../utils/response');

const get = async (req, res, next) => {
  try { return sendSuccess(res, await profileService.getProfile(req.user.id)); }
  catch (err) { return next(err); }
};

const put = async (req, res, next) => {
  try { return sendSuccess(res, await profileService.putProfile(req.user.id, req.body)); }
  catch (err) { return next(err); }
};

module.exports = { get, put };
