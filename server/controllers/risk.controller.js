const service = require('../services/risk.service');
const { sendSuccess } = require('../utils/response');
module.exports = async (req, res, next) => {
  try { return sendSuccess(res, await service.getLiquidity(req.user.id, req.query)); }
  catch (err) { return next(err); }
};
