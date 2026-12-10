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

async function monthlySavingsConsistency(userId, profile, month, timezone) {
  if (!profile || profile.savingsTargetPaise <= 0) return null;
  const windows = monthWindow(month, timezone);
  const totals = await Promise.all(windows.map(async (window) => {
    const rows = await SavingsEntry.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), createdAt: { $gte: window.start, $lt: window.endExclusive } } },
      { $group: { _id: '$kind', totalPaise: { $sum: '$amountPaise' } } },
    ]);
    const byKind = Object.fromEntries(rows.map((row) => [row._id, row.totalPaise]));
    return Math.max(0, (byKind.allocation || 0) - (byKind.release || 0));
  }));
  const ratios = totals.map((amount) => Math.min(1, amount / profile.savingsTargetPaise));
  return ratios.reduce((sum, value) => sum + value, 0) / ratios.length * 100;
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

async function getFinancialHealth(userId, requestedMonth) {
  const profile = await Profile.findOne({ userId }).lean();
  const asOf = new Date();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const month = requestedMonth || expensesService.localDateString(asOf, timezone).slice(0, 7);
  const [budget, savingsScore, stabilityScore, liquidity, latestSimulation] = await Promise.all([
    budgetAdherence(userId, month, timezone),
    monthlySavingsConsistency(userId, profile, month, timezone),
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
  const recommendations = [];
  if (budget.score !== null && budget.score < 70) recommendations.push('Review categories that are close to or above their monthly budget.');
  if (budget.overages.length) recommendations.push(`Check spending in: ${budget.overages.map((item) => item.category).join(', ')}.`);
  if (savingsScore !== null && savingsScore < 60) recommendations.push('Choose a realistic monthly savings target and build it consistently.');
  if (stabilityScore !== null && stabilityScore < 60) recommendations.push('Review recent changes in monthly spending and separate essential from optional costs.');
  if (liquidity.runwayDays !== null && liquidity.runwayDays < 30) recommendations.push('Prioritize essential costs and build a liquid emergency buffer before increasing investment contributions.');
  if (investmentScore === 0) recommendations.push('The latest simulated contribution does not fit the current cash and essential-expense check; reduce or pause the proposed amount.');
  if (score !== null && recommendations.length === 0) recommendations.push('Keep recording expenses and reviewing budgets, savings, and liquidity regularly.');
  const missingComponents = Object.keys(WEIGHTS).filter((name) => !components[name]);
  return {
    month,
    asOf: asOf.toISOString(),
    score,
    rating: ratingFor(score),
    components,
    availableWeight,
    missingComponents,
    recommendations,
    methodology: 'Transparent project heuristic; available component weights are renormalized. It is not a validated financial standard or investment advice.',
  };
}

module.exports = { getFinancialHealth, ratingFor, budgetAdherence, monthlySavingsConsistency, expenseStability, WEIGHTS };
