const mongoose = require('mongoose');
const InvestmentHolding = require('../models/InvestmentHolding');
const Profile = require('../models/Profile');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { HttpError } = require('../utils/errors');
const { calculateRiskAssessment } = require('./risk.service');

const VOLATILE_ASSETS = new Set(['equity', 'gold']);
const EXPOSURE_LIMIT_BY_RISK = Object.freeze({ low: 0.3, moderate: 0.5, high: 0.7 });

function holdingDto(item) {
  return {
    id: String(item._id), label: item.label, assetType: item.assetType,
    currentValue: paiseToRupees(item.currentValuePaise), note: item.note || '',
    updatedAt: new Date(item.updatedAt || item.createdAt).toISOString(),
  };
}

function summarizeExposure(items, riskTolerance = 'moderate', proposedPaise = 0, proposedIsVolatile = true) {
  const totalPaise = items.reduce((sum, item) => sum + item.currentValuePaise, 0);
  const volatilePaise = items.reduce((sum, item) => sum + (VOLATILE_ASSETS.has(item.assetType) ? item.currentValuePaise : 0), 0);
  const limit = EXPOSURE_LIMIT_BY_RISK[riskTolerance] ?? EXPOSURE_LIMIT_BY_RISK.moderate;
  const denominator = totalPaise + proposedPaise;
  const numerator = volatilePaise + (proposedIsVolatile ? proposedPaise : 0);
  const exposure = denominator ? numerator / denominator : 0;
  const overexposed = totalPaise > 0 && exposure > limit;
  return {
    totalValue: paiseToRupees(totalPaise),
    ...(proposedPaise ? { proposedContribution: paiseToRupees(proposedPaise) } : {}),
    volatileValue: paiseToRupees(volatilePaise),
    volatileExposurePercent: Number((exposure * 100).toFixed(1)),
    guardrailLimitPercent: Math.round(limit * 100),
    riskTolerance,
    overexposed,
    ...(overexposed ? {
      warning: `About ${Number((exposure * 100).toFixed(1))}% of your manually entered holdings are in higher-volatility equity/gold assets, above the ${Math.round(limit * 100)}% guardrail for your ${riskTolerance} risk setting. Review liquidity and diversification before considering additional exposure.`,
    } : {}),
    disclaimer: 'Based only on holdings you entered and their values; it is an educational guardrail, not a suitability assessment or investment advice.',
  };
}

async function getRiskTolerance(userId) {
  const profile = await Profile.findOne({ userId }).lean();
  const assessment = calculateRiskAssessment(profile);
  if (assessment.level === 'conservative') return 'low';
  if (assessment.level === 'growth_oriented') return 'high';
  return 'moderate';
}

async function listHoldings(userId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { userId: new mongoose.Types.ObjectId(userId) };
  const [items, total, all, riskTolerance] = await Promise.all([
    InvestmentHolding.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    InvestmentHolding.countDocuments(filter),
    InvestmentHolding.find(filter).select('assetType currentValuePaise').lean(),
    getRiskTolerance(userId),
  ]);
  return {
    items: items.map(holdingDto),
    pagination: paginationMeta(page, limit, total),
    exposure: summarizeExposure(all, riskTolerance),
  };
}

async function createHolding(userId, body) {
  const doc = await InvestmentHolding.create({
    userId, label: body.label, assetType: body.assetType,
    currentValuePaise: rupeesToPaise(body.currentValue), note: body.note || '',
  });
  return holdingDto(doc);
}

async function updateHolding(userId, id, body) {
  const doc = await InvestmentHolding.findOne({ _id: id, userId });
  if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Investment holding was not found');
  if (body.label !== undefined) doc.label = body.label;
  if (body.assetType !== undefined) doc.assetType = body.assetType;
  if (body.currentValue !== undefined) doc.currentValuePaise = rupeesToPaise(body.currentValue);
  if (body.note !== undefined) doc.note = body.note;
  await doc.save();
  return holdingDto(doc);
}

async function deleteHolding(userId, id) {
  const result = await InvestmentHolding.deleteOne({ _id: id, userId });
  if (!result.deletedCount) throw new HttpError(404, 'NOT_FOUND', 'Investment holding was not found');
  return { deleted: true };
}

async function getExposure(userId, proposedPaise = 0, proposedIsVolatile = true) {
  const [items, riskTolerance] = await Promise.all([
    InvestmentHolding.find({ userId: new mongoose.Types.ObjectId(userId) }).select('assetType currentValuePaise').lean(),
    getRiskTolerance(userId),
  ]);
  return summarizeExposure(items, riskTolerance, proposedPaise, proposedIsVolatile);
}

module.exports = { listHoldings, createHolding, updateHolding, deleteHolding, getExposure, summarizeExposure, EXPOSURE_LIMIT_BY_RISK };
