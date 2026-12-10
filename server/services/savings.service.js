const mongoose = require('mongoose');
const SavingsGoal = require('../models/SavingsGoal');
const SavingsRule = require('../models/SavingsRule');
const SavingsEntry = require('../models/SavingsEntry');
const SavingsAutomationLog = require('../models/SavingsAutomationLog');
const Transaction = require('../models/Transaction');
const Profile = require('../models/Profile');
const expensesService = require('./expenses.service');
const forecastService = require('./forecast.service');
const riskService = require('./risk.service');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { DEFAULT_TIMEZONE, dateRangeForLocalDay, monthRangeForTimezone, utcCalendarDate } = require('../utils/date');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { HttpError } = require('../utils/errors');

const DEFAULT_RULES = Object.freeze({
  roundUpEnabled: false,
  roundUpTo: 10,
  lowSpendStreakEnabled: false,
  streakDays: 3,
  dailySavingsLimit: 100,
  monthlySavingsLimit: 3000,
  weeklyContributionEnabled: false,
  weeklyContributionAmount: 100,
});
const ROUND_UP_STEPS_PAISE = new Set([100, 500, 1000, 5000, 10000]);
const mutationQueues = new Map();

const AUTOMATION_REASON_MESSAGES = Object.freeze({
  allocated: 'All safety guardrails passed and funds were earmarked to your goal.',
  goal_not_configured: 'No active automation goal is selected in your savings rules.',
  no_active_goal: 'The configured automation goal is not active.',
  goal_target_near: 'The allocation would exceed the remaining target on your automation goal.',
  outside_recent_window: 'Transaction is outside the 7-day window eligible for automatic round-ups.',
  daily_limit: 'Daily automated savings limit has been reached.',
  daily_savings_limit: 'Daily automated savings limit has been reached.',
  monthly_limit: 'Monthly automated savings limit has been reached.',
  monthly_savings_limit: 'Monthly automated savings limit has been reached.',
  opening_balance_missing: 'Set an opening balance so safety guardrails can verify available cash.',
  opening_balance_required: 'Set an opening balance so safety guardrails can verify available cash.',
  insufficient_available_cash: 'Available cash after essential bills and risk reserves is too low for this allocation.',
  goal_target_exceeded: 'Allocation would exceed the goal target.',
  goal_not_active: 'The configured automation goal is not active.',
  insufficient_history: 'At least 7 expense records in the preceding 30 days are needed to verify a low-spend streak.',
  not_qualified: 'Spending during the streak window exceeded half of your 30-day daily average.',
  weekly_contribution_disabled: 'Weekly contribution rule is currently disabled.',
});

function automationReasonMessage(code) {
  return AUTOMATION_REASON_MESSAGES[code] || `Automation evaluation: ${String(code || 'unknown').replace(/_/g, ' ')}.`;
}

async function captureSafetySnapshot(userId, timezone, rule) {
  if (mongoose.connection.readyState !== 1) return undefined;
  try {
    const today = localDateString(new Date(), timezone);
    const dayRange = dateRangeForLocalDay(today, timezone);
    const monthRange = monthRangeForTimezone(today.slice(0, 7), timezone);
    const [liquidity, dailyUsedPaise, monthlyUsedPaise] = await Promise.all([
      riskService.getLiquidity(userId, { horizonDays: 30 }),
      automatedNetAllocatedInRange(userId, dayRange.start, dayRange.endExclusive),
      automatedNetAllocatedInRange(userId, monthRange.start, monthRange.endExclusive),
    ]);
    return {
      actualCashPaise: liquidity.actualCash === null ? null : rupeesToPaise(liquidity.actualCash, { allowZero: true }),
      reservedSavingsPaise: rupeesToPaise(liquidity.reservedSavings || 0, { allowZero: true }),
      upcomingEssentialPaise: rupeesToPaise(liquidity.upcomingEssentialExpenses || 0, { allowZero: true }),
      maxSafePaise: liquidity.maxSafeMonthlyInvestment === null ? null : rupeesToPaise(liquidity.maxSafeMonthlyInvestment, { allowZero: true }),
      dailyUsedPaise,
      dailyLimitPaise: rule?.dailySavingsLimitPaise ?? 10000,
      monthlyUsedPaise,
      monthlyLimitPaise: rule?.monthlySavingsLimitPaise ?? 300000,
    };
  } catch {
    return undefined;
  }
}

async function recordAutomationLog(payload) {
  if (mongoose.connection.readyState !== 1) return;
  try {
    if (typeof SavingsAutomationLog?.create === 'function') {
      await SavingsAutomationLog.create(payload);
    }
  } catch {
    // Logging must never block savings or transaction flows.
  }
}

// Serialize balance-sensitive writes per user within this API process. MongoDB's unique indexes
// remain the final guard for duplicate idempotency keys and duplicate transaction round-ups.
async function withUserLock(userId, work) {
  const key = String(userId);
  const previous = mutationQueues.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  mutationQueues.set(key, current);
  await previous;
  try { return await work(); }
  finally {
    release();
    if (mutationQueues.get(key) === current) mutationQueues.delete(key);
  }
}

async function userContext(userId) {
  const profile = await Profile.findOne({ userId }).lean();
  return { profile, timezone: profile?.timezone || DEFAULT_TIMEZONE };
}

function goalDto(goal, savedPaise = 0) {
  const targetPaise = goal.targetAmountPaise;
  return {
    id: String(goal._id), name: goal.name,
    targetAmount: paiseToRupees(targetPaise),
    savedAmount: paiseToRupees(savedPaise),
    remainingAmount: paiseToRupees(Math.max(0, targetPaise - savedPaise)),
    ...(goal.deadline ? { deadline: new Date(goal.deadline).toISOString().slice(0, 10) } : {}),
    status: goal.status,
  };
}

function ruleDto(rule) {
  return {
    roundUpEnabled: rule?.roundUpEnabled ?? DEFAULT_RULES.roundUpEnabled,
    roundUpTo: (rule?.roundUpToPaise ?? 1000) / 100,
    lowSpendStreakEnabled: rule?.lowSpendStreakEnabled ?? DEFAULT_RULES.lowSpendStreakEnabled,
    streakDays: rule?.streakDays ?? DEFAULT_RULES.streakDays,
    dailySavingsLimit: paiseToRupees(rule?.dailySavingsLimitPaise ?? 10000),
    monthlySavingsLimit: paiseToRupees(rule?.monthlySavingsLimitPaise ?? 300000),
    weeklyContributionEnabled: rule?.weeklyContributionEnabled ?? DEFAULT_RULES.weeklyContributionEnabled,
    weeklyContributionAmount: paiseToRupees(rule?.weeklyContributionAmountPaise ?? 10000),
    automationGoalId: rule?.automationGoalId ? String(rule.automationGoalId) : null,
    lowSpendReward: paiseToRupees(rule?.lowSpendRewardPaise ?? 2000),
    lastEvaluatedAt: rule?.lastEvaluatedAt ? new Date(rule.lastEvaluatedAt).toISOString() : null,
    lastEvaluatedDate: rule?.lastEvaluatedDate || null,
    lastEvaluationStatus: rule?.lastEvaluationStatus || null,
  };
}

function entryDto(entry) {
  return {
    id: String(entry._id), goalId: String(entry.goalId), kind: entry.kind,
    amount: paiseToRupees(entry.amountPaise), source: entry.source,
    ...(entry.triggerTransactionId ? { transactionId: String(entry.triggerTransactionId) } : {}),
    ...(entry.reversedEntryId ? { reversedEntryId: String(entry.reversedEntryId) } : {}),
    createdAt: new Date(entry.createdAt).toISOString(), note: entry.note || '',
  };
}

async function balancesByGoal(userId, goalIds = undefined) {
  const match = { userId: new mongoose.Types.ObjectId(userId) };
  if (goalIds) match.goalId = { $in: goalIds.map((id) => new mongoose.Types.ObjectId(id)) };
  const rows = await SavingsEntry.aggregate([
    { $match: match },
    { $group: { _id: '$goalId', balancePaise: { $sum: { $cond: [{ $eq: ['$kind', 'allocation'] }, '$amountPaise', { $multiply: ['$amountPaise', -1] }] } } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), Math.max(0, row.balancePaise)]));
}

async function totalReserved(userId) {
  const rows = await SavingsEntry.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $group: { _id: null, balancePaise: { $sum: { $cond: [{ $eq: ['$kind', 'allocation'] }, '$amountPaise', { $multiply: ['$amountPaise', -1] }] } } } },
  ]);
  return Math.max(0, rows[0]?.balancePaise || 0);
}

async function getOverview(userId, requestedMonth) {
  let lowSpendCheck;
  try { lowSpendCheck = await runDailyLowSpendCheck(userId); }
  catch (_error) { lowSpendCheck = { status: 'unavailable' }; }
  const { profile, timezone } = await userContext(userId);
  const now = new Date();
  const month = requestedMonth || new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit' }).format(now);
  const { start, endExclusive } = monthRangeForTimezone(month, timezone);
  const [reservedPaise, actualCashPaise, goalsCount, monthly] = await Promise.all([
    totalReserved(userId),
    forecastService.getActualCash(userId, profile, timezone, now),
    SavingsGoal.countDocuments({ userId, status: { $ne: 'archived' } }),
    SavingsEntry.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), createdAt: { $gte: start, $lt: endExclusive } } },
      { $group: { _id: '$kind', totalPaise: { $sum: '$amountPaise' } } },
    ]),
  ]);
  const amounts = Object.fromEntries(monthly.map((row) => [row._id, row.totalPaise]));
  return {
    reservedSavings: paiseToRupees(reservedPaise),
    availableCash: actualCashPaise === null ? null : paiseToRupees(Math.max(0, actualCashPaise - reservedPaise)),
    goalsCount,
    monthlyAllocated: paiseToRupees(amounts.allocation || 0),
    monthlyReleased: paiseToRupees(amounts.release || 0),
    monthlyReversed: paiseToRupees(amounts.reversal || 0),
    lowSpendCheck,
  };
}

async function listGoals(userId, query) {
  const { page, limit, skip } = parsePagination(query);
  const [goals, total] = await Promise.all([
    SavingsGoal.find({ userId }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    SavingsGoal.countDocuments({ userId }),
  ]);
  const balances = await balancesByGoal(userId, goals.map((goal) => goal._id));
  return { items: goals.map((goal) => goalDto(goal, balances.get(String(goal._id)) || 0)), pagination: paginationMeta(page, limit, total) };
}

async function assertDeadline(userId, value) {
  if (!value) return undefined;
  const { timezone } = await userContext(userId);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (value < today) throw new HttpError(422, 'VALIDATION_ERROR', 'Goal deadline cannot be before today');
  return utcCalendarDate(value);
}

async function createGoal(userId, body) {
  const deadline = body.deadline ? await assertDeadline(userId, body.deadline) : undefined;
  const goal = await SavingsGoal.create({
    userId, name: body.name, targetAmountPaise: rupeesToPaise(body.targetAmount),
    ...(deadline ? { deadline } : {}), status: 'active',
  });
  return goalDto(goal, 0);
}

async function updateGoal(userId, id, body) {
  const goal = await SavingsGoal.findOne({ _id: id, userId });
  if (!goal) throw new HttpError(404, 'NOT_FOUND', 'Savings goal was not found');
  const savedPaise = (await balancesByGoal(userId, [goal._id])).get(String(goal._id)) || 0;
  const targetPaise = body.targetAmount === undefined ? goal.targetAmountPaise : rupeesToPaise(body.targetAmount);
  const status = body.status === undefined ? goal.status : body.status;
  if (targetPaise < savedPaise && status !== 'archived') {
    throw new HttpError(409, 'GOAL_TARGET_BELOW_SAVED', 'Goal target cannot be lower than its saved amount');
  }
  if (status === 'completed' && savedPaise < targetPaise) {
    throw new HttpError(409, 'GOAL_NOT_FUNDED', 'A goal can be completed only after reaching its target');
  }
  if (body.name !== undefined) goal.name = body.name;
  if (body.targetAmount !== undefined) goal.targetAmountPaise = targetPaise;
  if (body.deadline !== undefined) goal.deadline = body.deadline === null ? undefined : await assertDeadline(userId, body.deadline);
  if (body.status !== undefined) goal.status = status;
  await goal.save();
  return goalDto(goal, savedPaise);
}

async function deleteGoal(userId, id) {
  const goal = await SavingsGoal.findOne({ _id: id, userId });
  if (!goal) throw new HttpError(404, 'NOT_FOUND', 'Savings goal was not found');
  const savedPaise = (await balancesByGoal(userId, [goal._id])).get(String(goal._id)) || 0;
  if (savedPaise > 0) throw new HttpError(409, 'GOAL_HAS_BALANCE', 'Release the goal balance before deleting it');
  if (await SavingsRule.exists({ userId, automationGoalId: goal._id })) {
    throw new HttpError(409, 'GOAL_USED_BY_AUTOMATION', 'Change the automatic savings goal before deleting this goal');
  }
  await SavingsGoal.deleteOne({ _id: goal._id, userId });
  return { deleted: true };
}

async function getRules(userId) {
  return ruleDto(await SavingsRule.findOne({ userId }).lean());
}

async function putRules(userId, body) {
  const roundUpToPaise = rupeesToPaise(body.roundUpTo);
  if (!ROUND_UP_STEPS_PAISE.has(roundUpToPaise)) throw new HttpError(422, 'VALIDATION_ERROR', 'roundUpTo must be 1, 5, 10, 50, or 100 rupees');
  const dailySavingsLimitPaise = rupeesToPaise(body.dailySavingsLimit, { allowZero: true });
  const previous = await SavingsRule.findOne({ userId }).lean();
  const monthlySavingsLimitPaise = rupeesToPaise(
    body.monthlySavingsLimit ?? paiseToRupees(previous?.monthlySavingsLimitPaise ?? 300000),
    { allowZero: true },
  );
  const weeklyContributionEnabled = body.weeklyContributionEnabled ?? previous?.weeklyContributionEnabled ?? false;
  const weeklyContributionAmountPaise = rupeesToPaise(
    body.weeklyContributionAmount ?? paiseToRupees(previous?.weeklyContributionAmountPaise ?? 10000),
    { allowZero: true },
  );
  if (weeklyContributionEnabled && weeklyContributionAmountPaise <= 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Weekly contribution amount must be greater than zero');
  }
  const lowSpendRewardPaise = rupeesToPaise(body.lowSpendReward ?? 20);
  let automationGoalId = body.automationGoalId === undefined ? previous?.automationGoalId : body.automationGoalId;
  const anyAutomationEnabled = body.roundUpEnabled || body.lowSpendStreakEnabled || weeklyContributionEnabled;
  if (!automationGoalId && anyAutomationEnabled) {
    const defaultGoal = await SavingsGoal.findOne({ userId, status: 'active' }).sort({ createdAt: 1, _id: 1 }).select('_id').lean();
    automationGoalId = defaultGoal?._id;
  }
  if (anyAutomationEnabled && !automationGoalId) {
    throw new HttpError(422, 'SAVINGS_GOAL_REQUIRED', 'Create an active savings goal before enabling automatic savings rules');
  }
  if (automationGoalId && anyAutomationEnabled) {
    const goal = await SavingsGoal.findOne({ _id: automationGoalId, userId, status: 'active' }).select('_id').lean();
    if (!goal) throw new HttpError(422, 'SAVINGS_GOAL_REQUIRED', 'Choose an active savings goal for automatic allocations');
  }
  const rule = await SavingsRule.findOneAndUpdate(
    { userId },
    { $set: { roundUpEnabled: body.roundUpEnabled, roundUpToPaise, lowSpendStreakEnabled: body.lowSpendStreakEnabled, streakDays: body.streakDays, dailySavingsLimitPaise, monthlySavingsLimitPaise, weeklyContributionEnabled, weeklyContributionAmountPaise, lowSpendRewardPaise, ...(automationGoalId ? { automationGoalId } : {}) }, ...(automationGoalId ? {} : { $unset: { automationGoalId: 1 } }), $setOnInsert: { userId } },
    { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return ruleDto(rule);
}

async function automatedNetAllocatedInRange(userId, start, endExclusive) {
  const rows = await SavingsEntry.aggregate([
    {
      $match: {
        userId: new mongoose.Types.ObjectId(userId),
        createdAt: { $gte: start, $lt: endExclusive },
        $or: [
          { kind: 'allocation', source: { $ne: 'manual' } },
          { kind: 'reversal' },
        ],
      },
    },
    {
      $group: {
        _id: null,
        totalPaise: {
          $sum: {
            $cond: [{ $eq: ['$kind', 'allocation'] }, '$amountPaise', { $multiply: ['$amountPaise', -1] }],
          },
        },
      },
    },
  ]);
  return Math.max(0, rows[0]?.totalPaise || 0);
}

async function assertAutomatedDailyLimit(userId, timezone, amountPaise, rules) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const { start, endExclusive } = dateRangeForLocalDay(today, timezone);
  const usedPaise = await automatedNetAllocatedInRange(userId, start, endExclusive);
  const limitPaise = rules?.dailySavingsLimitPaise ?? 10000;
  if (amountPaise > Math.max(0, limitPaise - usedPaise)) {
    throw new HttpError(409, 'DAILY_SAVINGS_LIMIT', 'Allocation exceeds the configured daily savings limit');
  }
}

async function assertAutomatedMonthlyLimit(userId, timezone, amountPaise, rules) {
  const month = localDateString(new Date(), timezone).slice(0, 7);
  const { start, endExclusive } = monthRangeForTimezone(month, timezone);
  const usedPaise = await automatedNetAllocatedInRange(userId, start, endExclusive);
  const limitPaise = rules?.monthlySavingsLimitPaise ?? 300000;
  if (amountPaise > Math.max(0, limitPaise - usedPaise)) {
    throw new HttpError(409, 'MONTHLY_SAVINGS_LIMIT', 'Allocation exceeds the configured monthly savings limit');
  }
}

async function safelyAvailableForAutomationPaise(userId) {
  const liquidity = await riskService.getLiquidity(userId, { horizonDays: 30 });
  if (liquidity.actualCash === null || liquidity.maxSafeMonthlyInvestment === null) return null;
  return rupeesToPaise(liquidity.maxSafeMonthlyInvestment, { allowZero: true });
}

async function autoRoundUpForTransaction(userId, transaction) {
  if (transaction.type !== 'expense') return null;
  const rule = await SavingsRule.findOne({ userId }).lean();
  if (!rule?.roundUpEnabled) return null;
  const stepPaise = rule.roundUpToPaise;
  const amountPaise = (stepPaise - (transaction.amountPaise % stepPaise)) % stepPaise;
  if (!amountPaise) return { status: 'not_needed', amount: 0 };
  if (!rule.automationGoalId) {
    await recordAutomationLog({
      userId, ruleType: 'round_up', status: 'skipped', reasonCode: 'goal_not_configured',
      reasonMessage: automationReasonMessage('goal_not_configured'), attemptedAmountPaise: amountPaise,
      triggerTransactionId: transaction._id,
    });
    return { status: 'skipped', reason: 'goal_not_configured' };
  }
  return withUserLock(userId, async () => {
    const existingEntries = await SavingsEntry.find({ userId, triggerTransactionId: transaction._id })
      .select('_id kind source amountPaise reversedEntryId').lean();
    const reversedIds = new Set(
      existingEntries.filter((entry) => entry.kind === 'reversal' && entry.reversedEntryId).map((entry) => String(entry.reversedEntryId)),
    );
    const activeRoundUp = existingEntries.find(
      (entry) => entry.kind === 'allocation' && entry.source === 'round_up' && !reversedIds.has(String(entry._id)),
    );
    if (activeRoundUp) {
      return { status: 'already_allocated', amount: paiseToRupees(activeRoundUp.amountPaise) };
    }
    const roundUpRevision = existingEntries.filter((entry) => entry.kind === 'allocation' && entry.source === 'round_up').length;
    const { timezone } = await userContext(userId);
    const logRoundUp = async (status, reasonCode, extra = {}) => {
      const safetySnapshot = await captureSafetySnapshot(userId, timezone, rule);
      await recordAutomationLog({
        userId, ruleType: 'round_up', status, reasonCode,
        reasonMessage: automationReasonMessage(reasonCode),
        attemptedAmountPaise: amountPaise,
        allocatedAmountPaise: status === 'allowed' ? amountPaise : 0,
        goalId: rule.automationGoalId,
        triggerTransactionId: transaction._id,
        safetySnapshot,
        ...extra,
      });
    };
    const goal = await SavingsGoal.findOne({ _id: rule.automationGoalId, userId, status: 'active' });
    if (!goal) {
      await logRoundUp('skipped', 'no_active_goal');
      return { status: 'skipped', reason: 'no_active_goal' };
    }
    const currentSavedPaise = (await balancesByGoal(userId, [goal._id])).get(String(goal._id)) || 0;
    if (amountPaise > goal.targetAmountPaise - currentSavedPaise) {
      await logRoundUp('skipped', 'goal_target_near', { goalName: goal.name });
      return { status: 'skipped', reason: 'goal_target_near' };
    }
    const today = localDateString(new Date(), timezone);
    const transactionDay = localDateString(new Date(transaction.date), timezone);
    const earliestEligibleDay = expensesService.addDays(today, -7);
    if (transactionDay < earliestEligibleDay || transactionDay > today) {
      await logRoundUp('skipped', 'outside_recent_window', { goalName: goal.name });
      return { status: 'skipped', reason: 'outside_recent_window' };
    }
    try {
      await assertAutomatedDailyLimit(userId, timezone, amountPaise, rule);
      await assertAutomatedMonthlyLimit(userId, timezone, amountPaise, rule);
    } catch (err) {
      if (err.code === 'DAILY_SAVINGS_LIMIT') {
        await logRoundUp('skipped', 'daily_limit', { goalName: goal.name });
        return { status: 'skipped', reason: 'daily_limit' };
      }
      if (err.code === 'MONTHLY_SAVINGS_LIMIT') {
        await logRoundUp('skipped', 'monthly_limit', { goalName: goal.name });
        return { status: 'skipped', reason: 'monthly_limit' };
      }
      throw err;
    }
    const safelyAvailablePaise = await safelyAvailableForAutomationPaise(userId);
    if (safelyAvailablePaise === null) {
      await logRoundUp('skipped', 'opening_balance_missing', { goalName: goal.name });
      return { status: 'skipped', reason: 'opening_balance_missing' };
    }
    if (amountPaise > safelyAvailablePaise) {
      await logRoundUp('skipped', 'insufficient_available_cash', { goalName: goal.name });
      return { status: 'skipped', reason: 'insufficient_available_cash' };
    }
    let entry;
    try {
      entry = await SavingsEntry.create({
        userId, goalId: goal._id, kind: 'allocation', amountPaise, source: 'round_up',
        triggerTransactionId: transaction._id, roundUpRevision, note: 'Automatic expense round-up',
      });
    } catch (err) {
      if (err.code === 11000) return { status: 'already_allocated', amount: paiseToRupees(amountPaise) };
      throw err;
    }
    const nextSavedPaise = currentSavedPaise + amountPaise;
    if (nextSavedPaise >= goal.targetAmountPaise) { goal.status = 'completed'; await goal.save(); }
    await logRoundUp('allowed', 'allocated', { goalName: goal.name, entryId: entry._id });
    return { status: 'allocated', amount: paiseToRupees(amountPaise), goalName: goal.name, entryId: String(entry._id) };
  });
}

function shiftCalendarDate(dateText, days) {
  const [year, month, day] = dateText.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

function localDateString(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function weeklyContributionPeriod(dateText) {
  const weekday = new Date(`${dateText}T00:00:00.000Z`).getUTCDay();
  const weekStart = shiftCalendarDate(dateText, -((weekday + 6) % 7));
  return { weekStart, idempotencyKey: `auto-weekly-contribution:${weekStart}` };
}

async function assertLowSpendStreak(userId, timezone, streakDays) {
  const today = localDateString(new Date(), timezone);
  const streakStart = shiftCalendarDate(today, -streakDays);
  const baselineStart = shiftCalendarDate(streakStart, -30);
  const { start } = dateRangeForLocalDay(baselineStart, timezone);
  const { endExclusive } = dateRangeForLocalDay(today, timezone);
  const expenses = await Transaction.find({
    userId, type: 'expense', date: { $gte: start, $lt: endExclusive },
  }).select('date amountPaise').lean();
  const byDay = new Map();
  for (const item of expenses) {
    const day = localDateString(item.date, timezone);
    const value = byDay.get(day) || { total: 0, count: 0 };
    value.total += item.amountPaise;
    value.count += 1;
    byDay.set(day, value);
  }
  let baselineTotalPaise = 0;
  let baselineTransactionCount = 0;
  for (let offset = 30; offset > 0; offset -= 1) {
    const value = byDay.get(shiftCalendarDate(streakStart, -offset));
    if (value) { baselineTotalPaise += value.total; baselineTransactionCount += value.count; }
  }
  if (baselineTransactionCount < 7 || baselineTotalPaise <= 0) {
    throw new HttpError(409, 'LOW_SPEND_HISTORY_INSUFFICIENT', 'At least seven expense records in the 30-day baseline are required to verify a low-spend streak');
  }
  const averageDailyPaise = baselineTotalPaise / 30;
  for (let offset = 0; offset < streakDays; offset += 1) {
    const day = shiftCalendarDate(streakStart, offset);
    const spentPaise = byDay.get(day)?.total || 0;
    if (spentPaise > averageDailyPaise * 0.5) {
      throw new HttpError(409, 'LOW_SPEND_STREAK_NOT_MET', `Spending on ${day} exceeded half of the preceding 30-day daily average`);
    }
  }
}

async function runDailyLowSpendCheck(userId) {
  const rule = await SavingsRule.findOne({ userId }).lean();
  if (!rule?.lowSpendStreakEnabled) return { status: 'disabled' };
  const { timezone } = await userContext(userId);
  const today = localDateString(new Date(), timezone);
  const idempotencyKey = `auto-low-spend:${today}`;
  const rewardPaise = rule.lowSpendRewardPaise || 2000;
  const recordEvaluation = async (result) => {
    const evaluatedAt = new Date();
    await SavingsRule.updateOne({ _id: rule._id }, {
      $set: { lastEvaluatedAt: evaluatedAt, lastEvaluatedDate: today, lastEvaluationStatus: result.status },
    });
    if (['allocated', 'skipped', 'insufficient_history', 'not_qualified'].includes(result.status)) {
      const reasonCode = result.status === 'allocated' ? 'allocated' : (result.reason || result.status);
      const safetySnapshot = await captureSafetySnapshot(userId, timezone, rule);
      await recordAutomationLog({
        userId,
        ruleType: 'low_spend_streak',
        status: result.status === 'allocated' ? 'allowed' : 'skipped',
        reasonCode,
        reasonMessage: automationReasonMessage(reasonCode),
        attemptedAmountPaise: rewardPaise,
        allocatedAmountPaise: result.status === 'allocated' ? rewardPaise : 0,
        ...(rule.automationGoalId ? { goalId: rule.automationGoalId } : {}),
        ...(result.entryId ? { entryId: result.entryId } : {}),
        safetySnapshot,
      });
    }
    return { ...result, evaluatedAt: evaluatedAt.toISOString(), evaluatedDate: today };
  };
  if (rule.lastEvaluatedDate === today) {
    return {
      status: rule.lastEvaluationStatus === 'allocated' ? 'already_allocated' : (rule.lastEvaluationStatus || 'skipped'),
      evaluatedAt: rule.lastEvaluatedAt?.toISOString?.() || null,
      evaluatedDate: today,
    };
  }
  if (!rule.automationGoalId) return recordEvaluation({ status: 'skipped', reason: 'goal_not_configured' });
  const prior = await SavingsEntry.findOne({ userId, idempotencyKey }).lean();
  if (prior) return recordEvaluation({ status: 'already_allocated', amount: paiseToRupees(prior.amountPaise), entryId: String(prior._id) });
  try { await assertLowSpendStreak(userId, timezone, rule.streakDays); }
  catch (err) {
    if (err.code === 'LOW_SPEND_HISTORY_INSUFFICIENT') return recordEvaluation({ status: 'insufficient_history' });
    if (err.code === 'LOW_SPEND_STREAK_NOT_MET') return recordEvaluation({ status: 'not_qualified' });
    throw err;
  }
  try {
    const allocation = await createAllocation(userId, {
      goalId: String(rule.automationGoalId), amount: paiseToRupees(rule.lowSpendRewardPaise || 2000),
      source: 'low_spend_streak', idempotencyKey,
      note: `Automatic reward for ${rule.streakDays} completed low-spend days`,
    });
    return recordEvaluation({ status: 'allocated', amount: paiseToRupees(rule.lowSpendRewardPaise || 2000), entryId: allocation.entry.id });
  } catch (err) {
    if (['DAILY_SAVINGS_LIMIT', 'MONTHLY_SAVINGS_LIMIT', 'INSUFFICIENT_AVAILABLE_CASH', 'OPENING_BALANCE_REQUIRED', 'GOAL_TARGET_EXCEEDED', 'GOAL_NOT_ACTIVE'].includes(err.code)) {
      return recordEvaluation({ status: 'skipped', reason: err.code.toLowerCase() });
    }
    if (err.code === 'DUPLICATE_ALLOCATION') return recordEvaluation({ status: 'already_allocated' });
    throw err;
  }
}

async function runWeeklySavingsCheck(userId) {
  const rule = await SavingsRule.findOne({ userId }).lean();
  if (!rule?.weeklyContributionEnabled) return { status: 'disabled' };
  const { timezone } = await userContext(userId);
  const today = localDateString(new Date(), timezone);
  const { weekStart, idempotencyKey } = weeklyContributionPeriod(today);
  const prior = await SavingsEntry.findOne({ userId, idempotencyKey }).lean();
  if (prior) {
    if (prior.kind !== 'allocation' || prior.source !== 'weekly_contribution') {
      throw new HttpError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'Weekly contribution idempotency key is already used by another savings entry');
    }
    return {
      status: 'already_allocated',
      amount: paiseToRupees(prior.amountPaise),
      entryId: String(prior._id),
      weekStart,
    };
  }
  if (!rule.automationGoalId) {
    const safetySnapshot = await captureSafetySnapshot(userId, timezone, rule);
    await recordAutomationLog({
      userId, ruleType: 'weekly_contribution', status: 'skipped', reasonCode: 'goal_not_configured',
      reasonMessage: automationReasonMessage('goal_not_configured'),
      attemptedAmountPaise: rule.weeklyContributionAmountPaise || 0,
      safetySnapshot,
    });
    return { status: 'skipped', reason: 'goal_not_configured', weekStart };
  }
  try {
    const allocation = await createAllocation(userId, {
      goalId: String(rule.automationGoalId),
      amount: paiseToRupees(rule.weeklyContributionAmountPaise),
      source: 'weekly_contribution',
      idempotencyKey,
      note: `Weekly savings contribution for the week of ${weekStart}`,
    });
    const safetySnapshot = await captureSafetySnapshot(userId, timezone, rule);
    await recordAutomationLog({
      userId, ruleType: 'weekly_contribution', status: 'allowed', reasonCode: 'allocated',
      reasonMessage: automationReasonMessage('allocated'),
      attemptedAmountPaise: rule.weeklyContributionAmountPaise,
      allocatedAmountPaise: rule.weeklyContributionAmountPaise,
      goalId: rule.automationGoalId,
      goalName: allocation.goal?.name,
      entryId: allocation.entry.id,
      safetySnapshot,
    });
    return {
      status: 'allocated',
      amount: paiseToRupees(rule.weeklyContributionAmountPaise),
      entryId: allocation.entry.id,
      weekStart,
    };
  } catch (err) {
    if (err.code === 'DUPLICATE_ALLOCATION') {
      const existing = await SavingsEntry.findOne({ userId, idempotencyKey }).lean();
      if (existing && (existing.kind !== 'allocation' || existing.source !== 'weekly_contribution')) {
        throw new HttpError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'Weekly contribution idempotency key is already used by another savings entry');
      }
      return { status: 'already_allocated', weekStart };
    }
    if (['DAILY_SAVINGS_LIMIT', 'MONTHLY_SAVINGS_LIMIT', 'INSUFFICIENT_AVAILABLE_CASH', 'OPENING_BALANCE_REQUIRED', 'GOAL_TARGET_EXCEEDED', 'GOAL_NOT_ACTIVE', 'WEEKLY_CONTRIBUTION_DISABLED'].includes(err.code)) {
      const reasonCode = err.code.toLowerCase();
      const safetySnapshot = await captureSafetySnapshot(userId, timezone, rule);
      await recordAutomationLog({
        userId, ruleType: 'weekly_contribution', status: 'skipped', reasonCode,
        reasonMessage: automationReasonMessage(reasonCode),
        attemptedAmountPaise: rule.weeklyContributionAmountPaise,
        goalId: rule.automationGoalId,
        safetySnapshot,
      });
      return { status: 'skipped', reason: reasonCode, weekStart };
    }
    throw err;
  }
}

async function runScheduledLowSpendChecks() {
  const rules = await SavingsRule.find({
    $or: [{ lowSpendStreakEnabled: true }, { weeklyContributionEnabled: true }],
  }).select('userId lowSpendStreakEnabled weeklyContributionEnabled').lean();
  const results = [];
  for (const rule of rules) {
    try {
      const result = {};
      if (rule.lowSpendStreakEnabled) result.lowSpendStreak = await runDailyLowSpendCheck(rule.userId);
      if (rule.weeklyContributionEnabled) result.weeklyContribution = await runWeeklySavingsCheck(rule.userId);
      results.push({ userId: String(rule.userId), result });
    } catch (error) {
      console.error(`Scheduled savings check failed for ${rule.userId}: ${error.message}`);
      results.push({ userId: String(rule.userId), error });
    }
  }
  return results;
}

async function createAllocation(userId, body) {
  return withUserLock(userId, async () => {
    const goal = await SavingsGoal.findOne({ _id: body.goalId, userId });
    if (!goal) throw new HttpError(404, 'NOT_FOUND', 'Savings goal was not found');
    if (goal.status !== 'active') throw new HttpError(409, 'GOAL_NOT_ACTIVE', 'Allocations can only be added to active goals');
    const amountPaise = rupeesToPaise(body.amount);
    const currentSavedPaise = (await balancesByGoal(userId, [goal._id])).get(String(goal._id)) || 0;
    if (amountPaise > goal.targetAmountPaise - currentSavedPaise) {
      throw new HttpError(409, 'GOAL_TARGET_EXCEEDED', 'Allocation would exceed the goal target');
    }
    const rule = await SavingsRule.findOne({ userId }).lean();
    let transaction;
    if (body.source === 'round_up') {
      if (!rule?.roundUpEnabled) throw new HttpError(409, 'ROUND_UP_DISABLED', 'Enable the round-up rule before creating a round-up allocation');
      transaction = await Transaction.findOne({ _id: body.transactionId, userId });
      if (!transaction) throw new HttpError(404, 'NOT_FOUND', 'Transaction was not found');
      if (transaction.type !== 'expense') throw new HttpError(422, 'VALIDATION_ERROR', 'Round-ups can only be linked to expense transactions');
      const step = rule.roundUpToPaise;
      const expectedRoundUpPaise = (step - (transaction.amountPaise % step)) % step;
      if (expectedRoundUpPaise === 0 || amountPaise !== expectedRoundUpPaise) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'Round-up amount must equal the amount needed to reach the next configured step');
      }
    } else if (body.source === 'low_spend_streak') {
      if (!rule?.lowSpendStreakEnabled) throw new HttpError(409, 'LOW_SPEND_STREAK_DISABLED', 'Enable the low-spend streak rule before allocating this reward');
    } else if (body.source === 'weekly_contribution') {
      if (!rule?.weeklyContributionEnabled) throw new HttpError(409, 'WEEKLY_CONTRIBUTION_DISABLED', 'Enable weekly contributions before creating a weekly allocation');
      if (amountPaise !== rule.weeklyContributionAmountPaise) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'Weekly contribution amount must match the configured rule');
      }
      const { timezone } = await userContext(userId);
      const { idempotencyKey } = weeklyContributionPeriod(localDateString(new Date(), timezone));
      if (body.idempotencyKey !== idempotencyKey) {
        throw new HttpError(409, 'WEEKLY_CONTRIBUTION_NOT_DUE', 'Weekly contributions can only be recorded for the current local week');
      }
    }
    const { profile, timezone } = await userContext(userId);
    if (body.source === 'low_spend_streak') await assertLowSpendStreak(userId, timezone, rule.streakDays);
    const reservedPaise = await totalReserved(userId);
    if (body.source !== 'manual') {
      await assertAutomatedDailyLimit(userId, timezone, amountPaise, rule || { dailySavingsLimitPaise: 10000 });
      await assertAutomatedMonthlyLimit(userId, timezone, amountPaise, rule || { monthlySavingsLimitPaise: 300000 });
      const safelyAvailablePaise = await safelyAvailableForAutomationPaise(userId);
      if (safelyAvailablePaise === null) {
        throw new HttpError(409, 'OPENING_BALANCE_REQUIRED', 'Set an opening balance before enabling automatic savings allocations');
      }
      if (amountPaise > safelyAvailablePaise) {
        throw new HttpError(409, 'INSUFFICIENT_AVAILABLE_CASH', 'Available cash after essential expenses and risk reserves is insufficient for this savings allocation');
      }
    } else {
      const actualCashPaise = await forecastService.getActualCash(userId, profile, timezone);
      if (actualCashPaise !== null && amountPaise > Math.max(0, actualCashPaise - reservedPaise)) {
        throw new HttpError(409, 'INSUFFICIENT_AVAILABLE_CASH', 'Available cash is insufficient for this savings allocation');
      }
    }
    let roundUpRevision;
    if (transaction) {
      const existingEntries = await SavingsEntry.find({ userId, triggerTransactionId: transaction._id })
        .select('_id kind source reversedEntryId').lean();
      const reversedIds = new Set(
        existingEntries.filter((e) => e.kind === 'reversal' && e.reversedEntryId).map((e) => String(e.reversedEntryId)),
      );
      const activeRoundUp = existingEntries.find(
        (e) => e.kind === 'allocation' && e.source === 'round_up' && !reversedIds.has(String(e._id)),
      );
      if (activeRoundUp) throw new HttpError(409, 'DUPLICATE_ALLOCATION', 'This savings allocation has already been recorded');
      roundUpRevision = existingEntries.filter((e) => e.kind === 'allocation' && e.source === 'round_up').length;
    }
    const entryData = {
      userId, goalId: goal._id, kind: 'allocation', amountPaise,
      source: body.source,
      ...(transaction ? { triggerTransactionId: transaction._id, roundUpRevision } : {}),
      ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}),
      note: body.note || '',
    };
    let entry;
    try { entry = await SavingsEntry.create(entryData); }
    catch (err) {
      if (err.code === 11000) throw new HttpError(409, 'DUPLICATE_ALLOCATION', 'This savings allocation has already been recorded');
      throw err;
    }
    const newSavedPaise = currentSavedPaise + amountPaise;
    if (newSavedPaise >= goal.targetAmountPaise) {
      goal.status = 'completed';
      await goal.save();
    }
    return { entry: entryDto(entry), reservedSavings: paiseToRupees(reservedPaise + amountPaise), goal: goalDto(goal, newSavedPaise) };
  });
}

async function releaseSavings(userId, body) {
  return withUserLock(userId, async () => {
    const goal = await SavingsGoal.findOne({ _id: body.goalId, userId });
    if (!goal) throw new HttpError(404, 'NOT_FOUND', 'Savings goal was not found');
    const amountPaise = rupeesToPaise(body.amount);
    const currentSavedPaise = (await balancesByGoal(userId, [goal._id])).get(String(goal._id)) || 0;
    if (amountPaise > currentSavedPaise) throw new HttpError(409, 'INSUFFICIENT_SAVINGS_BALANCE', 'Release amount exceeds the goal balance');
    const reservedPaise = await totalReserved(userId);
    let entry;
    try {
      entry = await SavingsEntry.create({ userId, goalId: goal._id, kind: 'release', amountPaise, source: 'release', ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}), note: body.note || '' });
    } catch (err) {
      if (err.code === 11000) throw new HttpError(409, 'DUPLICATE_SAVINGS_ENTRY', 'This savings release has already been recorded');
      throw err;
    }
    const newSavedPaise = currentSavedPaise - amountPaise;
    if (goal.status === 'completed' && newSavedPaise < goal.targetAmountPaise) { goal.status = 'active'; await goal.save(); }
    return { entry: entryDto(entry), reservedSavings: paiseToRupees(reservedPaise - amountPaise), goal: goalDto(goal, newSavedPaise) };
  });
}

async function listEntries(userId, query) {
  const { page, limit, skip } = parsePagination(query);
  const { timezone } = await userContext(userId);
  const filter = { userId };
  if (query.goalId) filter.goalId = query.goalId;
  if (query.kind) filter.kind = query.kind;
  if (query.source) filter.source = query.source;
  if (query.from || query.to) {
    filter.createdAt = {
      ...(query.from ? { $gte: dateRangeForLocalDay(query.from, timezone).start } : {}),
      ...(query.to ? { $lt: dateRangeForLocalDay(query.to, timezone).endExclusive } : {}),
    };
  }
  const [entries, total] = await Promise.all([
    SavingsEntry.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    SavingsEntry.countDocuments(filter),
  ]);
  return { items: entries.map(entryDto), pagination: paginationMeta(page, limit, total) };
}

async function getEntry(userId, id) {
  const entry = await SavingsEntry.findOne({ _id: id, userId }).lean();
  if (!entry) throw new HttpError(404, 'NOT_FOUND', 'Savings entry was not found');
  return entryDto(entry);
}

async function reverseSavingsForTransaction(userId, transactionId, reason = 'Source transaction changed') {
  return withUserLock(userId, async () => {
    const entries = await SavingsEntry.find({ userId, triggerTransactionId: transactionId }).sort({ createdAt: 1, _id: 1 }).lean();
    const reversedIds = new Set(
      entries.filter((entry) => entry.kind === 'reversal' && entry.reversedEntryId).map((entry) => String(entry.reversedEntryId)),
    );
    const pendingReversals = entries.filter((entry) => entry.kind === 'allocation' && !reversedIds.has(String(entry._id)));
    if (!pendingReversals.length) return [];
    const reversals = [];
    for (const allocation of pendingReversals) {
      let reversal;
      try {
        reversal = await SavingsEntry.create({
          userId,
          goalId: allocation.goalId,
          kind: 'reversal',
          amountPaise: allocation.amountPaise,
          source: 'reversal',
          triggerTransactionId: transactionId,
          reversedEntryId: allocation._id,
          note: reason,
        });
      } catch (err) {
        if (err.code === 11000) continue;
        throw err;
      }
      const goal = await SavingsGoal.findOne({ _id: allocation.goalId, userId });
      if (goal && goal.status === 'completed') {
        const savedPaise = (await balancesByGoal(userId, [goal._id])).get(String(goal._id)) || 0;
        if (savedPaise < goal.targetAmountPaise) {
          goal.status = 'active';
          await goal.save();
        }
      }
      reversals.push(entryDto(reversal));
    }
    return reversals;
  });
}

function evaluateRuleReadiness({
  enabled,
  sampleAmountPaise,
  hasActiveGoal,
  goalRemainingPaise,
  dailyRemainingPaise,
  monthlyRemainingPaise,
  maxSafePaise,
}) {
  if (!enabled) {
    return { status: 'disabled', blockerCode: null, blockerMessage: 'Rule is paused.' };
  }
  if (!hasActiveGoal) {
    return { status: 'blocked', blockerCode: 'no_active_goal', blockerMessage: automationReasonMessage('no_active_goal') };
  }
  if (maxSafePaise === null) {
    return { status: 'blocked', blockerCode: 'opening_balance_missing', blockerMessage: automationReasonMessage('opening_balance_missing') };
  }
  if (sampleAmountPaise > goalRemainingPaise) {
    return { status: 'blocked', blockerCode: 'goal_target_near', blockerMessage: automationReasonMessage('goal_target_near') };
  }
  if (sampleAmountPaise > dailyRemainingPaise) {
    return { status: 'blocked', blockerCode: 'daily_limit', blockerMessage: automationReasonMessage('daily_limit') };
  }
  if (sampleAmountPaise > monthlyRemainingPaise) {
    return { status: 'blocked', blockerCode: 'monthly_limit', blockerMessage: automationReasonMessage('monthly_limit') };
  }
  if (sampleAmountPaise > maxSafePaise) {
    return { status: 'blocked', blockerCode: 'insufficient_available_cash', blockerMessage: automationReasonMessage('insufficient_available_cash') };
  }
  return { status: 'ready', blockerCode: null, blockerMessage: 'All safety checks currently pass.' };
}

function automationLogDto(log) {
  return {
    id: String(log._id),
    ruleType: log.ruleType,
    status: log.status,
    reasonCode: log.reasonCode,
    reasonMessage: log.reasonMessage,
    attemptedAmount: paiseToRupees(log.attemptedAmountPaise || 0),
    allocatedAmount: paiseToRupees(log.allocatedAmountPaise || 0),
    ...(log.goalId ? { goalId: String(log.goalId) } : {}),
    ...(log.goalName ? { goalName: log.goalName } : {}),
    ...(log.triggerTransactionId ? { transactionId: String(log.triggerTransactionId) } : {}),
    ...(log.entryId ? { entryId: String(log.entryId) } : {}),
    safetySnapshot: log.safetySnapshot ? {
      actualCash: log.safetySnapshot.actualCashPaise === null ? null : paiseToRupees(log.safetySnapshot.actualCashPaise),
      reservedSavings: paiseToRupees(log.safetySnapshot.reservedSavingsPaise || 0),
      upcomingEssentialExpenses: paiseToRupees(log.safetySnapshot.upcomingEssentialPaise || 0),
      maxSafeForAutomation: log.safetySnapshot.maxSafePaise === null ? null : paiseToRupees(log.safetySnapshot.maxSafePaise),
      dailyUsed: paiseToRupees(log.safetySnapshot.dailyUsedPaise || 0),
      dailyLimit: paiseToRupees(log.safetySnapshot.dailyLimitPaise || 0),
      monthlyUsed: paiseToRupees(log.safetySnapshot.monthlyUsedPaise || 0),
      monthlyLimit: paiseToRupees(log.safetySnapshot.monthlyLimitPaise || 0),
    } : null,
    evaluatedAt: new Date(log.evaluatedAt).toISOString(),
  };
}

async function getAutomationSafetyDashboard(userId, query = {}) {
  const { timezone } = await userContext(userId);
  const today = localDateString(new Date(), timezone);
  const dayRange = dateRangeForLocalDay(today, timezone);
  const monthRange = monthRangeForTimezone(today.slice(0, 7), timezone);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
  const filter = { userId };
  if (query.status) filter.status = query.status;
  if (query.ruleType) filter.ruleType = query.ruleType;

  const [rule, liquidity, dailyUsedPaise, monthlyUsedPaise, logs, allowedCount, skippedCount] = await Promise.all([
    SavingsRule.findOne({ userId }).lean(),
    riskService.getLiquidity(userId, { horizonDays: 30 }),
    automatedNetAllocatedInRange(userId, dayRange.start, dayRange.endExclusive),
    automatedNetAllocatedInRange(userId, monthRange.start, monthRange.endExclusive),
    SavingsAutomationLog.find(filter).sort({ evaluatedAt: -1, _id: -1 }).limit(limit).lean(),
    SavingsAutomationLog.countDocuments({ userId, status: 'allowed' }),
    SavingsAutomationLog.countDocuments({ userId, status: 'skipped' }),
  ]);

  const dailyLimitPaise = rule?.dailySavingsLimitPaise ?? 10000;
  const monthlyLimitPaise = rule?.monthlySavingsLimitPaise ?? 300000;
  const dailyRemainingPaise = Math.max(0, dailyLimitPaise - dailyUsedPaise);
  const monthlyRemainingPaise = Math.max(0, monthlyLimitPaise - monthlyUsedPaise);
  const maxSafePaise = liquidity.maxSafeMonthlyInvestment === null
    ? null
    : rupeesToPaise(liquidity.maxSafeMonthlyInvestment, { allowZero: true });

  let activeGoal = null;
  let goalRemainingPaise = 0;
  if (rule?.automationGoalId) {
    const goal = await SavingsGoal.findOne({ _id: rule.automationGoalId, userId, status: 'active' }).lean();
    if (goal) {
      const savedPaise = (await balancesByGoal(userId, [goal._id])).get(String(goal._id)) || 0;
      goalRemainingPaise = Math.max(0, goal.targetAmountPaise - savedPaise);
      activeGoal = goalDto(goal, savedPaise);
    }
  }

  const common = {
    hasActiveGoal: Boolean(activeGoal),
    goalRemainingPaise,
    dailyRemainingPaise,
    monthlyRemainingPaise,
    maxSafePaise,
  };

  const ruleReadiness = {
    roundUp: evaluateRuleReadiness({
      ...common,
      enabled: Boolean(rule?.roundUpEnabled),
      sampleAmountPaise: 100,
    }),
    lowSpendStreak: evaluateRuleReadiness({
      ...common,
      enabled: Boolean(rule?.lowSpendStreakEnabled),
      sampleAmountPaise: rule?.lowSpendRewardPaise ?? 2000,
    }),
    weeklyContribution: evaluateRuleReadiness({
      ...common,
      enabled: Boolean(rule?.weeklyContributionEnabled),
      sampleAmountPaise: rule?.weeklyContributionAmountPaise ?? 10000,
    }),
  };

  return {
    asOf: new Date().toISOString(),
    guardrails: {
      actualCash: liquidity.actualCash,
      reservedSavings: liquidity.reservedSavings,
      upcomingEssentialExpenses: liquidity.upcomingEssentialExpenses,
      requiredLiquidityReserve: liquidity.requiredLiquidityReserve,
      maxSafeForAutomation: liquidity.maxSafeMonthlyInvestment,
      dailyLimit: paiseToRupees(dailyLimitPaise),
      dailyUsed: paiseToRupees(dailyUsedPaise),
      dailyRemaining: paiseToRupees(dailyRemainingPaise),
      monthlyLimit: paiseToRupees(monthlyLimitPaise),
      monthlyUsed: paiseToRupees(monthlyUsedPaise),
      monthlyRemaining: paiseToRupees(monthlyRemainingPaise),
    },
    activeGoal,
    ruleReadiness,
    summary: {
      allowedCount,
      skippedCount,
      totalEvaluated: allowedCount + skippedCount,
    },
    logs: logs.map(automationLogDto),
  };
}

module.exports = {
  getOverview, listGoals, createGoal, updateGoal, deleteGoal,
  getRules, putRules, createAllocation, releaseSavings, listEntries, getEntry,
  autoRoundUpForTransaction, reverseSavingsForTransaction, runDailyLowSpendCheck, runWeeklySavingsCheck,
  runScheduledLowSpendChecks,
  weeklyContributionPeriod,
  getAutomationSafetyDashboard,
  evaluateRuleReadiness,
  automationReasonMessage,
  // Used by tests and future rule-trigger workflows.
  DEFAULT_RULES,
};
