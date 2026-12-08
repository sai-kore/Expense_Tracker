const { sendSuccess } = require('../utils/response');
const { suggestCategory } = require('../services/categoryClassifier.service');

module.exports = async (req, res, next) => {
  try {
    return sendSuccess(res, suggestCategory(req.body.description));
  } catch (err) { return next(err); }
};
