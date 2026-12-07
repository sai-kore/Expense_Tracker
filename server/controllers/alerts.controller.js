const service = require('../services/alerts.service');
const { sendSuccess } = require('../utils/response');

module.exports = {
  list: async (req, res, next) => {
    try {
      const result = await service.listAlerts(req.user.id, req.query);
      return res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
    } catch (err) { return next(err); }
  },
  read: async (req, res, next) => {
    try { return sendSuccess(res, await service.markRead(req.user.id, req.params.id)); }
    catch (err) { return next(err); }
  },
  remove: async (req, res, next) => {
    try { return sendSuccess(res, await service.dismissAlert(req.user.id, req.params.id)); }
    catch (err) { return next(err); }
  },
};
