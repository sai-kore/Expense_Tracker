const BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1').replace(/\/+$/, '');
import { handleDemoRequest } from './demoApi.js';

export class ApiError extends Error {
  constructor(message, code = 'NETWORK_ERROR', details = null, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details || [];
    this.status = status;
  }
}

let unauthorizedHandler = null;
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

function queryString(params = {}) {
  if (typeof params === 'string') return params ? `?${params.replace(/^\?/, '')}` : '';
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  const value = query.toString();
  return value ? `?${value}` : '';
}

async function requestEnvelope(path, options = {}) {
  if (typeof window !== 'undefined' && window.sessionStorage.getItem('smartfin_demo_user')) {
    return handleDemoRequest(path, options);
  }
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined && !isForm && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...options,
      credentials: 'include',
      headers,
      body: isForm || typeof options.body === 'string' || options.body === undefined
        ? options.body
        : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError('Unable to connect to Smart FinTech. Check that the API is running and allows this frontend origin.');
  }
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    const error = payload?.error || {};
    const apiError = new ApiError(
      error.message || `Request failed with status ${response.status}`,
      error.code || (response.status === 401 ? 'UNAUTHENTICATED' : 'HTTP_ERROR'),
      error.details,
      response.status,
    );
    if (response.status === 401) unauthorizedHandler?.(apiError);
    throw apiError;
  }
  return payload;
}

async function request(path, options) {
  const payload = await requestEnvelope(path, options);
  return payload?.data ?? payload;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });
const transactionsPath = (params) => `/transactions${queryString(params)}`;

export const api = {
  // Session and profile
  me: () => request('/auth/me', { skipAuthRedirect: true }),
  login: (body) => request('/auth/login', json('POST', body)),
  register: (body) => request('/auth/register', json('POST', body)),
  logout: () => request('/auth/logout', json('POST', {})),
  profile: () => request('/profile'),
  saveProfile: (body) => request('/profile', { method: 'PUT', body }),

  // Transactions, category suggestions, and CSV review/import
  transactions: (params = '') => request(transactionsPath(params)),
  addTransaction: (body) => request('/transactions', { method: 'POST', body }),
  updateTransaction: (id, body) => request(`/transactions/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteTransaction: (id) => request(`/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  suggestCategory: (description) => request('/transactions/category-suggestion', json('POST', { description })),
  previewCsv: (file, options = {}) => {
    const opts = typeof options === 'string' ? { dateFormat: options } : (options || {});
    const body = new FormData();
    body.append('file', file);
    if (opts.dateFormat) body.append('dateFormat', opts.dateFormat);
    if (opts.delimiter) body.append('delimiter', opts.delimiter);
    if (opts.mapping && Object.keys(opts.mapping).length > 0) body.append('mapping', JSON.stringify(opts.mapping));
    return request('/transactions/import/preview', { method: 'POST', body });
  },
  extractDocument: (file) => {
    const body = new FormData();
    body.append('file', file);
    return request('/transactions/import/extract', { method: 'POST', body });
  },
  confirmImport: (payload) => request('/transactions/import/confirm', json('POST', payload)),
  importCsv: (file, categories = {}, dateFormat) => {
    const body = new FormData(); body.append('file', file);
    body.append('categories', JSON.stringify(categories));
    if (dateFormat) body.append('dateFormat', dateFormat);
    return request('/transactions/import', { method: 'POST', body });
  },

  // Budgets and analytics
  budgets: (params = {}) => request(`/budgets${queryString(typeof params === 'string' ? { month: params } : params)}`),
  addBudget: (body) => request('/budgets', { method: 'POST', body }),
  updateBudget: (id, body) => request(`/budgets/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteBudget: (id) => request(`/budgets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  summary: (month) => request(`/analytics/summary${queryString(typeof month === 'string' ? { month } : month)}`),
  breakdown: (month) => request(`/analytics/spending-breakdown${queryString(typeof month === 'string' ? { month } : month)}`),
  trends: (params = {}) => request(`/analytics/trends${queryString(params)}`),
  forecast: (month) => request(`/analytics/forecast${queryString(month ? { month } : {})}`),
  cashFlowTimeline: (month) => request(`/analytics/cash-flow-timeline${queryString(month ? { month } : {})}`),
  spendingInsights: (month) => request(`/analytics/insights${queryString(month ? { month } : {})}`),
  anomalies: (params = {}) => request(`/analytics/anomalies${queryString(params)}`),
  anomalyFeedback: (transactionId, feedback) => request(
    `/analytics/anomalies/${encodeURIComponent(transactionId)}/feedback`,
    { method: 'PATCH', body: { feedback } },
  ),
  impulse: (params = {}) => request(`/analytics/impulse${queryString(params)}`),
  spendingIntent: (month) => request(`/analytics/spending-intent${queryString(month ? { month } : {})}`),
  upcoming: (params = {}) => request(`/expenses/upcoming${queryString(params)}`),
  updateBillOccurrence: (id, body) => request(`/expenses/occurrences/${encodeURIComponent(id)}`, { method: 'PATCH', body }),

  // Virtual savings
  savings: (params = {}) => request(`/savings${queryString(typeof params === 'string' ? { month: params } : params)}`),
  goals: (params = {}) => request(`/savings/goals${queryString(params)}`),
  addGoal: (body) => request('/savings/goals', { method: 'POST', body }),
  updateGoal: (id, body) => request(`/savings/goals/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteGoal: (id) => request(`/savings/goals/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  rules: () => request('/savings/rules'),
  setRules: (body) => request('/savings/rules', { method: 'PUT', body }),
  checkStreak: () => request('/savings/streak-check', json('POST', {})),
  allocate: (body) => request('/savings/allocations', { method: 'POST', body }),
  releaseSavings: (body) => request('/savings/releases', { method: 'POST', body }),
  savingsEntries: (params = {}) => request(`/savings/entries${queryString(params)}`),
  automationSafety: (params = {}) => request(`/savings/automation-safety${queryString(params)}`),

  // Investment education and manually entered holdings
  options: () => request('/investment-options'),
  simulate: (body) => request('/investment-simulations', { method: 'POST', body }),
  compareSimulations: (body) => request('/investment-simulations/compare', { method: 'POST', body }),
  simulations: (params = {}) => request(`/investment-simulations${queryString(params)}`),
  deleteSimulation: (id) => request(`/investment-simulations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  holdings: async (params = {}) => {
    const payload = await requestEnvelope(`/investment-holdings${queryString(params)}`);
    if (Array.isArray(payload)) {
      const total = payload.reduce((sum, item) => sum + Number(item.currentValue || 0), 0);
      const volatile = payload.reduce((sum, item) => sum + (['equity', 'gold'].includes(item.assetType) ? Number(item.currentValue || 0) : 0), 0);
      const limit = 50;
      const percent = total ? Number((volatile / total * 100).toFixed(1)) : 0;
      return { items: payload, exposure: { totalValue: total, volatileExposurePercent: percent, guardrailLimitPercent: limit, overexposed: percent > limit } };
    }
    return { items: payload?.data || [], pagination: payload?.pagination, exposure: payload?.meta?.exposure || null };
  },
  addHolding: (body) => request('/investment-holdings', { method: 'POST', body }),
  updateHolding: (id, body) => request(`/investment-holdings/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteHolding: (id) => request(`/investment-holdings/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Risk, health, alerts, and what-if
  health: () => request('/financial-health'),
  healthHistory: (months = 6) => request(`/financial-health/history${queryString({ months })}`),
  liquidity: () => request('/risk/liquidity'),
  alerts: (params = {}) => request(`/alerts${queryString(params)}`),
  readAlert: (id) => request(`/alerts/${encodeURIComponent(id)}/read`, json('PATCH', {})),
  dismissAlert: (id) => request(`/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  whatIf: (body) => request('/what-if', { method: 'POST', body }),
  resetDemo: () => request('/demo/reset', { method: 'POST' }),
};
