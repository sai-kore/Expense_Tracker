const Profile = require('../models/Profile');
const BillOccurrence = require('../models/BillOccurrence');
const Transaction = require('../models/Transaction');
const { DEFAULT_TIMEZONE } = require('../utils/date');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { paiseToRupees } = require('../utils/money');
const { HttpError } = require('../utils/errors');

const DAY_MS = 24 * 60 * 60 * 1000;

function monthSerial(month) {
  const [year, number] = month.split('-').map(Number);
  return year * 12 + number - 1;
}

function monthFromSerial(serial) {
  return `${Math.floor(serial / 12)}-${String((serial % 12) + 1).padStart(2, '0')}`;
}

function recurrenceInterval(expense) {
  return expense.recurrence === 'quarterly' ? 3 : expense.recurrence === 'yearly' ? 12 : 1;
}

function isDueInMonth(expense, month) {
  const monthNumber = Number(month.slice(5, 7));
  if (expense.recurrence === 'yearly') return monthNumber === expense.dueMonth;
  if (expense.recurrence === 'quarterly') return (monthNumber - expense.dueMonth + 12) % 3 === 0;
  return true;
}

function occurrenceAmountPaise(expense) {
  const amount = expense.amountPaise * recurrenceInterval(expense);
  if (!Number.isSafeInteger(amount)) throw new HttpError(422, 'VALIDATION_ERROR', 'Recurring expense total exceeds the supported range');
  return amount;
}

function billDueDate(expense, month) {
  const [year, number] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return `${month}-${String(Math.min(expense.dueDay, lastDay)).padStart(2, '0')}`;
}

async function ensureBillOccurrences(userId, profile, from, to) {
  const activeExpenses = profile?.fixedExpenses?.filter((expense) => expense.isActive !== false) || [];
  if (!activeExpenses.length || from > to) return;
  const first = monthSerial(from.slice(0, 7));
  const last = monthSerial(to.slice(0, 7));
  const existing = await BillOccurrence.find({
    userId,
    fixedExpenseId: { $in: activeExpenses.map((expense) => expense._id) },
    month: { $gte: monthFromSerial(first), $lte: monthFromSerial(last) },
  }).lean();
  const byKey = new Map(existing.map((item) => [`${item.fixedExpenseId}:${item.month}`, item]));
  const writes = [];
  for (let serial = first; serial <= last; serial += 1) {
    const month = monthFromSerial(serial);
    for (const expense of activeExpenses) {
      const key = `${expense._id}:${month}`;
      const found = byKey.get(key);
      if (!isDueInMonth(expense, month)) {
        if (found?.status === 'planned') writes.push(BillOccurrence.deleteOne({ _id: found._id, status: 'planned' }));
        continue;
      }
      if (found?.status === 'paid') continue;
      const fields = {
        dueDate: billDueDate(expense, month),
        name: expense.name,
        category: expense.category,
        amountPaise: occurrenceAmountPaise(expense),
        isEssential: expense.isEssential,
      };
      if (found) {
        writes.push(BillOccurrence.updateOne({ _id: found._id, status: 'planned' }, { $set: fields }));
      } else {
        writes.push(BillOccurrence.updateOne(
          { userId, fixedExpenseId: expense._id, month },
          { $setOnInsert: { userId, fixedExpenseId: expense._id, month, status: 'planned', ...fields } },
          { upsert: true },
        ));
      }
    }
  }
  const results = await Promise.allSettled(writes);
  const duplicate = results.find((result) => result.status === 'rejected' && result.reason?.code !== 11000);
  if (duplicate) throw duplicate.reason;
}

function localDateString(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(dateString, amount) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function daysBetweenInclusive(from, to) {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

function occurrences(profile, from, to, essentialOnly) {
  const results = [];
  const [startYear, startMonth] = from.split('-').map(Number);
  const [endYear, endMonth] = to.split('-').map(Number);
  for (let serial = startYear * 12 + startMonth - 1; serial <= endYear * 12 + endMonth - 1; serial += 1) {
    const year = Math.floor(serial / 12);
    const monthIndex = serial % 12;
    const month = String(monthIndex + 1).padStart(2, '0');
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    for (const expense of profile.fixedExpenses.filter((item) => item.isActive !== false)) {
      if (essentialOnly && !expense.isEssential) continue;
      if (!isDueInMonth(expense, monthFromSerial(serial))) continue;
      const day = Math.min(expense.dueDay, lastDay);
      const dueDate = `${year}-${month}-${String(day).padStart(2, '0')}`;
      if (dueDate < from || dueDate > to) continue;
      results.push({
        sourcePlanId: String(expense._id), name: expense.name, category: expense.category,
        amount: paiseToRupees(occurrenceAmountPaise(expense)), dueDate, isEssential: expense.isEssential, status: 'planned',
        _amountPaise: occurrenceAmountPaise(expense),
      });
    }
  }
  return results.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
}

async function listUpcoming(userId, query = {}) {
  const profile = await Profile.findOne({ userId });
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const today = localDateString(new Date(), timezone);
  const from = query.from || today;
  const to = query.to || addDays(from, 30);
  if (daysBetweenInclusive(from, to) > 90) throw new HttpError(422, 'VALIDATION_ERROR', 'Upcoming expense range cannot exceed 90 days');
  const { page, limit, skip } = parsePagination(query);
  if (!profile || !profile.fixedExpenses?.some((expense) => expense.isActive !== false)) return { items: [], pagination: paginationMeta(page, limit, 0), from, to };
  const monthStart = today.slice(0, 7) + '-01';
  const visibleFrom = from <= today && today <= to && from > monthStart ? monthStart : from;
  await ensureBillOccurrences(userId, profile, visibleFrom, to);
  const filter = {
    userId, dueDate: { $gte: visibleFrom, $lte: to },
    fixedExpenseId: { $in: profile.fixedExpenses.filter((expense) => expense.isActive !== false).map((expense) => expense._id) },
  };
  if (query.essentialOnly === true) filter.isEssential = true;
  const all = await BillOccurrence.find(filter).sort({ dueDate: 1, name: 1, _id: 1 }).lean();
  const items = all.slice(skip, skip + limit).map((item) => ({
    occurrenceId: String(item._id),
    sourcePlanId: String(item.fixedExpenseId),
    name: item.name,
    category: item.category,
    amount: paiseToRupees(item.amountPaise),
    dueDate: item.dueDate,
    isEssential: item.isEssential,
    status: item.status,
    isOverdue: item.status === 'planned' && item.dueDate < today,
    ...(item.transactionId ? { transactionId: String(item.transactionId) } : {}),
  }));
  return { items, pagination: paginationMeta(page, limit, all.length), from, to };
}

async function sumUpcomingEssential(profile, from, to, essentialOnly = true) {
  if (!profile || !profile.fixedExpenses?.some((expense) => expense.isActive !== false)) return 0;
  if (from > to) return 0;
  if (profile.userId) {
    const monthStart = `${from.slice(0, 7)}-01`;
    await ensureBillOccurrences(profile.userId, profile, monthStart, to);
    const outstanding = await BillOccurrence.find({
      userId: profile.userId,
      fixedExpenseId: { $in: profile.fixedExpenses.filter((expense) => expense.isActive !== false).map((expense) => expense._id) },
      dueDate: { $gte: monthStart, $lte: to },
      ...(essentialOnly ? { isEssential: true } : {}),
      status: 'planned',
    }).select('amountPaise').lean();
    return outstanding.reduce((total, item) => total + item.amountPaise, 0);
  }
  const [startYear, startMonth] = from.split('-').map(Number);
  const [endYear, endMonth] = to.split('-').map(Number);
  const firstSerial = startYear * 12 + startMonth - 1;
  const lastSerial = endYear * 12 + endMonth - 1;
  const monthCount = lastSerial - firstSerial + 1;
  if (monthCount <= 0) return 0;
  let total = 0;
  for (const expense of profile.fixedExpenses) {
    if (essentialOnly && !expense.isEssential) continue;
    const monthDay = (serial) => {
      const year = Math.floor(serial / 12);
      const monthIndex = serial % 12;
      const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
      return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(Math.min(expense.dueDay, lastDay)).padStart(2, '0')}`;
    };
    if (firstSerial === lastSerial) {
      const date = monthDay(firstSerial);
      if (date >= from && date <= to) total += expense.amountPaise;
      continue;
    }
    let count = monthCount;
    if (monthDay(firstSerial) < from) count -= 1;
    if (monthDay(lastSerial) > to) count -= 1;
    total += Math.max(0, count) * expense.amountPaise;
  }
  if (!Number.isSafeInteger(total)) throw new HttpError(422, 'VALIDATION_ERROR', 'Forecast expense total exceeds the supported range');
  return total;
}

async function sumUpcomingPlanned(profile, from, to) {
  return sumUpcomingEssential(profile, from, to, false);
}

async function updateBillOccurrence(userId, id, body) {
  const occurrence = await BillOccurrence.findOne({ _id: id, userId });
  if (!occurrence) throw new HttpError(404, 'NOT_FOUND', 'Bill occurrence was not found');
  let transactionId;
  if (body.status === 'paid' && body.transactionId) {
    const transaction = await Transaction.findOne({ _id: body.transactionId, userId }).select('_id type').lean();
    if (!transaction) throw new HttpError(404, 'NOT_FOUND', 'Linked transaction was not found');
    if (transaction.type !== 'expense') throw new HttpError(422, 'VALIDATION_ERROR', 'A bill can only link to an expense transaction');
    transactionId = transaction._id;
  }
  occurrence.status = body.status;
  occurrence.transactionId = transactionId;
  occurrence.paidAt = body.status === 'paid' ? new Date() : undefined;
  await occurrence.save();
  return {
    occurrenceId: String(occurrence._id),
    sourcePlanId: String(occurrence.fixedExpenseId),
    name: occurrence.name,
    amount: paiseToRupees(occurrence.amountPaise),
    dueDate: occurrence.dueDate,
    status: occurrence.status,
    ...(occurrence.transactionId ? { transactionId: String(occurrence.transactionId) } : {}),
  };
}

module.exports = { listUpcoming, sumUpcomingEssential, sumUpcomingPlanned, updateBillOccurrence, ensureBillOccurrences, localDateString, addDays, daysBetweenInclusive, occurrences, recurrenceInterval, isDueInMonth };
