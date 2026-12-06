const mongoose = require('mongoose');
const Budget = require('../models/Budget');
const Profile = require('../models/Profile');
const Transaction = require('../models/Transaction');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { monthRangeForTimezone, DEFAULT_TIMEZONE } = require('../utils/date');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { HttpError } = require('../utils/errors');

async function userTimezone(userId) {
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  return profile?.timezone || DEFAULT_TIMEZONE;
}

async function spendingByCategory(userId, month, timezone) {
  const { start, endExclusive } = monthRangeForTimezone(month, timezone);
  const rows = await Transaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), type: 'expense', date: { $gte: start, $lt: endExclusive } } },
    { $group: { _id: { $toLower: '$category' }, totalPaise: { $sum: '$amountPaise' } } },
  ]);
  return new Map(rows.map((row) => [row._id, row.totalPaise]));
}

function toBudgetDto(budget, spendPaise = 0) {
  return {
    id: String(budget._id),
    category: budget.category,
    month: budget.month,
    limit: paiseToRupees(budget.limitPaise),
    actualSpend: paiseToRupees(spendPaise),
    remaining: paiseToRupees(budget.limitPaise - spendPaise),
    percentUsed: Number(((spendPaise / budget.limitPaise) * 100).toFixed(2)),
  };
}

async function listBudgets(userId, query) {
  const timezone = await userTimezone(userId);
  const now = new Date();
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit' }).format(now);
  const month = query.month || local;
  const { page, limit, skip } = parsePagination(query);
  const [budgets, total, spends] = await Promise.all([
    Budget.find({ userId, month }).sort({ category: 1, _id: 1 }).skip(skip).limit(limit),
    Budget.countDocuments({ userId, month }),
    spendingByCategory(userId, month, timezone),
  ]);
  return { items: budgets.map((item) => toBudgetDto(item, spends.get(item.category.toLowerCase()) || 0)), pagination: paginationMeta(page, limit, total) };
}

async function createBudget(userId, body) {
  let budget;
  try {
    budget = await Budget.create({ userId, category: body.category, limitPaise: rupeesToPaise(body.limit), month: body.month });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'BUDGET_EXISTS', 'A budget already exists for this category and month');
    throw err;
  }
  const timezone = await userTimezone(userId);
  const spends = await spendingByCategory(userId, body.month, timezone);
  return toBudgetDto(budget, spends.get(budget.category.toLowerCase()) || 0);
}

async function updateBudget(userId, id, body) {
  const budget = await Budget.findOne({ _id: id, userId });
  if (!budget) throw new HttpError(404, 'NOT_FOUND', 'Budget was not found');
  if (body.category !== undefined) budget.category = body.category;
  if (body.limit !== undefined) budget.limitPaise = rupeesToPaise(body.limit);
  if (body.month !== undefined) budget.month = body.month;
  try { await budget.save(); }
  catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'BUDGET_EXISTS', 'A budget already exists for this category and month');
    throw err;
  }
  const timezone = await userTimezone(userId);
  const spends = await spendingByCategory(userId, budget.month, timezone);
  return toBudgetDto(budget, spends.get(budget.category.toLowerCase()) || 0);
}

async function deleteBudget(userId, id) {
  const result = await Budget.deleteOne({ _id: id, userId });
  if (!result.deletedCount) throw new HttpError(404, 'NOT_FOUND', 'Budget was not found');
  return { deleted: true };
}

module.exports = { listBudgets, createBudget, updateBudget, deleteBudget, toBudgetDto };
