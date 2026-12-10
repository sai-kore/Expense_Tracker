const mongoose = require('mongoose');
const Profile = require('../models/Profile');
const Budget = require('../models/Budget');
const Transaction = require('../models/Transaction');
const SavingsEntry = require('../models/SavingsEntry');
const InvestmentSimulation = require('../models/InvestmentSimulation');
const riskService = require('./risk.service');
const forecastService = require('./forecast.service');
const expensesService = require('./expenses.service');
const { DEFAULT_TIMEZONE, dateRangeForLocalDay, monthRangeForTimezone } = require('../utils/date');
const { paiseToRupees } = require('../utils/money');

const WEIGHTS = Object.freeze({ budgetAdherence: 25, savingsConsistency: 25, expenseStability: 20, emergencyLiquidity: 20, investmentAffordability: 10 });
const COMPONENT_LABELS = Object.freeze({
  budgetAdherence: 'budget adherence',
  savingsConsistency: 'savings consistency',
  expenseStability: 'expense stability',
  emergencyLiquidity: 'emergency liquidity',
  investmentAffordability: 'investment affordability',
});

function ratingFor(score) {
  if (score === null) return 'insufficient_data';
  if (score < 40) return 'needs_attention';
  if (score < 60) return 'fair';
  if (score < 80) return 'good';
  return 'strong';
}

function monthWindow(month, timezone) {
  const start = forecastService.monthSerial(month) - 2;
  return Array.from({ length: 3 }, (_item, index) => forecastService.monthFromSerial(start + index))
    .map((value) => ({ month: value, ...monthRangeForTimezone(value, timezone) }));
}

async function budgetAdherence(userId, month, timezone) {
  const budgets = await Budget.find({ userId, month }).lean();
  if (!budgets.length) return { score: null, overages: [] };
  const range = monthRangeForTimezone(month, timezone);
  const rows = await Transaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: range.start, $lt: range.endExclusive } } },
    { $group: { _id: { $toLower: '$category' }, totalPaise: { $sum: '$amountPaise' } } },
  ]);
  const spent = new Map(rows.map((row) => [row._id, row.totalPaise]));
  const scores = budgets.map((budget) => {
    const ratio = (spent.get(budget.category.toLowerCase()) || 0) / budget.limitPaise;
    if (ratio <= 0.8) return 100;
    return Math.max(0, Math.min(100, ((1.2 - ratio) / 0.4) * 100));
  });
  const overages = budgets.filter((budget) => {
    const ratio = (spent.get(budget.category.toLowerCase()) || 0) / budget.limitPaise;
    return ratio >= 0.8;
  }).map((budget) => ({ category: budget.category, percentUsed: Number((((spent.get(budget.category.toLowerCase()) || 0) / budget.limitPaise) * 100).toFixed(1)) }));
  return { score: scores.reduce((sum, value) => sum + value, 0) / scores.length, overages };
}

async function monthlySavingsConsistency(userId, profile, month, timezone, asOf = new Date()) {
  if (!profile || profile.savingsTargetPaise <= 0) return null;
  const windows = monthWindow(month, timezone);
  const today = expensesService.localDateString(asOf, timezone);
  const currentMonth = today.slice(0, 7);
  const ratios = await Promise.all(windows.map(async (window) => {
    if (window.month > currentMonth) return null;
    const isCurrentMonth = window.month === currentMonth;
    const daysInMonth = new Date(Date.UTC(Number(window.month.slice(0, 4)), Number(window.month.slice(5, 7)), 0)).getUTCDate();
    const elapsedDays = isCurrentMonth ? Number(today.slice(-2)) : daysInMonth;
    const endExclusive = isCurrentMonth
      ? dateRangeForLocalDay(today, timezone).endExclusive
      : window.endExclusive;
    const rows = await SavingsEntry.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), createdAt: { $gte: window.start, $lt: endExclusive } } },
      { $group: { _id: '$kind', totalPaise: { $sum: '$amountPaise' } } },
    ]);
    const byKind = Object.fromEntries(rows.map((row) => [row._id, row.totalPaise]));
    const netSavedPaise = Math.max(0, (byKind.allocation || 0) - (byKind.release || 0));
    const targetPaise = (profile.savingsTargetPaise * elapsedDays) / daysInMonth;
    return targetPaise > 0 ? Math.min(1, netSavedPaise / targetPaise) : null;
  }));
  const observed = ratios.filter((value) => value !== null);
  if (!observed.length) return null;
  return (observed.reduce((sum, value) => sum + value, 0) / observed.length) * 100;
}

async function expenseStability(userId, month, timezone, asOf = new Date()) {
  const windows = monthWindow(month, timezone);
  const today = expensesService.localDateString(asOf, timezone);
  const currentMonth = today.slice(0, 7);
  const values = await Promise.all(windows.map(async (window) => {
    if (window.month > currentMonth) return null;
    const isCurrentMonth = window.month === currentMonth;
    const daysObserved = isCurrentMonth
      ? Number(today.slice(-2))
      : new Date(Date.UTC(Number(window.month.slice(0, 4)), Number(window.month.slice(5, 7)), 0)).getUTCDate();
    const endExclusive = isCurrentMonth
      ? dateRangeForLocalDay(today, timezone).endExclusive
      : window.endExclusive;
    const rows = await Transaction.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: window.start, $lt: endExclusive } } },
      { $group: { _id: null, totalPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
    ]);
    return rows[0] ? rows[0].totalPaise / daysObserved : null;
  }));
  const observed = values.filter((value) => value !== null);
  if (observed.length < 2) return null;
  const mean = observed.reduce((sum, value) => sum + value, 0) / observed.length;
  if (mean <= 0) return null;
  const variance = observed.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / observed.length;
  const coefficientOfVariation = Math.sqrt(variance) / mean;
  return Math.max(0, Math.min(100, 100 - (coefficientOfVariation * 100)));
}

function addComponent(components, name, score) {
  if (score === null || !Number.isFinite(score)) return;
  components[name] = { score: Math.round(Math.max(0, Math.min(100, score))), weight: WEIGHTS[name] };
}

function recommendationsFor(score, rating, components, overages, missingComponents) {
  const recommendations = [];
  if (score === null) {
    recommendations.push('Record financial activity to build enough information for a health score.');
    if (missingComponents.length) {
      recommendations.push(`More information is needed for: ${missingComponents.map((name) => COMPONENT_LABELS[name]).join(', ')}.`);
    }
    return recommendations;
  }

  const weakest = Object.entries(components).sort((left, right) => left[1].score - right[1].score)[0];
  const ratingText = rating.replace('_', ' ');
  recommendations.push(weakest
    ? `Your score is ${ratingText} (${score}/100). Focus first on ${COMPONENT_LABELS[weakest[0]]} (${weakest[1].score}/100).`
    : `Your score is ${ratingText} (${score}/100). Keep recording activity to make the result useful.`);

  const budget = components.budgetAdherence?.score;
  if (budget !== undefined && budget < 70) recommendations.push('Review categories that are close to or above their monthly budget.');
  if (overages.length) recommendations.push(`Check spending in: ${overages.map((item) => item.category).join(', ')}.`);
  const savings = components.savingsConsistency?.score;
  if (savings !== undefined && savings < 60) recommendations.push('Choose a realistic monthly savings target and build it consistently.');
  const stability = components.expenseStability?.score;
  if (stability !== undefined && stability < 60) recommendations.push('Review recent changes in monthly spending and separate essential from optional costs.');
  const liquidity = components.emergencyLiquidity?.score;
  if (liquidity !== undefined && liquidity < 100) recommendations.push('Prioritize essential costs and build a liquid emergency buffer.');
  if (components.investmentAffordability?.score === 0) recommendations.push('Reduce or pause the simulated contribution until it fits the current cash and essential-expense check.');
  if (missingComponents.length) recommendations.push('Add data for the missing factors to make this score more complete.');
  return recommendations.slice(0, 4);
}

async function getFinancialHealth(userId, requestedMonth) {
  const profile = await Profile.findOne({ userId }).lean();
  const asOf = new Date();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const month = requestedMonth || expensesService.localDateString(asOf, timezone).slice(0, 7);
  const [budget, savingsScore, stabilityScore, liquidity, latestSimulation] = await Promise.all([
    budgetAdherence(userId, month, timezone),
    monthlySavingsConsistency(userId, profile, month, timezone, asOf),
    expenseStability(userId, month, timezone, asOf),
    riskService.getLiquidity(userId, { horizonDays: 30 }),
    InvestmentSimulation.findOne({ userId }).sort({ createdAt: -1, _id: -1 }).lean(),
  ]);
  const components = {};
  addComponent(components, 'budgetAdherence', budget.score);
  addComponent(components, 'savingsConsistency', savingsScore);
  addComponent(components, 'expenseStability', stabilityScore);
  addComponent(components, 'emergencyLiquidity', liquidity.runwayDays === null ? null : Math.min(100, (liquidity.runwayDays / 30) * 100));
  let investmentScore = null;
  if (latestSimulation && liquidity.actualCash !== null) {
    const proposed = paiseToRupees(latestSimulation.monthlyAmountPaise);
    const check = await riskService.getLiquidity(userId, { horizonDays: 30, proposedMonthlyInvestment: proposed });
    if (check.affordable !== null) investmentScore = check.affordable ? 100 : 0;
  }
  addComponent(components, 'investmentAffordability', investmentScore);
  const availableWeight = Object.values(components).reduce((sum, component) => sum + component.weight, 0);
  const score = availableWeight === 0 ? null : Math.round(Object.entries(components).reduce((sum, [name, component]) => sum + component.score * WEIGHTS[name], 0) / availableWeight);
  const missingComponents = Object.keys(WEIGHTS).filter((name) => !components[name]);
  const rating = ratingFor(score);
  const recommendations = recommendationsFor(score, rating, components, budget.overages, missingComponents);
  return {
    month,
    asOf: asOf.toISOString(),
    score,
    rating,
    components,
    availableWeight,
    missingComponents,
    recommendations,
    methodology: 'Transparent project heuristic; available component weights are renormalized. It is not a validated financial standard or investment advice.',
  };
}

function summarizeHealthTrend(history = []) {
  const scored = history.filter((item) => item.score !== null && item.score !== undefined);
  if (!scored.length) {
    return {
      deltaFromPrevious: null,
      trendDirection: 'insufficient_data',
      bestMonth: null,
      averageScore: null,
    };
  }
  const latest = scored[scored.length - 1];
  const previous = scored.length >= 2 ? scored[scored.length - 2] : null;
  const deltaFromPrevious = previous ? latest.score - previous.score : null;
  let trendDirection = 'stable';
  if (deltaFromPrevious === null) trendDirection = 'insufficient_data';
  else if (deltaFromPrevious >= 3) trendDirection = 'improving';
  else if (deltaFromPrevious <= -3) trendDirection = 'declining';

  const best = scored.reduce((top, item) => (item.score > top.score ? item : top), scored[0]);
  const averageScore = Math.round(scored.reduce((sum, item) => sum + item.score, 0) / scored.length);
  return {
    deltaFromPrevious,
    trendDirection,
    bestMonth: { month: best.month, label: best.label, score: best.score },
    averageScore,
  };
}

async function historicalEmergencyLiquidity(userId, profile, month, timezone) {
  if (!profile || profile.openingBalancePaise === undefined || !profile.openingBalanceAsOf) return null;
  const range = monthRangeForTimezone(month, timezone);
  const monthEndAsOf = new Date(range.endExclusive.getTime() - 1);
  if (new Date(profile.openingBalanceAsOf) > monthEndAsOf) return null;

  const [actualCashPaise, reservedRows, expenseSums] = await Promise.all([
    forecastService.getActualCash(userId, profile, timezone, monthEndAsOf),
    SavingsEntry.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), createdAt: { $lt: range.endExclusive } } },
      { $group: { _id: null, balancePaise: { $sum: { $cond: [{ $eq: ['$kind', 'allocation'] }, '$amountPaise', { $multiply: ['$amountPaise', -1] }] } } } },
    ]),
    forecastService.transactionSums(userId, range.start, range.endExclusive, 'expense'),
  ]);
  if (actualCashPaise === null) return null;
  const reservedPaise = Math.max(0, reservedRows[0]?.balancePaise || 0);
  const availableCashPaise = Math.max(0, actualCashPaise - reservedPaise);
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const expense = expenseSums.expense;
  if (!expense || expense.count < 2 || expense.totalPaise <= 0) return null;
  const dailyPaise = expense.totalPaise / daysInMonth;
  if (dailyPaise <= 0) return null;
  const runwayDays = availableCashPaise / dailyPaise;
  return Math.min(100, (runwayDays / 30) * 100);
}

async function getFinancialHealthHistory(userId, monthsCount = 6) {
  const count = Math.min(12, Math.max(2, Number(monthsCount) || 6));
  const profile = await Profile.findOne({ userId }).lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const now = new Date();
  const currentMonth = expensesService.localDateString(now, timezone).slice(0, 7);
  const endSerial = forecastService.monthSerial(currentMonth);
  const months = Array.from({ length: count }, (_item, index) => forecastService.monthFromSerial(endSerial - (count - 1) + index));

  const history = await Promise.all(months.map(async (month) => {
    const label = new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    if (month === currentMonth) {
      const current = await getFinancialHealth(userId, currentMonth);
      return {
        month,
        label,
        score: current.score,
        rating: current.rating,
        availableWeight: current.availableWeight,
        components: current.components,
      };
    }

    const range = monthRangeForTimezone(month, timezone);
    const monthEndAsOf = new Date(range.endExclusive.getTime() - 1);
    const [budget, savingsScore, stabilityScore, liquidityScore] = await Promise.all([
      budgetAdherence(userId, month, timezone),
      monthlySavingsConsistency(userId, profile, month, timezone, monthEndAsOf),
      expenseStability(userId, month, timezone, monthEndAsOf),
      historicalEmergencyLiquidity(userId, profile, month, timezone),
    ]);

    const components = {};
    addComponent(components, 'budgetAdherence', budget.score);
    addComponent(components, 'savingsConsistency', savingsScore);
    addComponent(components, 'expenseStability', stabilityScore);
    addComponent(components, 'emergencyLiquidity', liquidityScore);
    const availableWeight = Object.values(components).reduce((sum, component) => sum + component.weight, 0);
    const score = availableWeight === 0
      ? null
      : Math.round(Object.entries(components).reduce((sum, [name, component]) => sum + component.score * WEIGHTS[name], 0) / availableWeight);
    return {
      month,
      label,
      score,
      rating: ratingFor(score),
      availableWeight,
      components,
    };
  }));

  const summary = summarizeHealthTrend(history);
  return {
    months: count,
    asOf: now.toISOString(),
    history,
    ...summary,
    methodology: 'Monthly scores are reconstructed from your recorded budgets, transactions, savings entries, and end-of-month cash where opening balance dates allow. Available component weights are renormalized.',
  };
}

module.exports = {
  getFinancialHealth,
  getFinancialHealthHistory,
  summarizeHealthTrend,
  ratingFor,
  recommendationsFor,
  budgetAdherence,
  monthlySavingsConsistency,
  expenseStability,
  WEIGHTS,
};
