const Alert = require('../models/Alert');
const Profile = require('../models/Profile');
const { DEFAULT_TIMEZONE } = require('../utils/date');
const { paginationMeta } = require('../utils/pagination');
const expensesService = require('./expenses.service');
const budgetsService = require('./budgets.service');
const anomalyService = require('./anomaly.service');
const forecastService = require('./forecast.service');
const riskService = require('./risk.service');
const { HttpError } = require('../utils/errors');

function alertDto(doc) {
  const item = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(item._id), type: item.type, severity: item.severity,
    title: item.title, message: item.message,
    readAt: item.readAt ? new Date(item.readAt).toISOString() : null,
    createdAt: new Date(item.createdAt).toISOString(),
    ...(item.sourceRef ? { sourceRef: { kind: item.sourceRef.kind, ...(item.sourceRef.id ? { id: String(item.sourceRef.id) } : {}) } } : {}),
  };
}

async function saveGeneratedAlert(userId, candidate) {
  const existing = await Alert.findOne({ userId, dedupeKey: candidate.dedupeKey });
  if (existing) {
    if (existing.dismissedAt) return;
    existing.type = candidate.type;
    existing.severity = candidate.severity;
    existing.title = candidate.title;
    existing.message = candidate.message;
    existing.sourceRef = candidate.sourceRef;
    await existing.save();
    return;
  }
  try { await Alert.create({ userId, ...candidate }); }
  catch (err) {
    if (err.code !== 11000) throw err;
  }
}

async function syncGeneratedAlerts(userId) {
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const today = expensesService.localDateString(new Date(), timezone);
  const month = today.slice(0, 7);
  const candidates = [];

  const budgets = await budgetsService.listBudgets(userId, { month, page: 1, limit: 100 });
  for (const budget of budgets.items) {
    if (budget.percentUsed < 80) continue;
    const severity = budget.percentUsed >= 100 ? 'high' : 'moderate';
    candidates.push({
      dedupeKey: `budget:${budget.id}:${month}`, type: 'budget_threshold', severity,
      title: budget.percentUsed >= 100 ? 'Budget exceeded' : 'Budget nearly reached',
      message: `${budget.category} spending is ${budget.percentUsed.toFixed(1)}% of its ${month} budget. Review upcoming optional spending.`,
      sourceRef: { kind: 'budget', id: budget.id },
    });
  }

  const anomalyResult = await anomalyService.findAnomalies(userId, { month, page: 1, limit: 100 });
  for (const anomaly of anomalyResult.items) {
    if (anomaly.feedback === 'incorrect') continue;
    if (anomaly.severity === 'low' && (anomaly.signals || []).length < 2) continue;
    candidates.push({
      dedupeKey: `unusual-spend:${anomaly.transactionId}`, type: 'unusual_spend', severity: anomaly.severity,
      title: 'Unusual spending pattern', message: anomaly.reason,
      sourceRef: { kind: 'transaction', id: anomaly.transactionId },
    });
  }

  const forecast = await forecastService.buildForecast(userId, month);
  if (forecast.shortageRisk === 'high' || forecast.shortageRisk === 'moderate') {
    candidates.push({
      dedupeKey: `cash-shortage:${month}`, type: 'cash_shortage', severity: forecast.shortageRisk,
      title: 'Projected cash shortage risk',
      message: `The current cash-flow forecast reports ${forecast.shortageRisk} shortage risk. Review the forecast assumptions and protect essential expenses.`,
      sourceRef: { kind: 'report' },
    });
  }

  const through = expensesService.addDays(today, 6);
  const upcoming = await expensesService.listUpcoming(userId, { from: today, to: through, essentialOnly: true, page: 1, limit: 100 });
  for (const expense of upcoming.items) {
    candidates.push({
      dedupeKey: `upcoming:${expense.sourcePlanId}:${expense.dueDate}`, type: 'upcoming_expense', severity: 'low',
      title: 'Essential expense coming up',
      message: `${expense.name} is planned for ${expense.dueDate} (${expense.amount.toFixed(2)} INR). This is a plan, not a posted transaction.`,
      sourceRef: { kind: 'profile', id: expense.sourcePlanId },
    });
  }

  const risk = await riskService.getLiquidity(userId, { horizonDays: 30 });
  if (risk.runwayDays !== null && risk.runwayDays < 7) {
    candidates.push({
      dedupeKey: `liquidity-risk:${month}`, type: 'liquidity_risk', severity: risk.runwayDays < 3 ? 'high' : 'moderate',
      title: 'Low cash runway',
      message: `Estimated cash after upcoming planned bills covers about ${risk.runwayDays} days at the recent spending rate. Prioritize essential expenses.`,
      sourceRef: { kind: 'report' },
    });
  }

  for (const candidate of candidates) await saveGeneratedAlert(userId, candidate);
}

async function listAlerts(userId, query) {
  await syncGeneratedAlerts(userId);
  const page = query.page;
  const limit = query.limit;
  const filter = { userId, dismissedAt: { $exists: false } };
  if (query.unread === true) filter.readAt = { $exists: false };
  if (query.unread === false) filter.readAt = { $exists: true };
  if (query.type) filter.type = query.type;
  if (query.severity) filter.severity = query.severity;
  const [docs, total] = await Promise.all([
    Alert.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Alert.countDocuments(filter),
  ]);
  return { items: docs.map(alertDto), pagination: paginationMeta(page, limit, total) };
}

async function markRead(userId, id) {
  let doc = await Alert.findOneAndUpdate(
    { _id: id, userId, dismissedAt: { $exists: false }, readAt: { $exists: false } },
    { $set: { readAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!doc) {
    doc = await Alert.findOne({ _id: id, userId, dismissedAt: { $exists: false } });
    if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Alert was not found');
  }
  return alertDto(doc);
}

async function dismissAlert(userId, id) {
  const doc = await Alert.findOne({ _id: id, userId });
  if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Alert was not found');
  if (!doc.dismissedAt) {
    doc.dismissedAt = new Date();
    await doc.save();
  }
  return { deleted: true };
}

module.exports = { listAlerts, markRead, dismissAlert, syncGeneratedAlerts, alertDto };
