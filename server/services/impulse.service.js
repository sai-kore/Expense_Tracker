const Transaction = require('../models/Transaction');
const Budget = require('../models/Budget');
const Profile = require('../models/Profile');
const anomalyService = require('./anomaly.service');
const expensesService = require('./expenses.service');
const { DEFAULT_TIMEZONE, monthRangeForTimezone } = require('../utils/date');
const { paiseToRupees } = require('../utils/money');
const DISCRETIONARY = new Set(['food', 'groceries', 'entertainment', 'shopping', 'subscriptions', 'personal care', 'other']);
const ORDER_TERMS = /swiggy|zomato|blinkit|zepto|instamart|eatclub|faasos|dominos|pizza hut|mcdonald|kfc/i;
function localParts(date, timezone) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date).filter((part) => part.type !== 'literal').map(({ type, value }) => [type, value]));
}
function purchaseTimeTriggers(transaction, timezone) {
  const local = localParts(new Date(transaction.date), timezone);
  const triggers = [];
  if (['Sat', 'Sun'].includes(local.weekday)) triggers.push('weekend_purchase');
  const isExactMidnight = Number(local.hour) === 0 && Number(local.minute) === 0 && Number(local.second) === 0;
  if (!isExactMidnight && (Number(local.hour) >= 22 || Number(local.hour) < 5)) triggers.push('late_night_entry');
  return triggers;
}
function weekKey(day) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
async function getImpulseReport(userId, month) {
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const selectedMonth = month || expensesService.localDateString(new Date(), timezone).slice(0, 7);
  const range = monthRangeForTimezone(selectedMonth, timezone);
  const [transactions, budgets] = await Promise.all([
    Transaction.find({ userId, type: 'expense', date: { $gte: range.start, $lt: range.endExclusive } }).sort({ date: 1, createdAt: 1, _id: 1 }).lean(),
    Budget.find({ userId, month: selectedMonth }).select('category limitPaise').lean(),
  ]);
  const discretionary = transactions.filter((tx) => DISCRETIONARY.has(String(tx.category).toLowerCase()));
  const byCategory = new Map(), byDayCategory = new Map(), byWeekOrder = new Map();
  const categoryCounts = new Map();
  for (const tx of discretionary) {
    const category = String(tx.category).toLowerCase();
    const day = expensesService.localDateString(new Date(tx.date), timezone);
    byCategory.set(category, (byCategory.get(category) || 0) + tx.amountPaise);
    categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
    const dayCategoryKey = day + '|' + category;
    byDayCategory.set(dayCategoryKey, (byDayCategory.get(dayCategoryKey) || 0) + 1);
    if (ORDER_TERMS.test(tx.description || '')) {
      const key = weekKey(day);
      byWeekOrder.set(key, (byWeekOrder.get(key) || 0) + 1);
    }
  }
  const categoryAverages = new Map([...byCategory].map(([category, total]) => [category, total / categoryCounts.get(category)]));
  const budgetLimits = new Map(budgets.map((item) => [String(item.category).toLowerCase(), item.limitPaise]));
  const spentBefore = new Map(), mlFlagIds = new Set();
  try {
    const result = await anomalyService.findAnomalies(userId, { month: selectedMonth, page: 1, limit: 100 });
    for (const row of result.items || []) if ((row.signals || []).includes('experimental_isolation_forest')) mlFlagIds.add(String(row.transactionId));
  } catch (_error) { /* Rules remain useful if the optional model service is unavailable. */ }
  const flagged = [];
  for (const tx of discretionary) {
    const id = String(tx._id), category = String(tx.category).toLowerCase();
    const day = expensesService.localDateString(new Date(tx.date), timezone);
    const triggers = [];
    if ((byDayCategory.get(day + '|' + category) || 0) >= 3) triggers.push('same_day_category_burst');
    const average = categoryAverages.get(category) || 0;
    if (average && tx.amountPaise >= average * 2.5) triggers.push('amount_2_5x_category_average');
    const limit = budgetLimits.get(category);
    if (limit && (spentBefore.get(category) || 0) >= limit) triggers.push('category_budget_already_exhausted');
    spentBefore.set(category, (spentBefore.get(category) || 0) + tx.amountPaise);
    const key = weekKey(day);
    if (ORDER_TERMS.test(tx.description || '') && (byWeekOrder.get(key) || 0) >= 3) triggers.push('three_or_more_delivery_orders_in_week');
    triggers.push(...purchaseTimeTriggers(tx, timezone));
    if (mlFlagIds.has(id)) triggers.push('isolation_forest_hit');
    if (!triggers.length) continue;
    flagged.push({ transactionId: id, description: tx.description, amount: paiseToRupees(tx.amountPaise), category: tx.category, date: new Date(tx.date).toISOString(), triggers, impulseScore: Math.min(100, Math.round(triggers.length / 7 * 100)), spendingIntent: tx.spendingIntent || null });
  }
  const flaggedPaise = flagged.reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
  const discretionaryPaise = discretionary.reduce((sum, tx) => sum + tx.amountPaise, 0);
  const labeled = flagged.filter((item) => item.spendingIntent === 'impulse' || item.spendingIntent === 'planned');
  const truePositives = labeled.filter((item) => item.spendingIntent === 'impulse').length;
  return {
    month: selectedMonth, items: flagged, total: paiseToRupees(flaggedPaise),
    discretionarySpend: paiseToRupees(discretionaryPaise),
    discretionarySharePercent: discretionaryPaise ? Number((flaggedPaise / discretionaryPaise * 100).toFixed(1)) : 0,
    evaluation: { labeledFlagCount: labeled.length, impulseLabelsAmongFlags: truePositives, precision: labeled.length ? Number((truePositives / labeled.length).toFixed(3)) : null, note: 'Precision uses flagged transactions you labeled planned or impulse; unlabeled transactions are excluded.' },
    method: 'explainable_rules_plus_optional_isolation_forest',
    syntheticModelNotice: 'Isolation Forest signals, when present, come from synthetic training data.',
  };
}
module.exports = { getImpulseReport, DISCRETIONARY, weekKey, purchaseTimeTriggers };
