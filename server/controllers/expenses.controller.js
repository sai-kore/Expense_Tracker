const service = require('../services/expenses.service');

const upcoming = async (req, res, next) => {
  try {
    const result = await service.listUpcoming(req.user.id, req.query);
    return res.status(200).json({ success: true, data: result.items, pagination: result.pagination, meta: { from: result.from, to: result.to } });
  } catch (err) { return next(err); }
};

const updateOccurrence = async (req, res, next) => {
  try {
    const result = await service.updateBillOccurrence(req.user.id, req.params.id, req.body);
    return res.status(200).json({ success: true, data: result });
  } catch (err) { return next(err); }
};

module.exports = { upcoming, updateOccurrence };
