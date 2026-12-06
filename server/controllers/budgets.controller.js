const budgetsService = require('../services/budgets.service');
const { sendSuccess } = require('../utils/response');

const list = async (req, res, next) => {
  try {
    const result = await budgetsService.listBudgets(req.user.id, req.query);
    return res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
  } catch (err) { return next(err); }
};

const create = async (req, res, next) => {
  try { return sendSuccess(res, await budgetsService.createBudget(req.user.id, req.body), { status: 201 }); }
  catch (err) { return next(err); }
};

const update = async (req, res, next) => {
  try { return sendSuccess(res, await budgetsService.updateBudget(req.user.id, req.params.id, req.body)); }
  catch (err) { return next(err); }
};

const remove = async (req, res, next) => {
  try { return sendSuccess(res, await budgetsService.deleteBudget(req.user.id, req.params.id)); }
  catch (err) { return next(err); }
};

module.exports = { list, create, update, remove };
