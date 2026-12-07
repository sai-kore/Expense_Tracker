const service = require('../services/investment.service');
const { sendSuccess } = require('../utils/response');

const wrap = (fn, status = 200) => async (req, res, next) => {
  try { return sendSuccess(res, await fn(req), { status }); }
  catch (err) { return next(err); }
};

module.exports = {
  options: wrap(() => service.listOptions()),
  create: wrap((req) => service.createSimulation(req.user.id, req.body), 201),
  list: async (req, res, next) => {
    try {
      const result = await service.listSimulations(req.user.id, req.query);
      return res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
    } catch (err) { return next(err); }
  },
  get: wrap((req) => service.getSimulation(req.user.id, req.params.id)),
  remove: wrap((req) => service.deleteSimulation(req.user.id, req.params.id)),
};
