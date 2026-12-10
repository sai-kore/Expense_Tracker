const service = require('../services/health.service');
const { sendSuccess } = require('../utils/response');

const current = async (req, res, next) => {
  try { return sendSuccess(res, await service.getFinancialHealth(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};

const history = async (req, res, next) => {
  try { return sendSuccess(res, await service.getFinancialHealthHistory(req.user.id, req.query.months)); }
  catch (err) { return next(err); }
};

module.exports = { current, history };
