const mongoose = require('mongoose');
const Profile = require('../models/Profile');
const Transaction = require('../models/Transaction');
const { DEFAULT_TIMEZONE, monthRangeForTimezone } = require('../utils/date');
const { paiseToRupees } = require('../utils/money');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { monthSerial, monthFromSerial } = require('./forecast.service');
const expensesService = require('./expenses.service');
const mlAnomalyClient = require('./mlAnomalyClient.service');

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
  const mlConfigured = mlAnomalyClient.isConfigured();
  const mlHistoryStart = mlAnomalyClient.historyStart(target.start);
  const [baseline, transactions, modelHistory] = await Promise.all([
    Transaction.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: baselineStart, $lt: target.start } } },
      { $group: { _id: { $toLower: '$category' }, averagePaise: { $avg: '$amountPaise' }, count: { $sum: 1 } } },
    ]),
    Transaction.find({ userId, type: 'expense', date: { $gte: target.start, $lt: target.endExclusive } }).sort({ date: -1, _id: -1 }).lean(),
    mlConfigured
      ? Transaction.find({ userId, type: 'expense', date: { $gte: mlHistoryStart, $lt: target.endExclusive } })
        .sort({ date: 1, createdAt: 1, _id: 1 }).lean()
      : Promise.resolve([]),
  ]);
  const baselineMap = new Map(baseline.filter((item) => item.count >= 3).map((item) => [item._id, item.averagePaise]));
  const sameDayCategoryCounts = new Map();
  const dayCategoryCountByTransaction = new Map();
  const chronological = [...transactions].sort((a, b) => {
    const dayA = expensesService.localDateString(new Date(a.date), timezone);
    const dayB = expensesService.localDateString(new Date(b.date), timezone);
    if (dayA !== dayB) return dayA.localeCompare(dayB);
    const timeA = new Date(a.createdAt || a.date).getTime();
    const timeB = new Date(b.createdAt || b.date).getTime();
    if (timeA !== timeB) return timeA - timeB;
    return String(a._id).localeCompare(String(b._id));
  });
  for (const transaction of chronological) {
    const day = expensesService.localDateString(new Date(transaction.date), timezone);
    const category = String(transaction.category).toLowerCase();
    const key = `${day}|${category}`;
    const countIncludingCandidate = (sameDayCategoryCounts.get(key) || 0) + 1;
    sameDayCategoryCounts.set(key, countIncludingCandidate);
    dayCategoryCountByTransaction.set(String(transaction._id), countIncludingCandidate);
  }
  const candidates = [];
  for (const transaction of transactions) {
    const average = baselineMap.get(String(transaction.category).toLowerCase());
    const score = average > 0 ? scoreAnomaly(transaction.amountPaise, average) : null;
    const day = expensesService.localDateString(new Date(transaction.date), timezone);
    const dayCategoryCount = dayCategoryCountByTransaction.get(String(transaction._id)) || 0;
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
  let modelServiceStatus;
  if (mlConfigured && transactions.length) {
    const mlResult = await mlAnomalyClient.predictAnomalies(modelHistory, transactions, timezone);
    modelServiceStatus = mlResult.status;
    const transactionById = new Map(transactions.map((transaction) => [String(transaction._id), transaction]));
    const candidateById = new Map(candidates.map((candidate) => [candidate.transactionId, candidate]));
    for (const prediction of mlResult.predictions) {
      if (prediction.method !== 'isolation_forest' || prediction.model_eligible !== true || prediction.is_anomaly !== true) continue;
      const transaction = transactionById.get(String(prediction.transaction_id));
      if (!transaction) continue;
      const reason = 'Experimental Isolation Forest signal trained on synthetic data; review this expense.';
      const existing = candidateById.get(String(transaction._id));
      if (existing) {
        existing.signals.push('experimental_isolation_forest');
        existing.reason = `${existing.reason} ${reason}`;
        existing.modelScore = Number(prediction.score);
      } else {
        if (query.severity && query.severity !== 'low') continue;
        const item = {
          transactionId: String(transaction._id),
          amount: paiseToRupees(transaction.amountPaise),
          category: transaction.category,
          date: transaction.date.toISOString(),
          severity: 'low',
          signals: ['experimental_isolation_forest'],
          reason,
          modelScore: Number(prediction.score),
        };
        candidates.push(item);
        candidateById.set(item.transactionId, item);
      }
    }
  }
  const { page, limit, skip } = parsePagination(query);
  const dataQuality = baselineMap.size ? [] : ['insufficient_history'];
  candidates.sort((a, b) => b.date.localeCompare(a.date) || a.transactionId.localeCompare(b.transactionId));
  return {
    items: candidates.slice(skip, skip + limit),
    pagination: paginationMeta(page, limit, candidates.length),
    meta: {
      dataQuality,
      baselineMonths: 3,
      categoriesWithBaseline: baselineMap.size,
      ...(modelServiceStatus ? { mlModelStatus: modelServiceStatus } : {}),
    },
  };
}

module.exports = { findAnomalies, scoreAnomaly };
