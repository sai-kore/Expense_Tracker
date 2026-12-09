const service = require('../services/investment.service');
const holdingsService = require('../services/investmentHoldings.service');
const { sendSuccess } = require('../utils/response');

const wrap = (fn, status = 200) => async (req, res, next) => {
  try { return sendSuccess(res, await fn(req), { status }); }
  catch (err) { return next(err); }
};

module.exports = {
  options: wrap(() => service.listOptions()),
  create: wrap((req) => service.createSimulation(req.user.id, req.body), 201),
  compare: wrap((req) => service.compareOptions(req.user.id, req.body)),
  list: async (req, res, next) => {
    try {
      const result = await service.listSimulations(req.user.id, req.query);
      return res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
    } catch (err) { return next(err); }
  },
  get: wrap((req) => service.getSimulation(req.user.id, req.params.id)),
  remove: wrap((req) => service.deleteSimulation(req.user.id, req.params.id)),
  listHoldings: async (req, res, next) => {
    try {
      const result = await holdingsService.listHoldings(req.user.id, req.query);
      return res.status(200).json({ success: true, data: result.items, pagination: result.pagination, meta: { exposure: result.exposure } });
    } catch (err) { return next(err); }
  },
  createHolding: wrap((req) => holdingsService.createHolding(req.user.id, req.body), 201),
  updateHolding: wrap((req) => holdingsService.updateHolding(req.user.id, req.params.id, req.body)),
  removeHolding: wrap((req) => holdingsService.deleteHolding(req.user.id, req.params.id)),
};
