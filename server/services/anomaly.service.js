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
  const sameDayCategoryCounts = new Map();
  for (const transaction of transactions) {
    const day = expensesService.localDateString(new Date(transaction.date), timezone);
    const category = String(transaction.category).toLowerCase();
    const key = `${day}|${category}`;
    sameDayCategoryCounts.set(key, (sameDayCategoryCounts.get(key) || 0) + 1);
  }
  const candidates = [];
  for (const transaction of transactions) {
    const average = baselineMap.get(String(transaction.category).toLowerCase());
    const score = average > 0 ? scoreAnomaly(transaction.amountPaise, average) : null;
    const day = expensesService.localDateString(new Date(transaction.date), timezone);
    const dayCategoryCount = sameDayCategoryCounts.get(`${day}|${String(transaction.category).toLowerCase()}`) || 0;
    const signals = [];
    const reasons = [];
    let severity = 'low';
    if (score) {
      signals.push('large_amount_vs_category_history');
      reasons.push(`Amount is ${score.ratio.toFixed(1)}× the recent 3-month average for ${transaction.category}.`);
      severity = score.severity;
    }
    if (dayCategoryCount >= 3) {
      signals.push('same_day_category_burst');
      reasons.push(`${dayCategoryCount} ${transaction.category} expenses were logged on ${day}; repeated same-day spending may be worth reviewing.`);
      if (dayCategoryCount >= 5 || severity === 'high') severity = 'high';
      else if (severity === 'low') severity = 'moderate';
    }
    if (!signals.length) continue;
    if (query.severity && severity !== query.severity) continue;
    candidates.push({
      transactionId: String(transaction._id),
      amount: paiseToRupees(transaction.amountPaise),
      category: transaction.category,
      date: transaction.date.toISOString(),
      severity,
      signals,
      reason: reasons.join(' '),
      ...(average > 0 ? { baselineAmount: paiseToRupees(Math.round(average)) } : {}),
      ...(dayCategoryCount >= 3 ? { sameDayCategoryCount: dayCategoryCount } : {}),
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
