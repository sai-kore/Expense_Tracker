const service = require('../services/savings.service');
const { sendSuccess } = require('../utils/response');

const wrap = (fn, status = 200) => async (req, res, next) => {
  try { return sendSuccess(res, await fn(req), { status }); }
  catch (err) { return next(err); }
};

module.exports = {
  overview: wrap((req) => service.getOverview(req.user.id, req.query.month)),
  listGoals: async (req, res, next) => {
    try {
      const result = await service.listGoals(req.user.id, req.query);
      return res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
    } catch (err) { return next(err); }
  },
  createGoal: wrap((req) => service.createGoal(req.user.id, req.body), 201),
  updateGoal: wrap((req) => service.updateGoal(req.user.id, req.params.id, req.body)),
  removeGoal: wrap((req) => service.deleteGoal(req.user.id, req.params.id)),
  getRules: wrap((req) => service.getRules(req.user.id)),
  putRules: wrap((req) => service.putRules(req.user.id, req.body)),
  createAllocation: wrap((req) => service.createAllocation(req.user.id, req.body), 201),
  releaseSavings: wrap((req) => service.releaseSavings(req.user.id, req.body), 201),
  listEntries: async (req, res, next) => {
    try {
      const result = await service.listEntries(req.user.id, req.query);
      return res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
    } catch (err) { return next(err); }
  },
  getEntry: wrap((req) => service.getEntry(req.user.id, req.params.id)),
  runDailyLowSpendCheck: wrap((req) => service.runDailyLowSpendCheck(req.user.id)),
  automationSafety: wrap((req) => service.getAutomationSafetyDashboard(req.user.id, req.query)),
};
