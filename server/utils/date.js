const DEFAULT_TIMEZONE = 'Asia/Kolkata';

function assertTimezone(timezone = DEFAULT_TIMEZONE) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date(0));
    return timezone;
  } catch {
    throw new RangeError(`Invalid IANA timezone: ${timezone}`);
  }
}

function parseCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError('Date must use YYYY-MM-DD format');
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new RangeError('Date is not a valid calendar date');
  return { year, month, day };
}

function partsAt(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map(({ type, value }) => [type, Number(value)]));
}

function localMidnightToUtc({ year, month, day }, timezone) {
  assertTimezone(timezone);
  const target = Date.UTC(year, month - 1, day);
  let guess = target;
  for (let i = 0; i < 4; i += 1) {
    const p = partsAt(new Date(guess), timezone);
    const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const correction = target - represented;
    guess += correction;
    if (correction === 0) break;
  }
  return new Date(guess);
}

function dateRangeForLocalDay(value, timezone = DEFAULT_TIMEZONE) {
  const day = parseCalendarDate(value);
  const start = localMidnightToUtc(day, timezone);
  const nextDay = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
  const endExclusive = localMidnightToUtc({ year: nextDay.getUTCFullYear(), month: nextDay.getUTCMonth() + 1, day: nextDay.getUTCDate() }, timezone);
  return { start, endExclusive };
}

function calendarDateInTimezone(value, timezone = DEFAULT_TIMEZONE) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('Date must be valid');
  const { year, month, day } = partsAt(date, timezone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthRangeForTimezone(monthValue, timezone = DEFAULT_TIMEZONE) {
  if (typeof monthValue !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthValue)) throw new TypeError('Month must use YYYY-MM format');
  const [year, month] = monthValue.split('-').map(Number);
  const start = localMidnightToUtc({ year, month, day: 1 }, timezone);
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const endExclusive = localMidnightToUtc({ year: nextMonth.getUTCFullYear(), month: nextMonth.getUTCMonth() + 1, day: 1 }, timezone);
  return { start, endExclusive };
}

function utcCalendarDate(value) {
  parseCalendarDate(value);
  return new Date(`${value}T00:00:00.000Z`);
}

module.exports = { DEFAULT_TIMEZONE, assertTimezone, parseCalendarDate, dateRangeForLocalDay, calendarDateInTimezone, monthRangeForTimezone, utcCalendarDate };
