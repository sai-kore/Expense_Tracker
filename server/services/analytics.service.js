const mongoose = require('mongoose');
const Profile = require('../models/Profile');
const Transaction = require('../models/Transaction');
const { DEFAULT_TIMEZONE, monthRangeForTimezone, dateRangeForLocalDay } = require('../utils/date');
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

async function cashFlowTimeline(userId, requestedMonth) {
  const { timezone } = await loadTimezone(userId);
  return forecastService.buildDailyTimeline(userId, requestedMonth || localCurrentMonth(timezone));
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

function computePersonalizedInsights({
  month,
  elapsedDays,
  currentTotalPaise,
  prevMonthTotalPaise,
  baselineMonthTotalsPaise = [],
  currentByCategory = new Map(),
  prevByCategory = new Map(),
  baselineByCategory = new Map(),
  baselineCategoryMonthCount = 0,
  weekdayPattern = null,
}) {
  const hasPrevMonth = prevMonthTotalPaise > 0;
  const activeBaselineMonths = baselineMonthTotalsPaise.filter((value) => value > 0);
  const avg3mPaise = activeBaselineMonths.length
    ? Math.round(activeBaselineMonths.reduce((sum, value) => sum + value, 0) / activeBaselineMonths.length)
    : 0;
  const hasSufficientHistory = activeBaselineMonths.length > 0 || hasPrevMonth;

  const pctChange = (current, baseline) => {
    if (!baseline || baseline <= 0) return null;
    return Number((((current - baseline) / baseline) * 100).toFixed(1));
  };

  const vsLastMonthPercent = pctChange(currentTotalPaise, prevMonthTotalPaise);
  const vsThreeMonthAvgPercent = pctChange(currentTotalPaise, avg3mPaise);

  let paceStatus = 'insufficient_history';
  if (hasSufficientHistory) {
    const refPct = vsThreeMonthAvgPercent ?? vsLastMonthPercent ?? 0;
    if (refPct >= 15) paceStatus = 'higher';
    else if (refPct <= -10) paceStatus = 'lower';
    else paceStatus = 'on_track';
  }

  const allCategories = new Set([
    ...currentByCategory.keys(),
    ...prevByCategory.keys(),
    ...baselineByCategory.keys(),
  ]);

  const categoryComparisons = [];
  for (const category of allCategories) {
    const curPaise = currentByCategory.get(category) || 0;
    const prevPaise = prevByCategory.get(category) || 0;
    const baseTotalPaise = baselineByCategory.get(category) || 0;
    const avgPaise = baselineCategoryMonthCount > 0 ? Math.round(baseTotalPaise / baselineCategoryMonthCount) : 0;
    if (curPaise === 0 && avgPaise === 0 && prevPaise === 0) continue;

    const deltaPaise = avgPaise > 0 ? curPaise - avgPaise : curPaise - prevPaise;
    const refPaise = avgPaise > 0 ? avgPaise : prevPaise;
    const deltaPercent = pctChange(curPaise, refPaise);

    let status = 'steady';
    if (deltaPercent !== null) {
      if (deltaPercent >= 25 && deltaPaise >= 20000) status = 'spike';
      else if (deltaPercent >= 10 && deltaPaise >= 10000) status = 'elevated';
      else if (deltaPercent <= -15 && Math.abs(deltaPaise) >= 10000) status = 'reduced';
    }

    categoryComparisons.push({
      category,
      currentAmount: paiseToRupees(curPaise),
      lastMonthAmount: paiseToRupees(prevPaise),
      threeMonthAvgAmount: paiseToRupees(avgPaise),
      deltaVsAvgAmount: paiseToRupees(deltaPaise),
      deltaVsAvgPercent: deltaPercent,
      status,
    });
  }

  categoryComparisons.sort((a, b) => Math.abs(b.deltaVsAvgAmount) - Math.abs(a.deltaVsAvgAmount));

  const insights = [];
  if (!hasSufficientHistory) {
    insights.push({
      id: 'need-history',
      type: 'pace',
      severity: 'info',
      title: 'Building your personal spending baseline',
      description: 'Record expenses across at least two months so Smart FinTech can compare your pace and categories against your own history.',
      metricLabel: `${elapsedDays} day${elapsedDays === 1 ? '' : 's'} tracked`,
    });
  } else {
    if (vsThreeMonthAvgPercent !== null) {
      const dir = vsThreeMonthAvgPercent >= 0 ? 'higher' : 'lower';
      insights.push({
        id: 'pace-3m',
        type: 'pace',
        severity: vsThreeMonthAvgPercent >= 15 ? 'warning' : vsThreeMonthAvgPercent <= -10 ? 'positive' : 'info',
        title: `Spending pace is ${Math.abs(vsThreeMonthAvgPercent)}% ${dir} than your 3-month average`,
        description: `Over the first ${elapsedDays} day${elapsedDays === 1 ? '' : 's'} of the month, you spent ₹${Math.round(paiseToRupees(currentTotalPaise)).toLocaleString('en-IN')} vs your ₹${Math.round(paiseToRupees(avg3mPaise)).toLocaleString('en-IN')} personal average.`,
        metricLabel: `${vsThreeMonthAvgPercent >= 0 ? '+' : ''}${vsThreeMonthAvgPercent}% vs 3-mo avg`,
      });
    } else if (vsLastMonthPercent !== null) {
      const dir = vsLastMonthPercent >= 0 ? 'higher' : 'lower';
      insights.push({
        id: 'pace-1m',
        type: 'pace',
        severity: vsLastMonthPercent >= 15 ? 'warning' : vsLastMonthPercent <= -10 ? 'positive' : 'info',
        title: `Spending is ${Math.abs(vsLastMonthPercent)}% ${dir} than last month`,
        description: `Comparing the same ${elapsedDays}-day window against last month.`,
        metricLabel: `${vsLastMonthPercent >= 0 ? '+' : ''}${vsLastMonthPercent}% vs last month`,
      });
    }

    const topSpike = categoryComparisons.find((item) => item.status === 'spike' || item.status === 'elevated');
    if (topSpike) {
      insights.push({
        id: `spike-${topSpike.category}`,
        type: 'category_spike',
        severity: topSpike.status === 'spike' ? 'warning' : 'info',
        category: topSpike.category,
        title: `${topSpike.category.charAt(0).toUpperCase() + topSpike.category.slice(1)} spending is up ${topSpike.deltaVsAvgPercent}%`,
        description: `₹${Math.round(topSpike.currentAmount).toLocaleString('en-IN')} so far vs ₹${Math.round(topSpike.threeMonthAvgAmount || topSpike.lastMonthAmount).toLocaleString('en-IN')} in your prior history.`,
        metricLabel: `+₹${Math.round(topSpike.deltaVsAvgAmount).toLocaleString('en-IN')}`,
      });
    }

    const topSaved = categoryComparisons.find((item) => item.status === 'reduced');
    if (topSaved) {
      insights.push({
        id: `saved-${topSaved.category}`,
        type: 'category_saving',
        severity: 'positive',
        category: topSaved.category,
        title: `Lower ${topSaved.category} spending (${topSaved.deltaVsAvgPercent}%)`,
        description: `You spent ₹${Math.abs(Math.round(topSaved.deltaVsAvgAmount)).toLocaleString('en-IN')} less than your usual pace in ${topSaved.category}.`,
        metricLabel: `${topSaved.deltaVsAvgPercent}%`,
      });
    }
  }

  if (weekdayPattern?.hasData && weekdayPattern.weekendAvgDaily > 0 && weekdayPattern.weekdayAvgDaily > 0) {
    const ratio = weekdayPattern.weekendAvgDaily / weekdayPattern.weekdayAvgDaily;
    if (ratio >= 1.35) {
      insights.push({
        id: 'weekend-pattern',
        type: 'habit_pattern',
        severity: 'info',
        title: `Weekends average ${ratio.toFixed(1)}× your weekday spend`,
        description: `Over the last 90 days, ${weekdayPattern.highestDayOfWeek} has been your highest-spend day (₹${Math.round(weekdayPattern.weekendAvgDaily).toLocaleString('en-IN')}/weekend day vs ₹${Math.round(weekdayPattern.weekdayAvgDaily).toLocaleString('en-IN')}/weekday).`,
        metricLabel: `${weekdayPattern.highestDayOfWeek} peak`,
      });
    }
  }

  return {
    month,
    hasSufficientHistory,
    pace: {
      elapsedDays,
      currentSpend: paiseToRupees(currentTotalPaise),
      lastMonthSameWindowSpend: hasPrevMonth ? paiseToRupees(prevMonthTotalPaise) : null,
      threeMonthAvgSameWindowSpend: activeBaselineMonths.length ? paiseToRupees(avg3mPaise) : null,
      vsLastMonthPercent,
      vsThreeMonthAvgPercent,
      status: paceStatus,
    },
    categoryComparisons: categoryComparisons.slice(0, 6),
    weekdayPattern: weekdayPattern || {
      hasData: false,
      weekdayAvgDaily: 0,
      weekendAvgDaily: 0,
      highestDayOfWeek: null,
      weekendSharePercent: 0,
    },
    insights,
  };
}

async function windowExpenseByCategory(userId, m, elapsedDays, timezone) {
  const [y, mn] = m.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, mn, 0)).getUTCDate();
  const cappedDay = Math.min(elapsedDays, daysInMonth);
  const endDate = `${m}-${String(cappedDay).padStart(2, '0')}`;
  const start = monthRangeForTimezone(m, timezone).start;
  const endExclusive = dateRangeForLocalDay(endDate, timezone).endExclusive;
  const rows = await Transaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: start, $lt: endExclusive } } },
    { $group: { _id: { $toLower: '$category' }, totalPaise: { $sum: '$amountPaise' } } },
  ]);
  const map = new Map(rows.map((row) => [row._id || 'other', row.totalPaise]));
  const totalPaise = rows.reduce((sum, row) => sum + row.totalPaise, 0);
  return { map, totalPaise };
}

async function personalizedInsights(userId, requestedMonth) {
  const { timezone } = await loadTimezone(userId);
  const currentMonth = localCurrentMonth(timezone);
  const month = requestedMonth || currentMonth;
  const today = expensesService.localDateString(new Date(), timezone);
  const [year, monthNumber] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const elapsedDays = month === currentMonth ? Number(today.slice(-2)) : daysInMonth;

  const currentSerial = forecastService.monthSerial(month);
  const prevMonth = forecastService.monthFromSerial(currentSerial - 1);
  const baselineMonths = [
    prevMonth,
    forecastService.monthFromSerial(currentSerial - 2),
    forecastService.monthFromSerial(currentSerial - 3),
  ];

  const ninetyDaysAgo = expensesService.addDays(today, -89);
  const patternStart = dateRangeForLocalDay(ninetyDaysAgo, timezone).start;
  const patternEndExclusive = dateRangeForLocalDay(today, timezone).endExclusive;

  const [currentWin, ...baselineWins] = await Promise.all([
    windowExpenseByCategory(userId, month, elapsedDays, timezone),
    ...baselineMonths.map((m) => windowExpenseByCategory(userId, m, elapsedDays, timezone)),
  ]);

  const recentExpenses = await Transaction.find({
    userId: new mongoose.Types.ObjectId(userId),
    type: 'expense',
    date: { $gte: patternStart, $lt: patternEndExclusive },
  }).select('date amountPaise').lean();

  const weekdayBuckets = Array.from({ length: 7 }, () => ({ totalPaise: 0, days: new Set() }));
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  for (const tx of recentExpenses) {
    const localDay = expensesService.localDateString(new Date(tx.date), timezone);
    const dow = new Date(`${localDay}T12:00:00Z`).getUTCDay();
    weekdayBuckets[dow].totalPaise += tx.amountPaise;
    weekdayBuckets[dow].days.add(localDay);
  }
  const weekendTotalPaise = weekdayBuckets[0].totalPaise + weekdayBuckets[6].totalPaise;
  const weekdayTotalPaise = weekdayBuckets.slice(1, 6).reduce((sum, b) => sum + b.totalPaise, 0);
  const weekendActiveDays = weekdayBuckets[0].days.size + weekdayBuckets[6].days.size;
  const weekdayActiveDays = weekdayBuckets.slice(1, 6).reduce((sum, b) => sum + b.days.size, 0);
  let highestDow = null;
  let highestAvg = -1;
  weekdayBuckets.forEach((bucket, idx) => {
    const avg = bucket.days.size ? bucket.totalPaise / bucket.days.size : 0;
    if (avg > highestAvg && bucket.days.size > 0) {
      highestAvg = avg;
      highestDow = dayNames[idx];
    }
  });
  const totalPatternPaise = weekendTotalPaise + weekdayTotalPaise;
  const weekdayPattern = {
    hasData: recentExpenses.length >= 5 && weekendActiveDays > 0 && weekdayActiveDays > 0,
    weekdayAvgDaily: weekdayActiveDays ? paiseToRupees(Math.round(weekdayTotalPaise / weekdayActiveDays)) : 0,
    weekendAvgDaily: weekendActiveDays ? paiseToRupees(Math.round(weekendTotalPaise / weekendActiveDays)) : 0,
    highestDayOfWeek: highestDow,
    weekendSharePercent: totalPatternPaise ? Number(((weekendTotalPaise / totalPatternPaise) * 100).toFixed(1)) : 0,
  };

  const baselineByCategory = new Map();
  let activeBaselineCount = 0;
  for (const win of baselineWins) {
    if (win.totalPaise > 0) activeBaselineCount += 1;
    for (const [cat, paise] of win.map.entries()) {
      baselineByCategory.set(cat, (baselineByCategory.get(cat) || 0) + paise);
    }
  }

  return computePersonalizedInsights({
    month,
    elapsedDays,
    currentTotalPaise: currentWin.totalPaise,
    prevMonthTotalPaise: baselineWins[0]?.totalPaise || 0,
    baselineMonthTotalsPaise: baselineWins.map((w) => w.totalPaise),
    currentByCategory: currentWin.map,
    prevByCategory: baselineWins[0]?.map || new Map(),
    baselineByCategory,
    baselineCategoryMonthCount: activeBaselineCount,
    weekdayPattern,
  });
}

module.exports = {
  summary,
  spendingBreakdown,
  trends,
  forecast,
  cashFlowTimeline,
  personalizedInsights,
  computePersonalizedInsights,
  spendingIntentSummary,
  monthTotals,
  monthRange,
};
