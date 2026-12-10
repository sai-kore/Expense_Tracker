const mongoose = require('mongoose');
const Profile = require('../models/Profile');
const Transaction = require('../models/Transaction');
const SavingsEntry = require('../models/SavingsEntry');
const { paiseToRupees } = require('../utils/money');
const { DEFAULT_TIMEZONE, monthRangeForTimezone, dateRangeForLocalDay } = require('../utils/date');
const { HttpError } = require('../utils/errors');
const expensesService = require('./expenses.service');
const mlClient = require('./mlAnomalyClient.service');

const DAY_MS = 24 * 60 * 60 * 1000;

function monthSerial(month) {
  const [year, number] = month.split('-').map(Number);
  return year * 12 + number - 1;
}

function monthFromSerial(serial) {
  const year = Math.floor(serial / 12);
  return `${year}-${String(serial % 12 + 1).padStart(2, '0')}`;
}

function monthDayCount(fromMonth, toMonth) {
  const [year, month] = fromMonth.split('-').map(Number);
  const [endYear, endMonth] = toMonth.split('-').map(Number);
  const first = Date.UTC(year, month - 1, 1);
  const afterLast = Date.UTC(endYear, endMonth, 1);
  return Math.round((afterLast - first) / DAY_MS);
}

async function transactionSums(userId, start, endExclusive, type, asOf = new Date()) {
  const match = { userId: new mongoose.Types.ObjectId(userId), date: { $gte: start, ...(endExclusive ? { $lt: endExclusive } : { $lte: asOf }) } };
  if (type) match.type = type;
  const rows = await Transaction.aggregate([
    { $match: match },
    { $group: { _id: '$type', totalPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((row) => [row._id, { totalPaise: row.totalPaise, count: row.count }]));
}

async function getActualCash(userId, profile, timezone, asOf = new Date()) {
  if (!profile || profile.openingBalancePaise === undefined) return null;
  const openingDate = profile.openingBalanceAsOf.toISOString().slice(0, 10);
  const start = dateRangeForLocalDay(openingDate, timezone).start;
  const sums = await transactionSums(userId, start, null, undefined, asOf);
  return profile.openingBalancePaise + (sums.income?.totalPaise || 0) - (sums.expense?.totalPaise || 0);
}

async function getReservedSavings(userId) {
  const rows = await SavingsEntry.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $group: { _id: null, balancePaise: { $sum: { $cond: [{ $eq: ['$kind', 'allocation'] }, '$amountPaise', { $multiply: ['$amountPaise', -1] }] } } } },
  ]);
  return Math.max(0, rows[0]?.balancePaise || 0);
}

async function estimateDailySpend(userId, timezone, currentMonth, currentMonthStart) {
  const historyFrom = monthFromSerial(monthSerial(currentMonth) - 3);
  const historyStart = monthRangeForTimezone(historyFrom, timezone).start;
  const history = await transactionSums(userId, historyStart, currentMonthStart, 'expense');
  const historyTotals = history.expense;
  const historyDays = monthDayCount(historyFrom, monthFromSerial(monthSerial(currentMonth) - 1));
  if (historyTotals && historyTotals.count >= 3 && historyDays > 0) {
    return { dailyPaise: historyTotals.totalPaise / historyDays, sufficient: true, method: 'three_month_average_daily_spend', historyWindow: `${historyFrom} through ${monthFromSerial(monthSerial(currentMonth) - 1)}` };
  }

  const now = new Date();
  const today = expensesService.localDateString(now, timezone);
  const elapsedDays = Number(today.slice(-2));
  const current = await transactionSums(userId, currentMonthStart, null, 'expense');
  if (current.expense && current.expense.count >= 3 && elapsedDays > 1) {
    return { dailyPaise: current.expense.totalPaise / elapsedDays, sufficient: true, method: 'current_month_to_date_average', historyWindow: `${currentMonth}-01 through ${today}` };
  }
  return { dailyPaise: 0, sufficient: false, method: 'insufficient_history', historyWindow: `${historyFrom} through ${today}` };
}

async function buildForecast(userId, month) {
  const profile = await Profile.findOne({ userId });
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const now = new Date();
  const today = expensesService.localDateString(now, timezone);
  const currentMonth = today.slice(0, 7);
  if (month < currentMonth) throw new HttpError(422, 'VALIDATION_ERROR', 'Forecast month must be the current or a future month');

  const actualCashPaise = await getActualCash(userId, profile, timezone, now);
  const plannedMonthlyIncome = profile
    ? profile.monthlyAllowancePaise + profile.monthlyStipendPaise + profile.monthlyOtherIncomePaise
    : 0;
  const monthsInHorizon = monthSerial(month) - monthSerial(currentMonth) + 1;
  const currentRange = monthRangeForTimezone(currentMonth, timezone);
  const currentTotals = await transactionSums(userId, currentRange.start, currentRange.endExclusive);
  const actualIncomeThisMonth = currentTotals.income?.totalPaise || 0;
  const expectedRemainingIncomePaise = Math.max(0, plannedMonthlyIncome - actualIncomeThisMonth)
    + Math.max(0, monthsInHorizon - 1) * plannedMonthlyIncome;
  const estimate = await estimateDailySpend(userId, timezone, currentMonth, currentRange.start);
  const [targetYear, targetMonth] = month.split('-').map(Number);
  const lastCalendarDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetLastDate = `${month}-${String(lastCalendarDay).padStart(2, '0')}`;
  const horizonStart = today > targetLastDate ? targetLastDate : today;
  const horizonDays = Math.max(0, expensesService.daysBetweenInclusive(horizonStart, targetLastDate));
  const historicalExpenseEstimatePaise = Math.round(estimate.dailyPaise * horizonDays);
  const [plannedBillsPaise, essentialPaise] = profile ? await Promise.all([
    expensesService.sumUpcomingPlanned(profile, horizonStart, targetLastDate),
    expensesService.sumUpcomingEssential(profile, horizonStart, targetLastDate),
  ]) : [0, 0];
  // History can already include recurring bills, so use all unpaid planned bills as a floor rather than double-counting.
  let predictedExpensesPaise = Math.max(historicalExpenseEstimatePaise, plannedBillsPaise);
  let forecastMethod = estimate.method;
  let forecastSufficient = estimate.sufficient;
  let usedSyntheticModel = false;
  let mlModelStatus = mlClient.isConfigured() ? 'not_used' : 'disabled';
  let predictedDailyDiscretionaryRupees = null;
  if (month === currentMonth && horizonDays > 1 && mlModelStatus !== 'disabled') {
    const historyFromDate = new Date(`${today}T00:00:00.000Z`);
    historyFromDate.setUTCDate(historyFromDate.getUTCDate() - 90);
    const historyFrom = historyFromDate.toISOString().slice(0, 10);
    const queryStart = dateRangeForLocalDay(historyFrom, timezone).start;
    const asOfStart = dateRangeForLocalDay(today, timezone).start;
    const history = await Transaction.find({
      userId: new mongoose.Types.ObjectId(userId),
      type: 'expense',
      date: { $gte: queryStart, $lt: asOfStart },
    }).select('date createdAt amountPaise category type').lean();
    const result = await mlClient.predictDailySpend(history, today, timezone);
    mlModelStatus = result.status;
    const prediction = result.prediction;
    if (result.status === 'available' && prediction?.method === 'random_forest' && prediction.model_eligible === true) {
      // Training predicts discretionary spend after the snapshot day. Planned unpaid bills
      // are added separately, so essential housing/bills are not learned as variable spend.
      const daysAfterSnapshot = Math.max(0, horizonDays - 1);
      predictedDailyDiscretionaryRupees = prediction.predicted_daily_discretionary_rupees;
      const discretionaryPaise = Math.round(prediction.predicted_daily_discretionary_rupees * 100 * daysAfterSnapshot);
      predictedExpensesPaise = discretionaryPaise + plannedBillsPaise;
      forecastMethod = 'random_forest_discretionary_spend';
      forecastSufficient = true;
      usedSyntheticModel = true;
    }
  }
  if (!Number.isSafeInteger(expectedRemainingIncomePaise) || !Number.isSafeInteger(predictedExpensesPaise)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Forecast exceeds the supported money range');
  }
  const predictedCashPaise = actualCashPaise === null ? null : actualCashPaise + expectedRemainingIncomePaise - predictedExpensesPaise;

  let shortageRisk = 'insufficient_data';
  if (actualCashPaise !== null && forecastSufficient) {
    if (predictedCashPaise < 0) shortageRisk = 'high';
    else if (predictedCashPaise < plannedBillsPaise) shortageRisk = 'moderate';
    else shortageRisk = 'low';
  }

  const assumptions = [
    'Monthly allowance, stipend, and other income are estimates; only income transactions count as actual cash.',
    usedSyntheticModel
      ? 'Remaining discretionary expenses use an experimental Random Forest trained and evaluated on synthetic data; unpaid planned bills are added separately.'
      : `Remaining expenses use ${estimate.method} over ${estimate.historyWindow}.`,
    `The expense estimate covers ${horizonDays} calendar days through ${targetLastDate}; upcoming essential fixed plans are reported separately, while all unpaid planned bills are included as a minimum where they exceed the historical estimate.`,
    'This forecast is informational and does not post transactions.',
  ];
  return {
    month,
    asOf: now.toISOString(),
    currentActualCash: actualCashPaise === null ? null : paiseToRupees(actualCashPaise),
    expectedRemainingIncome: paiseToRupees(expectedRemainingIncomePaise),
    predictedRemainingExpenses: paiseToRupees(predictedExpensesPaise),
    upcomingPlannedBills: paiseToRupees(plannedBillsPaise),
    upcomingEssentialExpenses: paiseToRupees(essentialPaise),
    predictedMonthEndCash: predictedCashPaise === null ? null : paiseToRupees(predictedCashPaise),
    shortageRisk,
    method: forecastMethod,
    projectionMethod: 'calculated_cash_flow',
    predictionSource: usedSyntheticModel ? 'machine_learning' : 'formula',
    modelMethod: usedSyntheticModel ? 'random_forest' : null,
    fallbackMethod: usedSyntheticModel ? null : estimate.method,
    mlModelStatus,
    discretionarySpendingForecast: usedSyntheticModel ? {
      method: 'random_forest',
      predictedDailySpend: predictedDailyDiscretionaryRupees,
      predictedRemainingSpend: paiseToRupees(Math.round(
        predictedDailyDiscretionaryRupees * 100 * Math.max(0, horizonDays - 1),
      )),
    } : null,
    assumptions,
    dataQuality: [
      ...(actualCashPaise === null ? ['opening_balance_missing'] : []),
      ...(!forecastSufficient ? ['insufficient_expense_history'] : []),
      ...(usedSyntheticModel ? ['synthetic_model_estimate'] : []),
    ],
  };
}

module.exports = { buildForecast, getActualCash, getReservedSavings, transactionSums, monthSerial, monthFromSerial, estimateDailySpend };
