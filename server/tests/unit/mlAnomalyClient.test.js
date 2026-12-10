const client = require('../../services/mlAnomalyClient.service');

describe('local ML anomaly client', () => {
  const originalUrl = process.env.ML_SERVICE_URL;
  const originalTimeout = process.env.ML_SERVICE_TIMEOUT_MS;

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.ML_SERVICE_URL;
    else process.env.ML_SERVICE_URL = originalUrl;
    if (originalTimeout === undefined) delete process.env.ML_SERVICE_TIMEOUT_MS;
    else process.env.ML_SERVICE_TIMEOUT_MS = originalTimeout;
  });

  test.each(['https://example.com', 'http://192.168.1.5:8001'])('rejects non-loopback ML URL %s', (url) => {
    process.env.ML_SERVICE_URL = url;
    expect(client.getServiceConfig().baseUrl).toBe('');
  });

  test('accepts loopback service and caps request timeout', () => {
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:8001';
    process.env.ML_SERVICE_TIMEOUT_MS = '9000';
    expect(client.getServiceConfig()).toEqual({ baseUrl: 'http://127.0.0.1:8001', timeoutMs: 3000 });
  });

  test('sends only date, amount, category, type and model timestamp', () => {
    const transaction = client.toServiceTransaction({
      _id: 'abc', date: new Date('2026-12-08T12:00:00.000Z'), amountPaise: 1250,
      category: 'food', type: 'expense', description: 'Private note', notes: 'not shared',
    }, 'UTC', true);
    expect(transaction).toEqual({
      transaction_id: 'abc', date: '2026-12-08', timestamp: '2026-12-08T12:00:00',
      amount_rupees: 12.5, category: 'food', type: 'expense',
    });
  });

  test('uses original event timestamp when hasPurchaseTime is true even if createdAt is on the same local day', () => {
    const transaction = client.toServiceTransaction({
      _id: 'tx-time',
      date: new Date('2026-12-08T16:15:30.250Z'), // 21:45:30.250 in Asia/Kolkata
      createdAt: new Date('2026-12-08T04:00:00.000Z'), // 09:30:00.000 in Asia/Kolkata (same local day)
      hasPurchaseTime: true,
      amountPaise: 4500,
      category: 'food',
      type: 'expense',
    }, 'Asia/Kolkata', true);
    expect(transaction).toEqual({
      transaction_id: 'tx-time',
      date: '2026-12-08',
      timestamp: '2026-12-08T21:45:30.250',
      amount_rupees: 45,
      category: 'food',
      type: 'expense',
    });
  });

  test('uses consistent 12:00:00 local-time convention for date-only transactions regardless of createdAt', () => {
    const transaction = client.toServiceTransaction({
      _id: 'tx-date-only',
      date: new Date('2026-12-07T18:30:00.000Z'), // 2026-12-08 00:00:00 in Asia/Kolkata
      createdAt: new Date('2026-12-08T10:20:30.000Z'), // same local day 2026-12-08
      hasPurchaseTime: false,
      amountPaise: 4500,
      category: 'food',
      type: 'expense',
    }, 'Asia/Kolkata', true);
    expect(transaction).toEqual({
      transaction_id: 'tx-date-only',
      date: '2026-12-08',
      timestamp: '2026-12-08T12:00:00',
      amount_rupees: 45,
      category: 'food',
      type: 'expense',
    });
  });

  test('forecast sends only expenses before the as-of day from the trailing 90 days', async () => {
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:8001';
    const previousFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ predicted_daily_discretionary_rupees: 12, method: 'random_forest', model_eligible: true }),
    });
    const history = [
      { date: new Date('2026-09-01T12:00:00Z'), amountPaise: 1000, category: 'food', type: 'expense', description: 'private' },
      { date: new Date('2026-12-07T12:00:00Z'), amountPaise: 2000, category: 'food', type: 'expense' },
      { date: new Date('2026-12-08T12:00:00Z'), amountPaise: 3000, category: 'food', type: 'expense' },
      { date: new Date('2026-12-07T12:00:00Z'), amountPaise: 500000, category: 'allowance', type: 'income' },
    ];
    try {
      const result = await client.predictDailySpend(history, '2026-12-08', 'UTC');
      expect(result.status).toBe('available');
      const payload = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(payload.history.map((row) => row.date)).toEqual(['2026-12-07']);
      expect(payload.history[0]).not.toHaveProperty('description');
      expect(payload.as_of).toBe('2026-12-08');
    } finally {
      global.fetch = previousFetch;
    }
  });
});
