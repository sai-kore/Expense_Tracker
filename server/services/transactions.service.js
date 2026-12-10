const Transaction = require('../models/Transaction');
const Profile = require('../models/Profile');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { DEFAULT_TIMEZONE, calendarDateInTimezone, dateRangeForLocalDay, monthRangeForTimezone } = require('../utils/date');
const { transactionDedupKey } = require('../utils/fingerprint');
const { paginationMeta } = require('../utils/pagination');
const { HttpError } = require('../utils/errors');
const { suggestCategory } = require('./categoryClassifier.service');

async function getTimezone(userId) {
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  return profile?.timezone || DEFAULT_TIMEZONE;
}

function eventDate(value, timezone) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { date: dateRangeForLocalDay(value, timezone).start, hasPurchaseTime: false };
  const result = new Date(value);
  if (!Number.isFinite(result.getTime())) throw new HttpError(422, 'VALIDATION_ERROR', 'Transaction date is invalid');
  return { date: result, hasPurchaseTime: true };
}

function transactionDto(doc, timezone = DEFAULT_TIMEZONE) {
  const item = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(item._id), description: item.description, amount: paiseToRupees(item.amountPaise),
    type: item.type, category: item.category, date: calendarDateInTimezone(item.date, timezone),
    purchaseTimeAvailable: Boolean(item.hasPurchaseTime),
    source: item.source, categorySource: item.categorySource || 'user', createdAt: new Date(item.createdAt).toISOString(),
    ...(item.spendingIntent ? { spendingIntent: item.spendingIntent } : {}),
    ...(item.notes ? { notes: item.notes } : {}),
    ...(item.reference ? { reference: item.reference } : {}),
  };
}

async function createTransaction(userId, body) {
  const timezone = await getTimezone(userId);
  const suggestion = body.category ? null : suggestCategory(body.description);
  const category = body.category || (suggestion?.confidence >= 0.5 ? suggestion.category : null) || 'other';
  const amountPaise = rupeesToPaise(body.amount);
  const dateInfo = eventDate(body.date, timezone);
  const calendarDate = calendarDateInTimezone(dateInfo.date, timezone);
  const doc = await Transaction.create({
    userId,
    description: body.description,
    amountPaise,
    type: body.type,
    category,
    categorySource: body.category ? 'user' : 'auto',
    ...(body.spendingIntent ? { spendingIntent: body.spendingIntent } : {}),
    ...dateInfo,
    notes: body.notes || '',
    source: 'manual',
    dedupKey: transactionDedupKey({ calendarDate, amountPaise, type: body.type, description: body.description }),
  });
  const dto = transactionDto(doc, timezone);
  try {
    const automaticSavings = await require('./savings.service').autoRoundUpForTransaction(userId, doc);
    return automaticSavings ? { ...dto, automaticSavings } : dto;
  } catch (_error) {
    // A failed optional automation must never lose an already-saved transaction or invite a duplicate retry.
    return { ...dto, automaticSavings: { status: 'unavailable' } };
  }
}

async function listTransactions(userId, query) {
  const timezone = await getTimezone(userId);
  const filter = { userId };
  if (query.type) filter.type = query.type;
  if (query.category) filter.category = { $regex: `^${query.category.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' };
  if (query.month) {
    const range = monthRangeForTimezone(query.month, timezone);
    filter.date = { $gte: range.start, $lt: range.endExclusive };
  } else if (query.from || query.to) {
    const dateRange = {};
    if (query.from) dateRange.$gte = dateRangeForLocalDay(query.from, timezone).start;
    if (query.to) dateRange.$lt = dateRangeForLocalDay(query.to, timezone).endExclusive;
    filter.date = dateRange;
  }
  const page = query.page;
  const limit = query.limit;
  const sort = query.sort === 'oldest' ? { date: 1, _id: 1 } : { date: -1, _id: -1 };
  const [docs, total] = await Promise.all([
    Transaction.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Transaction.countDocuments(filter),
  ]);
  return { items: docs.map((doc) => transactionDto(doc, timezone)), pagination: paginationMeta(page, limit, total) };
}

async function getTransaction(userId, id) {
  const timezone = await getTimezone(userId);
  const doc = await Transaction.findOne({ _id: id, userId }).lean();
  if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Transaction was not found');
  return transactionDto(doc, timezone);
}

async function updateTransaction(userId, id, body) {
  const timezone = await getTimezone(userId);
  const doc = await Transaction.findOne({ _id: id, userId });
  if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Transaction was not found');
  const previousAmountPaise = doc.amountPaise;
  const previousType = doc.type;
  const previousDateMs = doc.date.getTime();
  if (body.description !== undefined) doc.description = body.description;
  if (body.amount !== undefined) doc.amountPaise = rupeesToPaise(body.amount);
  if (body.type !== undefined) doc.type = body.type;
  if (body.category !== undefined) { doc.category = body.category; doc.categorySource = 'user'; }
  if (body.spendingIntent !== undefined) doc.spendingIntent = body.spendingIntent || undefined;
  if (body.notes !== undefined) doc.notes = body.notes;
  if (body.date !== undefined) Object.assign(doc, eventDate(body.date, timezone));
  await doc.save();
  const dto = transactionDto(doc, timezone);
  const financialFieldChanged = doc.amountPaise !== previousAmountPaise
    || doc.type !== previousType
    || doc.date.getTime() !== previousDateMs;
  if (!financialFieldChanged) return dto;
  try {
    const savingsService = require('./savings.service');
    const reversedSavings = await savingsService.reverseSavingsForTransaction(userId, doc._id, 'Source transaction updated');
    const automaticSavings = await savingsService.autoRoundUpForTransaction(userId, doc);
    return {
      ...dto,
      ...(reversedSavings.length ? { reversedSavings } : {}),
      ...(automaticSavings ? { automaticSavings } : {}),
    };
  } catch (_error) {
    return { ...dto, automaticSavings: { status: 'unavailable' } };
  }
}

async function deleteTransaction(userId, id) {
  const doc = await Transaction.findOne({ _id: id, userId });
  if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Transaction was not found');
  const savingsService = require('./savings.service');
  const reversedSavings = await savingsService.reverseSavingsForTransaction(userId, doc._id, 'Source transaction deleted');
  await Transaction.deleteOne({ _id: doc._id, userId });
  return { deleted: true, ...(reversedSavings.length ? { reversedSavings } : {}) };
}

module.exports = { createTransaction, listTransactions, getTransaction, updateTransaction, deleteTransaction, transactionDto, eventDate };
