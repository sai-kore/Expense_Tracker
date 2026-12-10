const expensesService = require('./expenses.service');

const DAY_MS = 24 * 60 * 60 * 1000;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function getServiceConfig() {
  const rawUrl = String(process.env.ML_SERVICE_URL || '').trim();
  if (!rawUrl) return { baseUrl: '', timeoutMs: 500 };
  let parsed;
  try { parsed = new URL(rawUrl); } catch (_error) { return { baseUrl: '', timeoutMs: 500 }; }
  // Transaction data may only go to a loopback service, never a configurable remote host.
  if (!['http:', 'https:'].includes(parsed.protocol) || !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { baseUrl: '', timeoutMs: 500 };
  }
  const configuredTimeout = Number(process.env.ML_SERVICE_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout >= 50
    ? Math.min(configuredTimeout, 3000)
    : 500;
  return { baseUrl: parsed.toString().replace(/\/$/, ''), timeoutMs };
}

function isConfigured() {
  return Boolean(getServiceConfig().baseUrl);
}

function toServiceTransaction(transaction, timezone, includeId = false) {
  const date = expensesService.localDateString(new Date(transaction.date), timezone);
  let timestamp = `${date}T12:00:00`;
  if (transaction.createdAt) {
    const createdAt = new Date(transaction.createdAt);
    if (Number.isFinite(createdAt.getTime()) && expensesService.localDateString(createdAt, timezone) === date) {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }).formatToParts(createdAt);
      const clock = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
      timestamp = `${date}T${clock.hour}:${clock.minute}:${clock.second}.${String(createdAt.getMilliseconds()).padStart(3, '0')}`;
    }
  }
  return {
    ...(includeId ? { transaction_id: String(transaction._id) } : {}),
    date,
    timestamp,
    amount_rupees: transaction.amountPaise / 100,
    category: transaction.category,
    type: transaction.type,
  };
}

async function predictAnomalies(history, candidates, timezone) {
  const { baseUrl, timeoutMs } = getServiceConfig();
  if (!baseUrl || !candidates.length) return { status: 'disabled', predictions: [] };
  if (candidates.length > 200) return { status: 'unavailable', predictions: [] };
  const serializedHistory = history.map((transaction) => toServiceTransaction(transaction, timezone));
  const cases = candidates.map((transaction) => {
    const candidate = toServiceTransaction(transaction, timezone, true);
    const windowStart = new Date(`${candidate.date}T00:00:00.000Z`);
    windowStart.setUTCDate(windowStart.getUTCDate() - 90);
    const fromDate = windowStart.toISOString().slice(0, 10);
    const priorHistory = serializedHistory.filter((row) => row.date >= fromDate && row.timestamp < candidate.timestamp);
    return { history: priorHistory, candidate };
  });
  if (cases.some((item) => item.history.length > 5000)) return { status: 'unavailable', predictions: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/v1/anomalies/batch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ cases }),
    });
    if (!response.ok) return { status: 'unavailable', predictions: [] };
    const body = await response.json();
    if (!Array.isArray(body.predictions)) return { status: 'unavailable', predictions: [] };
    return { status: 'available', predictions: body.predictions };
  } catch (_error) {
    // Analytics remains available with the existing Node rule baseline.
    return { status: 'unavailable', predictions: [] };
  } finally {
    clearTimeout(timer);
  }
}

async function predictDailySpend(history, asOf, timezone) {
  const { baseUrl, timeoutMs } = getServiceConfig();
  if (!baseUrl) return { status: 'disabled', prediction: null };
  const cutoff = new Date(`${asOf}T00:00:00.000Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 90);
  const fromDate = cutoff.toISOString().slice(0, 10);
  const serializedHistory = history.map((transaction) => toServiceTransaction(transaction, timezone))
    .filter((row) => row.type === 'expense' && row.date >= fromDate && row.date < asOf);
  if (serializedHistory.length > 5000) return { status: 'unavailable', prediction: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/v1/forecast/daily-spend`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ history: serializedHistory, as_of: asOf }),
    });
    if (!response.ok) return { status: 'unavailable', prediction: null };
    const prediction = await response.json();
    if (!Number.isFinite(prediction.predicted_daily_discretionary_rupees)
      || prediction.predicted_daily_discretionary_rupees < 0) {
      return { status: 'unavailable', prediction: null };
    }
    return { status: 'available', prediction };
  } catch (_error) {
    return { status: 'unavailable', prediction: null };
  } finally {
    clearTimeout(timer);
  }
}

function historyStart(targetStart) {
  return new Date(targetStart.getTime() - 90 * DAY_MS);
}

module.exports = { getServiceConfig, isConfigured, toServiceTransaction, predictAnomalies, predictDailySpend, historyStart };
