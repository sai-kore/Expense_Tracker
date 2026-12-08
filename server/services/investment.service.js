const InvestmentSimulation = require('../models/InvestmentSimulation');
const Profile = require('../models/Profile');
const { OPTION_BY_ID, listInvestmentOptions } = require('../constants/investmentOptions');
const { FORMULA_VERSION, futureValueOfMonthlyContributions } = require('../utils/investmentFormula');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { DEFAULT_TIMEZONE, dateRangeForLocalDay } = require('../utils/date');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const forecastService = require('./forecast.service');
const expensesService = require('./expenses.service');
const holdingsService = require('./investmentHoldings.service');
const { HttpError } = require('../utils/errors');

function simulationDto(doc) {
  const item = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(item._id),
    optionId: item.optionId,
    scenario: item.scenario,
    contributionTiming: item.contributionTiming,
    monthlyAmount: paiseToRupees(item.monthlyAmountPaise),
    durationMonths: item.durationMonths,
    annualReturnAssumption: item.annualReturnBps / 100,
    investedAmount: paiseToRupees(item.investedAmountPaise),
    estimatedValue: paiseToRupees(item.estimatedValuePaise),
    estimatedGain: paiseToRupees(item.estimatedGainPaise),
    riskLevel: item.riskLevel,
    formulaVersion: item.formulaVersion,
    createdAt: new Date(item.createdAt).toISOString(),
    disclaimer: item.disclaimer,
  };
}

async function liquidityWarning(userId, monthlyAmountPaise) {
  const profile = await Profile.findOne({ userId }).lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const actualCashPaise = await forecastService.getActualCash(userId, profile, timezone);
  if (actualCashPaise === null) return undefined;
  const today = expensesService.localDateString(new Date(), timezone);
  const through = expensesService.addDays(today, 29);
  const essentialPaise = await expensesService.sumUpcomingEssential(profile, today, through);
  const reservedPaise = await forecastService.getReservedSavings(userId);
  const availablePaise = Math.max(0, actualCashPaise - reservedPaise - essentialPaise);
  if (monthlyAmountPaise <= availablePaise) return undefined;
  return `The monthly contribution of ₹${paiseToRupees(monthlyAmountPaise).toFixed(2)} exceeds estimated available cash after reserved savings and essential expenses for the next 30 days (₹${paiseToRupees(availablePaise).toFixed(2)}). This is a simulation only; no money will move.`;
}

async function listOptions() {
  return listInvestmentOptions();
}

async function createSimulation(userId, body) {
  const option = OPTION_BY_ID.get(body.optionId);
  const annualReturnPercent = option?.annualReturnScenarios[body.scenario];
  if (!option || annualReturnPercent === undefined) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'The selected investment option or scenario is not supported');
  }
  const monthlyAmountPaise = rupeesToPaise(body.monthlyAmount);
  const annualReturnBps = Math.round(annualReturnPercent * 100);
  let formula;
  try {
    formula = futureValueOfMonthlyContributions({
      monthlyAmountPaise,
      durationMonths: body.durationMonths,
      annualReturnBps,
      contributionTiming: body.contributionTiming,
    });
  } catch (err) {
    if (err instanceof RangeError || err instanceof TypeError) {
      throw new HttpError(422, 'VALIDATION_ERROR', err.message);
    }
    throw err;
  }
  const warning = await liquidityWarning(userId, monthlyAmountPaise);
  const exposure = await holdingsService.getExposure(userId);
  const doc = await InvestmentSimulation.create({
    userId,
    optionId: option.id,
    monthlyAmountPaise,
    durationMonths: body.durationMonths,
    scenario: body.scenario,
    contributionTiming: body.contributionTiming,
    annualReturnBps,
    investedAmountPaise: formula.investedAmountPaise,
    estimatedValuePaise: formula.estimatedValuePaise,
    estimatedGainPaise: formula.estimatedGainPaise,
    riskLevel: option.riskLevel,
    formulaVersion: FORMULA_VERSION,
    disclaimer: option.disclaimer,
  });
  return {
    ...simulationDto(doc),
    ...(warning ? { liquidityWarning: warning } : {}),
    ...(option.riskLevel === 'high' && exposure.overexposed ? { exposureWarning: exposure.warning } : {}),
  };
}

async function listSimulations(userId, query) {
  const { page, limit, skip } = parsePagination(query);
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const filter = { userId };
  if (query.optionId) filter.optionId = query.optionId;
  if (query.from || query.to) {
    filter.createdAt = {
      ...(query.from ? { $gte: dateRangeForLocalDay(query.from, timezone).start } : {}),
      ...(query.to ? { $lt: dateRangeForLocalDay(query.to, timezone).endExclusive } : {}),
    };
  }
  const [docs, total] = await Promise.all([
    InvestmentSimulation.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    InvestmentSimulation.countDocuments(filter),
  ]);
  return { items: docs.map(simulationDto), pagination: paginationMeta(page, limit, total) };
}

async function getSimulation(userId, id) {
  const doc = await InvestmentSimulation.findOne({ _id: id, userId }).lean();
  if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Investment simulation was not found');
  return simulationDto(doc);
}

async function deleteSimulation(userId, id) {
  const result = await InvestmentSimulation.deleteOne({ _id: id, userId });
  if (!result.deletedCount) throw new HttpError(404, 'NOT_FOUND', 'Investment simulation was not found');
  return { deleted: true };
}

module.exports = { listOptions, createSimulation, listSimulations, getSimulation, deleteSimulation, simulationDto, liquidityWarning };
