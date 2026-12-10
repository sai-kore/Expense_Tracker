export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

function dateParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(({type, value}) => [type, value]));
}

export function currentCalendarDate(timeZone = DEFAULT_TIMEZONE, date = new Date()) {
  const parts = dateParts(date, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function currentCalendarMonth(timeZone = DEFAULT_TIMEZONE, date = new Date()) {
  return currentCalendarDate(timeZone, date).slice(0, 7);
}

export function shiftCalendarMonth(value, offset) {
  const [year, month] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function calendarDate(value, timeZone = DEFAULT_TIMEZONE) {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? currentCalendarDate(timeZone, date) : '';
}

export function formatCalendarDate(value, timeZone = DEFAULT_TIMEZONE, locale = 'en-IN', options = {}) {
  const dateValue = calendarDate(value, timeZone);
  if (!dateValue) return '—';
  return new Date(`${dateValue}T00:00:00.000Z`).toLocaleDateString(locale, {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  });
}
