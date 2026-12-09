const mongoose = require('mongoose');
const Profile = require('../models/Profile');
const Transaction = require('../models/Transaction');
const { DEFAULT_TIMEZONE, monthRangeForTimezone } = require('../utils/date');
const { paiseToRupees } = require('../utils/money');
const { HttpError } = require('../utils/errors');
const expensesService = require('./expenses.service');
const forecastService = require('./forecast.service');

async function loadTimezone(userId) {
  const profile = await Profile.findOne({ userId }).lean();
  return { profile, timezone: profile?.timezone || DEFAULT_TIMEZONE };
}

async function monthTotals(userId, month, timezone) {
  const range = monthRangeForTimezone(month, timezone);
  const sums = await forecastService.transactionSums(userId, range.start, range.endExclusive);
  return { incomePaise: sums.income?.totalPaise || 0, expensesPaise: sums.expense?.totalPaise || 0, range };
}

function localCurrentMonth(timezone) {
  return expensesService.localDateString(new Date(), timezone).slice(0, 7);
}

async function summary(userId, requestedMonth) {
  const { profile, timezone } = await loadTimezone(userId);
  const month = requestedMonth || localCurrentMonth(timezone);
  const currentMonth = localCurrentMonth(timezone);
  const totals = await monthTotals(userId, month, timezone);
  const actualCashPaise = await forecastService.getActualCash(userId, profile, timezone);
  const reservedSavingsPaise = await forecastService.getReservedSavings(userId);
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const firstDate = `${month}-01`;
  const lastDate = `${month}-${String(lastDay).padStart(2, '0')}`;
  const today = expensesService.localDateString(new Date(), timezone);
  const upcomingFrom = month === currentMonth ? today : month > currentMonth ? firstDate : lastDate;
  const [upcomingPaise, essentialPaise] = month < currentMonth ? [0, 0] : await Promise.all([
    expensesService.sumUpcomingPlanned(profile, upcomingFrom, lastDate),
    expensesService.sumUpcomingEssential(profile, upcomingFrom, lastDate),
  ]);
  const availableCashPaise = actualCashPaise === null ? null : Math.max(0, actualCashPaise - reservedSavingsPaise);
  const availableToSpendPaise = actualCashPaise === null ? null : Math.max(0, actualCashPaise - reservedSavingsPaise - upcomingPaise);
  const forecast = month >= currentMonth ? await forecastService.buildForecast(userId, month) : null;
  const remainingDays = month === currentMonth ? expensesService.daysBetweenInclusive(today, lastDate) : month > currentMonth ? expensesService.daysBetweenInclusive(firstDate, lastDate) : null;
  const dailySafePaise = availableToSpendPaise === null || !remainingDays || month !== currentMonth
    ? null
    : Math.floor(availableToSpendPaise / remainingDays);
  const dataQuality = [
    ...(actualCashPaise === null ? ['opening_balance_missing'] : []),
    ...(forecast?.dataQuality || []),
  ].filter((value, index, values) => values.indexOf(value) === index);

  return {
    month,
    actualIncome: paiseToRupees(totals.incomePaise),
    actualExpenses: paiseToRupees(totals.expensesPaise),
    actualCashBalance: actualCashPaise === null ? null : paiseToRupees(actualCashPaise),
    reservedSavings: paiseToRupees(reservedSavingsPaise),
    availableCash: availableCashPaise === null ? null : paiseToRupees(availableCashPaise),
    upcomingPlannedBills: paiseToRupees(upcomingPaise),
    upcomingEssentialExpenses: paiseToRupees(essentialPaise),
    availableToSpend: availableToSpendPaise === null ? null : paiseToRupees(availableToSpendPaise),
    dailySafeToSpend: dailySafePaise === null ? null : paiseToRupees(dailySafePaise),
    predictedMonthEndBalance: forecast?.predictedMonthEndCash ?? null,
    expectedRemainingIncome: forecast?.expectedRemainingIncome ?? 0,
    dataQuality,
  };
}

async function spendingBreakdown(userId, requestedMonth) {
  const { timezone } = await loadTimezone(userId);
  const month = requestedMonth || localCurrentMonth(timezone);
  const { start, endExclusive } = monthRangeForTimezone(month, timezone);
  const groups = await Transaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: start, $lt: endExclusive } } },
    { $group: { _id: { $toLower: '$category' }, amountPaise: { $sum: '$amountPaise' } } },
    { $sort: { amountPaise: -1, _id: 1 } },
  ]);
  const total = groups.reduce((sum, row) => sum + row.amountPaise, 0);
  return groups.map((row) => ({
    category: row._id,
    amount: paiseToRupees(row.amountPaise),
    percentage: total ? Number(((row.amountPaise / total) * 100).toFixed(2)) : 0,
  }));
}

function monthRange(from, to) {
  const fromSerial = forecastService.monthSerial(from);
  const toSerial = forecastService.monthSerial(to);
  if (toSerial < fromSerial) throw new HttpError(422, 'VALIDATION_ERROR', 'to must not precede from');
  if (toSerial - fromSerial + 1 > 24) throw new HttpError(422, 'VALIDATION_ERROR', 'Trend range cannot exceed 24 months');
  return Array.from({ length: toSerial - fromSerial + 1 }, (_item, index) => forecastService.monthFromSerial(fromSerial + index));
}

async function trends(userId, query) {
  const { timezone } = await loadTimezone(userId);
  const current = localCurrentMonth(timezone);
  const from = query.from || forecastService.monthFromSerial(forecastService.monthSerial(current) - 5);
  const to = query.to || current;
  const months = monthRange(from, to);
  const start = monthRangeForTimezone(from, timezone).start;
  const endExclusive = monthRangeForTimezone(forecastService.monthFromSerial(forecastService.monthSerial(to) + 1), timezone).start;
  const rows = await Transaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), date: { $gte: start, $lt: endExclusive }, type: { $in: ['income', 'expense'] } } },
    { $group: {
      _id: { month: { $dateToString: { format: '%Y-%m', date: '$date', timezone } }, type: '$type' },
      amountPaise: { $sum: '$amountPaise' },
    } },
  ]);
  const values = new Map();
  for (const row of rows) {
    const month = values.get(row._id.month) || { incomePaise: 0, expensesPaise: 0 };
    if (row._id.type === 'income') month.incomePaise = row.amountPaise;
    else month.expensesPaise = row.amountPaise;
    values.set(row._id.month, month);
  }
  return months.map((month) => {
    const row = values.get(month) || { incomePaise: 0, expensesPaise: 0 };
    const item = { month, actualIncome: paiseToRupees(row.incomePaise), actualExpenses: paiseToRupees(row.expensesPaise), net: paiseToRupees(row.incomePaise - row.expensesPaise) };
    if (query.metric === 'income') return { month, actualIncome: item.actualIncome };
    if (query.metric === 'expenses') return { month, actualExpenses: item.actualExpenses };
    if (query.metric === 'net') return { month, net: item.net };
    return item;
  });
}

async function forecast(userId, requestedMonth) {
  const { timezone } = await loadTimezone(userId);
  return forecastService.buildForecast(userId, requestedMonth || localCurrentMonth(timezone));
}

async function spendingIntentSummary(userId, requestedMonth) {
  const { timezone } = await loadTimezone(userId);
  const month = requestedMonth || localCurrentMonth(timezone);
  const { start, endExclusive } = monthRangeForTimezone(month, timezone);
  const rows = await Transaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: start, $lt: endExclusive } } },
    { $group: { _id: { $ifNull: ['$spendingIntent', 'unlabeled'] }, count: { $sum: 1 } } },
  ]);
  const counts = { planned: 0, impulse: 0, unlabeled: 0 };
  for (const row of rows) if (Object.hasOwn(counts, row._id)) counts[row._id] = row.count;
  const labeledCount = counts.planned + counts.impulse;
  return {
    month,
    counts,
    labeledCount,
    totalExpenses: labeledCount + counts.unlabeled,
    selfReportedImpulsePercent: labeledCount ? Number(((counts.impulse / labeledCount) * 100).toFixed(1)) : null,
    source: 'user_reported_transaction_labels',
    note: 'Impulse labels are self-reported. Unusual-spending and repeated-purchase cues are separate review prompts and do not establish intent.',
  };
}

module.exports = { summary, spendingBreakdown, trends, forecast, spendingIntentSummary, monthTotals, monthRange };
