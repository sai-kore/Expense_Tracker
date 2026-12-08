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
