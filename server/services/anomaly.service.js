const mongoose = require('mongoose');
const Profile = require('../models/Profile');
const Transaction = require('../models/Transaction');
const { DEFAULT_TIMEZONE, monthRangeForTimezone } = require('../utils/date');
const { paiseToRupees } = require('../utils/money');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { monthSerial, monthFromSerial } = require('./forecast.service');
const expensesService = require('./expenses.service');

function scoreAnomaly(amountPaise, averagePaise) {
  if (!Number.isFinite(amountPaise) || !Number.isFinite(averagePaise) || averagePaise <= 0) return null;
  const ratio = amountPaise / averagePaise;
  if (ratio < 2.5) return null;
  return { ratio, severity: ratio >= 4 ? 'high' : ratio >= 3 ? 'moderate' : 'low' };
}

async function findAnomalies(userId, query) {
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const month = query.month || expensesService.localDateString(new Date(), timezone).slice(0, 7);
  const target = monthRangeForTimezone(month, timezone);
  const baselineMonth = monthFromSerial(monthSerial(month) - 3);
  const baselineStart = monthRangeForTimezone(baselineMonth, timezone).start;
  const [baseline, transactions] = await Promise.all([
    Transaction.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: baselineStart, $lt: target.start } } },
      { $group: { _id: { $toLower: '$category' }, averagePaise: { $avg: '$amountPaise' }, count: { $sum: 1 } } },
    ]),
    Transaction.find({ userId, type: 'expense', date: { $gte: target.start, $lt: target.endExclusive } }).sort({ date: -1, _id: -1 }).lean(),
  ]);
  const baselineMap = new Map(baseline.filter((item) => item.count >= 3).map((item) => [item._id, item.averagePaise]));
  const candidates = [];
  for (const transaction of transactions) {
    const average = baselineMap.get(String(transaction.category).toLowerCase());
    if (!average || average <= 0) continue;
    const score = scoreAnomaly(transaction.amountPaise, average);
    if (!score) continue;
    const { ratio, severity } = score;
    if (query.severity && severity !== query.severity) continue;
    candidates.push({
      transactionId: String(transaction._id),
      amount: paiseToRupees(transaction.amountPaise),
      category: transaction.category,
      date: transaction.date.toISOString(),
      severity,
      reason: `Amount is ${ratio.toFixed(1)}× the recent 3-month average for ${transaction.category}.`,
      baselineAmount: paiseToRupees(Math.round(average)),
    });
  }
  const { page, limit, skip } = parsePagination(query);
  const dataQuality = baselineMap.size ? [] : ['insufficient_history'];
  return {
    items: candidates.slice(skip, skip + limit),
    pagination: paginationMeta(page, limit, candidates.length),
    meta: { dataQuality, baselineMonths: 3, categoriesWithBaseline: baselineMap.size },
  };
}

module.exports = { findAnomalies, scoreAnomaly };
