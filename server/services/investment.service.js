const InvestmentSimulation = require('../models/InvestmentSimulation');
const Profile = require('../models/Profile');
const SavingsRule = require('../models/SavingsRule');
const { OPTION_BY_ID, listInvestmentOptions } = require('../constants/investmentOptions');
const { FORMULA_VERSION, futureValueOfMonthlyContributions } = require('../utils/investmentFormula');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { DEFAULT_TIMEZONE, dateRangeForLocalDay } = require('../utils/date');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const holdingsService = require('./investmentHoldings.service');
const riskService = require('./risk.service');
const { buildDecisionSupport } = require('./investmentRecommendation.service');
const { HttpError } = require('../utils/errors');

function simulationDto(doc) {
  const item = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const option = OPTION_BY_ID.get(item.optionId);
  const conservativeRate = option?.annualReturnScenarios.conservative;
  const worst = conservativeRate === undefined ? null : futureValueOfMonthlyContributions({
    monthlyAmountPaise: item.monthlyAmountPaise, durationMonths: item.durationMonths,
    annualReturnBps: Math.round(conservativeRate * 100), contributionTiming: item.contributionTiming || 'end',
  });
  return {
    id: String(item._id),
    optionId: item.optionId,
    optionLabel: option?.label || (item.optionId + ' SIP'),
    scenario: item.scenario,
    contributionTiming: item.contributionTiming,
    monthlyAmount: paiseToRupees(item.monthlyAmountPaise),
    durationMonths: item.durationMonths,
    annualReturnAssumption: item.annualReturnBps / 100,
    investedAmount: paiseToRupees(item.investedAmountPaise),
    estimatedValue: paiseToRupees(item.estimatedValuePaise),
    estimatedGain: paiseToRupees(item.estimatedGainPaise),
    worstCaseValue: worst ? paiseToRupees(worst.estimatedValuePaise) : null,
    worstCaseGain: worst ? paiseToRupees(worst.estimatedGainPaise) : null,
    explanation: 'Projection compounds monthly contributions using the effective monthly rate derived from the assumed annual rate. Conservative values are scenarios, not guarantees.',
    riskLevel: item.riskLevel,
    formulaVersion: item.formulaVersion,
    createdAt: new Date(item.createdAt).toISOString(),
    disclaimer: item.disclaimer,
  };
}

function liquidityWarning(monthlyAmountPaise, liquidity) {
  const maxSafePaise = liquidity.maxSafeMonthlyInvestment === null
    ? null
    : rupeesToPaise(liquidity.maxSafeMonthlyInvestment, { allowZero: true });
  if (maxSafePaise === null || monthlyAmountPaise <= maxSafePaise) return undefined;
  return `The monthly contribution of ₹${paiseToRupees(monthlyAmountPaise).toFixed(2)} exceeds the amount remaining after planned bills and your liquidity reserve (₹${paiseToRupees(maxSafePaise).toFixed(2)}). This is a simulation only; no money will move.`;
}

function riskProfileFit(assessment, optionRiskLevel) {
  if (assessment.status !== 'assessed') return 'unassessed';
  if (optionRiskLevel === 'high' && assessment.level !== 'growth_oriented') return 'above_assessed_profile';
  return 'within_profile';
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
  const [exposure, liquidity, profile, savingsRule] = await Promise.all([
    holdingsService.getExposure(userId, monthlyAmountPaise, option.riskLevel === 'high'),
    riskService.getLiquidity(userId, { proposedMonthlyInvestment: body.monthlyAmount }),
    Profile.findOne({ userId }).lean(),
    SavingsRule.findOne({ userId }).lean(),
  ]);
  const warning = liquidityWarning(monthlyAmountPaise, liquidity);
  const profileFit = riskProfileFit(liquidity.riskAssessment, option.riskLevel);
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
  const dto = simulationDto(doc);
  const decisionSupport = buildDecisionSupport({
    proposedMonthlyAmount: body.monthlyAmount,
    durationMonths: body.durationMonths,
    selectedOptionId: option.id,
    selectedScenario: body.scenario,
    worstCaseGain: dto.worstCaseGain,
    liquidity,
    profile,
    savingsRule,
    exposure,
  });
  return {
    ...dto,
    recommendation: decisionSupport.recommendation,
    decisionSupport,
    riskAssessment: liquidity.riskAssessment,
    riskProfileFit: profileFit,
    ...(profileFit === 'above_assessed_profile' ? { riskProfileWarning: 'This option has higher volatility than your assessment profile indicates. Compare scenarios for education; this is not a personalized recommendation.' } : {}),
    maxSafeMonthlyInvestment: liquidity.maxSafeMonthlyInvestment,
    ...(decisionSupport.recommendation !== 'proceed' ? { guardrailMessage: decisionSupport.summary } : {}),
    ...(warning ? { liquidityWarning: warning } : {}),
    ...(option.riskLevel === 'high' && exposure.overexposed ? { exposureWarning: exposure.warning } : {}),
  };
}

async function compareOptions(userId, body) {
  const monthlyAmountPaise = rupeesToPaise(body.monthlyAmount);
  const timing = body.contributionTiming || 'end';
  const optionList = listInvestmentOptions();
  const [liquidity, optionExposures, profile, savingsRule] = await Promise.all([
    riskService.getLiquidity(userId, { proposedMonthlyInvestment: body.monthlyAmount }),
    Promise.all(optionList.map((option) => holdingsService.getExposure(userId, monthlyAmountPaise, option.riskLevel === 'high'))),
    Profile.findOne({ userId }).lean(),
    SavingsRule.findOne({ userId }).lean(),
  ]);
  const projections = [];
  const exposureByOption = {};
  for (const [optionIndex, option] of optionList.entries()) {
    const exposure = optionExposures[optionIndex];
    exposureByOption[option.id] = exposure;
    const results = Object.entries(option.annualReturnScenarios).map(([scenario, annualReturnPercent]) => {
      const result = futureValueOfMonthlyContributions({
        monthlyAmountPaise, durationMonths: body.durationMonths,
        annualReturnBps: Math.round(annualReturnPercent * 100), contributionTiming: timing,
      });
      return { scenario, annualReturnAssumption: annualReturnPercent, value: result.estimatedValuePaise, gain: result.estimatedGainPaise };
    });
    const conservative = results.find((result) => result.scenario === 'conservative');
    for (const result of results) {
      projections.push({
        optionId: option.id, optionLabel: option.label, riskLevel: option.riskLevel,
        scenario: result.scenario, contributionTiming: timing, monthlyAmount: body.monthlyAmount,
        durationMonths: body.durationMonths, annualReturnAssumption: result.annualReturnAssumption,
        investedAmount: paiseToRupees(monthlyAmountPaise * body.durationMonths),
        estimatedValue: paiseToRupees(result.value), estimatedGain: paiseToRupees(result.gain),
        worstCaseValue: paiseToRupees(conservative.value), worstCaseGain: paiseToRupees(conservative.gain),
        riskProfileFit: riskProfileFit(liquidity.riskAssessment, option.riskLevel),
        volatileExposurePercent: exposure.volatileExposurePercent,
        exposureWarning: exposure.overexposed ? exposure.warning : null,
        explanation: 'Monthly contributions are compounded using the effective monthly rate derived from the assumed annual rate; the conservative scenario is shown as the worst-case illustration.',
        disclaimer: option.disclaimer,
      });
    }
  }
  const selectedProjection = body.optionId && body.scenario
    ? projections.find((projection) => projection.optionId === body.optionId && projection.scenario === body.scenario)
    : null;
  const decisionSupport = buildDecisionSupport({
    proposedMonthlyAmount: body.monthlyAmount,
    durationMonths: body.durationMonths,
    selectedOptionId: body.optionId,
    selectedScenario: body.scenario,
    worstCaseGain: selectedProjection?.worstCaseGain ?? null,
    liquidity,
    profile,
    savingsRule,
    exposure: body.optionId ? exposureByOption[body.optionId] : null,
  });
  for (const projection of projections) {
    const suit = decisionSupport.optionSuitabilityById[projection.optionId];
    if (suit) {
      projection.optionSuitability = suit.suitability;
      projection.suitabilityReasons = suit.reasons;
    }
  }
  return {
    monthlyAmount: body.monthlyAmount, durationMonths: body.durationMonths, contributionTiming: timing,
    projections,
    selectedProjection,
    recommendation: decisionSupport.recommendation,
    decisionSupport,
    riskAssessment: liquidity.riskAssessment,
    maxSafeMonthlyInvestment: liquidity.maxSafeMonthlyInvestment,
    exposureByOption, guardrailMessage: decisionSupport.recommendation === 'proceed' ? null : decisionSupport.summary,
    disclaimer: 'Educational comparison only. No funds are invested and actual returns can be lower or negative.',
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

module.exports = { listOptions, createSimulation, compareOptions, listSimulations, getSimulation, deleteSimulation, simulationDto, liquidityWarning, riskProfileFit };
