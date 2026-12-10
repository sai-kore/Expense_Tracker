const analyticsService = require('../services/analytics.service');
const anomalyService = require('../services/anomaly.service');
const impulseService = require('../services/impulse.service');
const { sendSuccess } = require('../utils/response');

const summary = async (req, res, next) => {
  try { return sendSuccess(res, await analyticsService.summary(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};
const spendingBreakdown = async (req, res, next) => {
  try { return sendSuccess(res, await analyticsService.spendingBreakdown(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};
const trends = async (req, res, next) => {
  try { return sendSuccess(res, await analyticsService.trends(req.user.id, req.query)); }
  catch (err) { return next(err); }
};
const forecast = async (req, res, next) => {
  try { return sendSuccess(res, await analyticsService.forecast(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};
const cashFlowTimeline = async (req, res, next) => {
  try { return sendSuccess(res, await analyticsService.cashFlowTimeline(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};
const anomalies = async (req, res, next) => {
  try {
    const result = await anomalyService.findAnomalies(req.user.id, req.query);
    return res.status(200).json({ success: true, data: result.items, pagination: result.pagination, meta: result.meta });
  } catch (err) { return next(err); }
};
const anomalyFeedback = async (req, res, next) => {
  try {
    return sendSuccess(res, await anomalyService.setAnomalyFeedback(
      req.user.id, req.params.transactionId, req.body.feedback,
    ));
  } catch (err) { return next(err); }
};
const spendingIntent = async (req, res, next) => {
  try { return sendSuccess(res, await analyticsService.spendingIntentSummary(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};
const insights = async (req, res, next) => {
  try { return sendSuccess(res, await analyticsService.personalizedInsights(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};
const impulse = async (req, res, next) => {
  try { return sendSuccess(res, await impulseService.getImpulseReport(req.user.id, req.query.month)); }
  catch (err) { return next(err); }
};

module.exports = { summary, spendingBreakdown, trends, forecast, cashFlowTimeline, insights, anomalies, anomalyFeedback, spendingIntent, impulse };
