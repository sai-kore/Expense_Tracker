const service = require('../services/whatif.service');
const { sendSuccess } = require('../utils/response');
module.exports = async (req, res, next) => {
  try { return sendSuccess(res, await service.runWhatIf(req.user.id, req.body)); }
  catch (err) { return next(err); }
};
