const Profile = require('../models/Profile');
const { DEFAULT_TIMEZONE, monthRangeForTimezone } = require('../utils/date');
const { paiseToRupees, rupeesToPaise } = require('../utils/money');
const expensesService = require('./expenses.service');
const forecastService = require('./forecast.service');
const { HttpError } = require('../utils/errors');

const SCORE_METHOD = '20 points each for income regularity, essential-expense burden, savings runway, investment horizon, and loss comfort. Lower essential-expense burden and longer runway/horizon score higher. Tiers: conservative below 40, balanced 40–69, growth-oriented 70–100.';

function calculateRiskAssessment(profile) {
  const inputs = profile?.riskAssessment;
  if (!inputs || ['incomeRegularity', 'monthlyEssentialExpensesPaise', 'existingSavingsPaise', 'investmentHorizonMonths', 'lossComfort'].some((key) => inputs[key] === undefined)) {
    return { status: 'unassessed', score: null, level: null, methodology: SCORE_METHOD };
  }
  const plannedIncomePaise = (profile.monthlyAllowancePaise || 0) + (profile.monthlyStipendPaise || 0) + (profile.monthlyOtherIncomePaise || 0);
  const essentialRatio = plannedIncomePaise > 0 ? inputs.monthlyEssentialExpensesPaise / plannedIncomePaise : Infinity;
  const runwayMonths = inputs.monthlyEssentialExpensesPaise > 0
    ? inputs.existingSavingsPaise / inputs.monthlyEssentialExpensesPaise
    : inputs.existingSavingsPaise > 0 ? 6 : 0;
  const components = {
    incomeRegularity: inputs.incomeRegularity === 'regular' ? 20 : inputs.incomeRegularity === 'variable' ? 10 : 0,
    essentialExpenseBurden: essentialRatio <= 0.4 ? 20 : essentialRatio <= 0.6 ? 15 : essentialRatio <= 0.8 ? 8 : 0,
    savingsRunway: runwayMonths >= 6 ? 20 : runwayMonths >= 3 ? 15 : runwayMonths >= 1 ? 8 : 0,
    investmentHorizon: inputs.investmentHorizonMonths >= 60 ? 20 : inputs.investmentHorizonMonths >= 36 ? 15 : inputs.investmentHorizonMonths >= 12 ? 8 : 0,
    lossComfort: inputs.lossComfort === 'high' ? 20 : inputs.lossComfort === 'moderate' ? 10 : 0,
  };
  const score = Object.values(components).reduce((total, value) => total + value, 0);
  const level = score < 40 ? 'conservative' : score < 70 ? 'balanced' : 'growth_oriented';
  return {
    status: 'assessed',
    score,
    level,
    components,
    runwayMonths: Number.isFinite(runwayMonths) ? Number(runwayMonths.toFixed(1)) : null,
    essentialExpenseRatio: Number.isFinite(essentialRatio) ? Number(essentialRatio.toFixed(2)) : null,
    methodology: SCORE_METHOD,
  };
}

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
  const riskAssessment = calculateRiskAssessment(profile);
  const riskReserveMonths = riskAssessment.level === 'conservative' ? 3 : riskAssessment.level === 'balanced' ? 2 : 1;
  const assessedEssentialPaise = profile?.riskAssessment?.monthlyEssentialExpensesPaise
    ?? profile?.fixedExpenses?.filter((item) => item.isActive !== false && item.isEssential !== false).reduce((sum, item) => sum + item.amountPaise, 0)
    ?? 0;
  const riskReservePaise = assessedEssentialPaise * riskReserveMonths;
  const availableCashPaise = actualCashPaise === null ? null : Math.max(0, actualCashPaise - reservedSavingsPaise);
  const availableToSpendPaise = actualCashPaise === null ? null : Math.max(0, availableCashPaise - plannedBillsPaise);
  const requiredReservePaise = Math.max(essentialPaise, riskReservePaise);
  const maxSafeMonthlyInvestmentPaise = availableToSpendPaise === null ? null : Math.max(0, availableToSpendPaise - requiredReservePaise);
  const proposedPaise = query.proposedMonthlyInvestment === undefined
    ? null
    : rupeesToPaise(query.proposedMonthlyInvestment, { allowZero: true });
  const affordable = proposedPaise === null || availableToSpendPaise === null ? null : proposedPaise <= maxSafeMonthlyInvestmentPaise;
  const month = today.slice(0, 7);
  const monthStart = monthRangeForTimezone(month, timezone).start;
  const estimate = await forecastService.estimateDailySpend(userId, timezone, month, monthStart);
  const grossRunwayDays = availableCashPaise === null || !estimate.sufficient || estimate.dailyPaise <= 0
    ? null
    : Number((availableCashPaise / estimate.dailyPaise).toFixed(1));
  const runwayDays = availableToSpendPaise === null || !estimate.sufficient || estimate.dailyPaise <= 0
    ? null
    : Number((availableToSpendPaise / estimate.dailyPaise).toFixed(1));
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
    reasons.push('Estimated cash after upcoming planned bills covers fewer than seven days at the recent spending rate. Prioritize essentials and review optional spending.');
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
    requiredLiquidityReserve: paiseToRupees(requiredReservePaise),
    riskReserveMonths,
    riskAssessment,
    proposedMonthlyInvestment: proposedPaise === null ? null : paiseToRupees(proposedPaise),
    affordable,
    recommendation,
    grossRunwayDays,
    runwayDays,
    averageDailySpend: estimate.sufficient ? paiseToRupees(Math.round(estimate.dailyPaise)) : null,
    reasons,
    dataQuality,
  };
}

module.exports = { getLiquidity, calculateRiskAssessment, SCORE_METHOD };
