const Profile = require('../models/Profile');
const { DEFAULT_TIMEZONE, monthRangeForTimezone } = require('../utils/date');
const { paiseToRupees, rupeesToPaise } = require('../utils/money');
const expensesService = require('./expenses.service');
const forecastService = require('./forecast.service');
const { HttpError } = require('../utils/errors');

async function getLiquidity(userId, query = {}) {
  const profile = await Profile.findOne({ userId }).lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const now = new Date();
  const today = expensesService.localDateString(now, timezone);
  const horizonDays = query.horizonDays ?? 30;
  const through = expensesService.addDays(today, horizonDays - 1);
  const [actualCashPaise, reservedSavingsPaise, essentialPaise, plannedBillsPaise] = await Promise.all([
    forecastService.getActualCash(userId, profile, timezone, now),
    forecastService.getReservedSavings(userId),
    expensesService.sumUpcomingEssential(profile, today, through),
    expensesService.sumUpcomingPlanned(profile, today, through),
  ]);
  const availableCashPaise = actualCashPaise === null ? null : Math.max(0, actualCashPaise - reservedSavingsPaise);
  const availableToSpendPaise = actualCashPaise === null ? null : Math.max(0, availableCashPaise - plannedBillsPaise);
  // Keep one more essentials reserve liquid before recommending a monthly investment.
  const maxSafeMonthlyInvestmentPaise = availableToSpendPaise === null ? null : Math.max(0, availableToSpendPaise - essentialPaise);
  const proposedPaise = query.proposedMonthlyInvestment === undefined
    ? null
    : rupeesToPaise(query.proposedMonthlyInvestment, { allowZero: true });
  const affordable = proposedPaise === null || availableToSpendPaise === null ? null : proposedPaise <= availableToSpendPaise;
  const month = today.slice(0, 7);
  const monthStart = monthRangeForTimezone(month, timezone).start;
  const estimate = await forecastService.estimateDailySpend(userId, timezone, month, monthStart);
  const runwayDays = availableCashPaise === null || !estimate.sufficient || estimate.dailyPaise <= 0
    ? null
    : Number((availableCashPaise / estimate.dailyPaise).toFixed(1));
  let recommendation = 'proceed';
  if (actualCashPaise === null || runwayDays === null || runwayDays < 7) recommendation = 'defer';
  else if (maxSafeMonthlyInvestmentPaise === 0 || (proposedPaise !== null && proposedPaise > maxSafeMonthlyInvestmentPaise)) {
    recommendation = maxSafeMonthlyInvestmentPaise > 0 ? 'reduce' : 'defer';
  }
  const reasons = [];
  const dataQuality = [];
  if (actualCashPaise === null) {
    dataQuality.push('opening_balance_missing');
    reasons.push('Set an opening balance to calculate cash availability and investment affordability.');
  }
  if (!estimate.sufficient || estimate.dailyPaise <= 0) {
    dataQuality.push('insufficient_expense_history');
    reasons.push('More expense history is needed to estimate how many days available cash may last.');
  } else if (runwayDays !== null && runwayDays < 7) {
    reasons.push('Estimated available cash covers fewer than seven days at the recent spending rate. Prioritize essentials and review optional spending.');
  }
  if (actualCashPaise !== null && availableToSpendPaise === 0 && essentialPaise > 0) {
    reasons.push('Known cash is fully reserved for savings or upcoming essential expenses in this horizon.');
  }
  if (proposedPaise === null) {
    reasons.push('Supply proposedMonthlyInvestment to check whether a contribution fits after essential expenses.');
  } else if (affordable === false) {
    reasons.push('The proposed monthly contribution exceeds cash available after savings reservations and upcoming essential expenses.');
  } else if (affordable === true) {
    reasons.push('The proposed contribution fits the current cash calculation; this does not predict or guarantee investment returns.');
  }
  return {
    asOf: now.toISOString(),
    horizonDays,
    actualCash: actualCashPaise === null ? null : paiseToRupees(actualCashPaise),
    reservedSavings: paiseToRupees(reservedSavingsPaise),
    upcomingEssentialExpenses: paiseToRupees(essentialPaise),
    upcomingPlannedBills: paiseToRupees(plannedBillsPaise),
    availableToSpend: availableToSpendPaise === null ? null : paiseToRupees(availableToSpendPaise),
    essentialsToKeepLiquid: paiseToRupees(essentialPaise),
    maxSafeMonthlyInvestment: maxSafeMonthlyInvestmentPaise === null ? null : paiseToRupees(maxSafeMonthlyInvestmentPaise),
    emergencyTarget: paiseToRupees(essentialPaise),
    proposedMonthlyInvestment: proposedPaise === null ? null : paiseToRupees(proposedPaise),
    affordable,
    recommendation,
    runwayDays,
    averageDailySpend: estimate.sufficient ? paiseToRupees(Math.round(estimate.dailyPaise)) : null,
    reasons,
    dataQuality,
  };
}

module.exports = { getLiquidity };
