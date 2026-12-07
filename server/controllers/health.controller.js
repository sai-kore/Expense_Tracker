const service = require('../services/health.service');
const { sendSuccess } = require('../utils/response');
module.exports = async (req, res, next) => {
  try { return sendSuccess(res, await service.getFinancialHealth(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};
