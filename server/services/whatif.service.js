const Profile = require('../models/Profile');
const forecastService = require('./forecast.service');
const riskService = require('./risk.service');
const expensesService = require('./expenses.service');
const { DEFAULT_TIMEZONE } = require('../utils/date');
const { paiseToRupees, rupeesToPaise } = require('../utils/money');
const { HttpError } = require('../utils/errors');

function signedRupeesToPaise(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const paise = Math.round(value * 100);
  if (!Number.isSafeInteger(paise)) throw new HttpError(422, 'VALIDATION_ERROR', 'Scenario exceeds the supported money range');
  return paise;
}

function addPaise(left, right) {
  const result = left + right;
  if (!Number.isSafeInteger(result)) throw new HttpError(422, 'VALIDATION_ERROR', 'Scenario result exceeds the supported money range');
  return result;
}

function multiplyPaise(amountPaise, count) {
  const result = amountPaise * count;
  if (!Number.isSafeInteger(result)) throw new HttpError(422, 'VALIDATION_ERROR', 'Scenario total exceeds the supported money range');
  return result;
}

async function runWhatIf(userId, body) {
  const profile = await Profile.findOne({ userId }).lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const today = expensesService.localDateString(new Date(), timezone);
  const month = today.slice(0, 7);
  const [forecast, liquidity] = await Promise.all([
    forecastService.buildForecast(userId, month),
    riskService.getLiquidity(userId, { horizonDays: 30 }),
  ]);
  const amountPaise = rupeesToPaise(body.amount);
  const totalScenarioPaise = multiplyPaise(amountPaise, body.durationMonths);
  const originalActualPaise = signedRupeesToPaise(liquidity.actualCash);
  const originalEssentialPaise = signedRupeesToPaise(liquidity.upcomingEssentialExpenses) || 0;
  const baselinePlannedBillsPaise = signedRupeesToPaise(liquidity.upcomingPlannedBills) || 0;
  const baselineActualPaise = body.actualCash === undefined
    ? originalActualPaise
    : rupeesToPaise(body.actualCash, { allowZero: true });
  const essentialPaise = body.upcomingEssentialExpenses === undefined
    ? originalEssentialPaise
    : rupeesToPaise(body.upcomingEssentialExpenses, { allowZero: true });
  const actualCashAdjustmentPaise = originalActualPaise === null || baselineActualPaise === null
    ? 0
    : baselineActualPaise - originalActualPaise;
  const baselinePlannedPaise = Math.max(0, addPaise(
    addPaise(baselinePlannedBillsPaise, -originalEssentialPaise),
    essentialPaise,
  ));
  const baselineForecastOriginalPaise = signedRupeesToPaise(forecast.predictedMonthEndCash);
  const baselineForecastPaise = baselineForecastOriginalPaise === null
    ? null
    : addPaise(baselineForecastOriginalPaise, actualCashAdjustmentPaise);
  const reservedSavingsPaise = signedRupeesToPaise(liquidity.reservedSavings) || 0;
  const baselineAvailablePaise = baselineActualPaise === null
    ? null
    : Math.max(0, addPaise(addPaise(baselineActualPaise, -reservedSavingsPaise), -baselinePlannedPaise));
  const expectedRemainingIncomePaise = signedRupeesToPaise(forecast.expectedRemainingIncome) || 0;
  const delayDays = body.scenario === 'allowance_delay' ? (body.delayDays ?? 30) : undefined;
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const daysRemaining = expensesService.daysBetweenInclusive(today, `${month}-${String(lastDay).padStart(2, '0')}`);
  let actualDeltaPaise = 0;
  let monthEndCashDeltaPaise = 0;
  let availableDeltaPaise = 0;
  let goalImpactPaise = 0;

  switch (body.scenario) {
    case 'extra_expense':
      actualDeltaPaise = -totalScenarioPaise;
      monthEndCashDeltaPaise = -amountPaise;
      availableDeltaPaise = -amountPaise;
      break;
    case 'income_reduction':
      actualDeltaPaise = -totalScenarioPaise;
      monthEndCashDeltaPaise = -Math.min(amountPaise, expectedRemainingIncomePaise);
      availableDeltaPaise = -Math.min(amountPaise, expectedRemainingIncomePaise);
      break;
    case 'allowance_delay':
      // Planned income is excluded from actual/current cash until it is recorded.
      monthEndCashDeltaPaise = delayDays > daysRemaining ? -Math.min(amountPaise, expectedRemainingIncomePaise) : 0;
      break;
    case 'savings_increase':
      goalImpactPaise = totalScenarioPaise;
      availableDeltaPaise = -amountPaise;
      break;
    default:
      throw new HttpError(422, 'VALIDATION_ERROR', 'Unsupported what-if scenario');
  }

  const projectedActualPaise = baselineActualPaise === null ? null : addPaise(baselineActualPaise, actualDeltaPaise);
  const projectedMonthEndPaise = baselineForecastPaise === null ? null : addPaise(baselineForecastPaise, monthEndCashDeltaPaise);
  const projectedAvailablePaise = baselineAvailablePaise === null ? null : Math.max(0, baselineAvailablePaise + availableDeltaPaise);
  const dailySpendPaise = liquidity.averageDailySpend === null ? null : signedRupeesToPaise(liquidity.averageDailySpend);
  const projectedRunwayDays = projectedAvailablePaise === null || !dailySpendPaise || dailySpendPaise <= 0
    ? null
    : Number((projectedAvailablePaise / dailySpendPaise).toFixed(1));
  const emergencyTargetPaise = essentialPaise;
  const liquidityWarning = projectedAvailablePaise === null
    ? null
    : projectedAvailablePaise < emergencyTargetPaise || (projectedRunwayDays !== null && projectedRunwayDays < 7);
  const optionalExpenses = (profile?.fixedExpenses || []).filter((expense) => expense.isActive !== false && !expense.isEssential).map((expense) => ({
    name: expense.name, category: expense.category, monthlyAmount: paiseToRupees(expense.amountPaise),
    suggestion: `Review whether the ${expense.name} expense can be reduced or paused.`,
  }));
  const assumptions = [
    'This is a hypothetical planning scenario; it does not create a transaction, savings entry, investment, or alert.',
    'Actual cash excludes planned allowance and other income until an income transaction is recorded.',
    'Emergency cash and essential-expense overrides adjust liquidity estimates; month-end forecasts use the server forecast plus any cash override because 30-day essentials may extend past month-end.',
    `The scenario amount is treated as a monthly amount for ${body.durationMonths} month(s), except allowance_delay, which delays one allowance amount.`,
    'actualCashEquivalent applies the full selected scenario duration as a planning comparison, not as an instantaneous or recorded balance. Only the current-month occurrence changes predicted month-end cash; savings increases are virtual earmarks and do not reduce actual cash.',
  ];
  if (body.scenario === 'allowance_delay') assumptions.push(`The allowance is modeled as delayed by ${delayDays} day(s); it changes current-month forecast only when the delay extends past month-end.`);
  const recommendations = [];
  if (liquidityWarning === true) recommendations.push('Enter emergency mode in the client, protect essential expenses, and pause suggested future investment contributions.');
  if (optionalExpenses.length) recommendations.push('Review the listed optional fixed expenses for possible temporary reductions.');
  if (body.scenario === 'savings_increase') recommendations.push('Check affordability before turning this savings increase into an allocation.');
  if (recommendations.length === 0) recommendations.push('Review the assumptions and keep sufficient liquid cash for essential expenses.');

  return {
    baseline: {
      actualCash: baselineActualPaise === null ? null : paiseToRupees(baselineActualPaise),
      reservedSavings: paiseToRupees(reservedSavingsPaise),
      predictedMonthEndCash: baselineForecastPaise === null ? null : paiseToRupees(baselineForecastPaise),
      availableToSpend: baselineAvailablePaise === null ? null : paiseToRupees(baselineAvailablePaise),
      upcomingPlannedBills: paiseToRupees(baselinePlannedPaise),
      upcomingEssentialExpenses: paiseToRupees(essentialPaise),
      averageDailySpend: liquidity.averageDailySpend,
    },
    scenario: {
      type: body.scenario,
      amount: body.amount,
      durationMonths: body.durationMonths,
      ...(body.actualCash !== undefined ? { actualCash: body.actualCash } : {}),
      ...(body.upcomingEssentialExpenses !== undefined ? { upcomingEssentialExpenses: body.upcomingEssentialExpenses } : {}),
      ...(delayDays !== undefined ? { delayDays } : {}),
    },
    projected: {
      actualCashEquivalent: projectedActualPaise === null ? null : paiseToRupees(projectedActualPaise),
      predictedMonthEndCash: projectedMonthEndPaise === null ? null : paiseToRupees(projectedMonthEndPaise),
      availableToSpend: projectedAvailablePaise === null ? null : paiseToRupees(projectedAvailablePaise),
      goalImpact: paiseToRupees(goalImpactPaise),
      liquidityWarning,
      estimatedRunwayDays: projectedRunwayDays,
    },
    emergencyActions: {
      essentialExpensesNext30Days: paiseToRupees(essentialPaise),
      protectEssentialExpenses: true,
      pauseSuggestedInvestmentContributions: liquidityWarning === true,
      optionalExpensesToReview: optionalExpenses,
      estimatedDaysRemaining: projectedRunwayDays,
    },
    recommendations,
    assumptions,
  };
}

module.exports = { runWhatIf, signedRupeesToPaise, multiplyPaise };
