const service = require('../services/expenses.service');

const upcoming = async (req, res, next) => {
  try {
    const result = await service.listUpcoming(req.user.id, req.query);
    return res.status(200).json({ success: true, data: result.items, pagination: result.pagination, meta: { from: result.from, to: result.to } });
  } catch (err) { return next(err); }
};

module.exports = { upcoming };
