const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

export function formatINR(value, nullLabel = 'Set opening balance') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return nullLabel;
  }
  return inrFormatter.format(Number(value));
}

export function formatDate(isoOrDate) {
  if (!isoOrDate) return '—';
  const dateOnly = typeof isoOrDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate);
  const [year, month, day] = dateOnly ? isoOrDate.split('-').map(Number) : [];
  const d = dateOnly ? new Date(year, month - 1, day) : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  if (dateOnly && (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day)) {
    return String(isoOrDate);
  }
  return d.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function currentMonthYYYYMM() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function todayYYYYMMDD() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function mapValidationDetails(details = []) {
  const map = {};
  for (const item of details) {
    if (!item?.field) continue;
    const key = item.field.replace(/^(body|query|params)\./, '');
    map[key] = item.message;
  }
  return map;
}
