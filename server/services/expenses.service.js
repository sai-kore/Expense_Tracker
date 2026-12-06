const Profile = require('../models/Profile');
const { DEFAULT_TIMEZONE } = require('../utils/date');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { paiseToRupees } = require('../utils/money');
const { HttpError } = require('../utils/errors');

const DAY_MS = 24 * 60 * 60 * 1000;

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
    for (const expense of profile.fixedExpenses) {
      if (essentialOnly && !expense.isEssential) continue;
      const day = Math.min(expense.dueDay, lastDay);
      const dueDate = `${year}-${month}-${String(day).padStart(2, '0')}`;
      if (dueDate < from || dueDate > to) continue;
      results.push({
        sourcePlanId: String(expense._id), name: expense.name, category: expense.category,
        amount: paiseToRupees(expense.amountPaise), dueDate, isEssential: expense.isEssential, status: 'planned',
        _amountPaise: expense.amountPaise,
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
  if (!profile) return { items: [], pagination: paginationMeta(page, limit, 0), from, to };
  const all = occurrences(profile, from, to, query.essentialOnly === true);
  const items = all.slice(skip, skip + limit).map(({ _amountPaise, ...item }) => item);
  return { items, pagination: paginationMeta(page, limit, all.length), from, to };
}

async function sumUpcomingEssential(profile, from, to) {
  if (!profile) return 0;
  if (from > to) return 0;
  const [startYear, startMonth] = from.split('-').map(Number);
  const [endYear, endMonth] = to.split('-').map(Number);
  const firstSerial = startYear * 12 + startMonth - 1;
  const lastSerial = endYear * 12 + endMonth - 1;
  const monthCount = lastSerial - firstSerial + 1;
  if (monthCount <= 0) return 0;
  let total = 0;
  for (const expense of profile.fixedExpenses) {
    if (!expense.isEssential) continue;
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

module.exports = { listUpcoming, sumUpcomingEssential, localDateString, addDays, daysBetweenInclusive, occurrences };
