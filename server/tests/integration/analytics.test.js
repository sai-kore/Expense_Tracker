const {
  connectTestDatabase, clearTestDatabase, closeTestDatabase,
  currentMonth, shiftMonth, authenticatedAgent,
} = require('./helpers');
const Transaction = require('../../models/Transaction');
const Profile = require('../../models/Profile');
const BillOccurrence = require('../../models/BillOccurrence');

beforeAll(connectTestDatabase);
afterAll(closeTestDatabase);
beforeEach(clearTestDatabase);

function eventDate(month, day = 5) {
  return new Date(`${month}-${String(day).padStart(2, '0')}T12:00:00.000Z`);
}

describe('analytics, forecast, anomalies, and upcoming expenses', () => {
  test('keeps actual income separate from planned income and returns monthly breakdown and trends', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    const month = currentMonth();
    await agent.put('/api/v1/profile').send({ monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0, savingsTarget: 0, timezone: 'Asia/Kolkata', riskTolerance: 'low', fixedExpenses: [] }).expect(200);
    await agent.post('/api/v1/transactions').send({ description: 'Cash received', amount: 500, type: 'income', category: 'allowance', date: `${month}-02` }).expect(201);
    await agent.post('/api/v1/transactions').send({ description: 'Lunch', amount: 100, type: 'expense', category: 'food', date: `${month}-03` }).expect(201);

    const summary = await agent.get(`/api/v1/analytics/summary?month=${month}`).expect(200);
    expect(summary.body.data).toMatchObject({ actualIncome: 500, actualExpenses: 100, actualCashBalance: null, availableCash: null, expectedRemainingIncome: 9500 });
    expect(summary.body.data.dataQuality).toContain('opening_balance_missing');

    const breakdown = await agent.get(`/api/v1/analytics/spending-breakdown?month=${month}`).expect(200);
    expect(breakdown.body.data).toEqual([{ category: 'food', amount: 100, percentage: 100 }]);

    const from = shiftMonth(month, -2);
    const trends = await agent.get(`/api/v1/analytics/trends?from=${from}&to=${month}`).expect(200);
    expect(trends.body.data).toHaveLength(3);
    expect(trends.body.data[0]).toMatchObject({ month: from, actualIncome: 0, actualExpenses: 0, net: 0 });
    expect(trends.body.data[2]).toMatchObject({ month, actualIncome: 500, actualExpenses: 100, net: 400 });
  });

  test('anomaly feedback is user-scoped and validates allowed feedback values', async () => {
    const owner = await authenticatedAgent();
    const other = await authenticatedAgent();
    const transaction = await Transaction.create({
      userId: owner.userId, description: 'Flagged expense', amountPaise: 1000,
      type: 'expense', category: 'food', date: eventDate(currentMonth()), source: 'manual',
    });
    const path = `/api/v1/analytics/anomalies/${String(transaction._id)}/feedback`;
    await owner.agent.patch(path).send({ feedback: 'useful' }).expect(200);
    await other.agent.patch(path).send({ feedback: 'incorrect' }).expect(404);
    await owner.agent.patch(path).send({ feedback: 'fraud' }).expect(422);
  });

  test('summarizes self-reported planned and impulse labels without inferring intent', async () => {
    const { agent } = await authenticatedAgent();
    const month = currentMonth();
    for (const spendingIntent of ['planned', 'impulse', undefined]) {
      await agent.post('/api/v1/transactions').send({
        description: 'Purchase', amount: 50, type: 'expense', category: 'shopping', date: `${month}-05`,
        ...(spendingIntent ? { spendingIntent } : {}),
      }).expect(201);
    }
    const response = await agent.get(`/api/v1/analytics/spending-intent?month=${month}`).expect(200);
    expect(response.body.data).toMatchObject({
      counts: { planned: 1, impulse: 1, unlabeled: 1 }, labeledCount: 2,
      totalExpenses: 3, selfReportedImpulsePercent: 50, source: 'user_reported_transaction_labels',
    });
    expect(response.body.data.note).toContain('do not establish intent');
  });

  test('returns impulse triggers and precision against labelled transactions', async () => {
    const { agent } = await authenticatedAgent();
    const month = currentMonth();
    for (const [index, intent] of ['impulse', 'planned', undefined].entries()) {
      await agent.post('/api/v1/transactions').send({
        description: 'Campus snacks ' + index, amount: 80, type: 'expense', category: 'food',
        date: month + '-08', ...(intent ? { spendingIntent: intent } : {}),
      }).expect(201);
    }
    const report = await agent.get('/api/v1/analytics/impulse?month=' + month).expect(200);
    expect(report.body.data.items).toHaveLength(3);
    expect(report.body.data.items.every((item) => item.triggers.includes('same_day_category_burst'))).toBe(true);
    expect(report.body.data).toMatchObject({ total: 240, discretionarySpend: 240, discretionarySharePercent: 100 });
    expect(report.body.data.evaluation).toMatchObject({ labeledFlagCount: 2, impulseLabelsAmongFlags: 1, precision: 0.5 });
  });

  test('forecasts from actual cash and a stated historical spending baseline', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    const historyStart = shiftMonth(month, -3);
    await agent.put('/api/v1/profile').send({
      monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
      openingBalance: 50000, openingBalanceAsOf: `${historyStart}-01`,
      savingsTarget: 0, timezone: 'Asia/Kolkata', riskTolerance: 'low',
      fixedExpenses: [{ name: 'Hostel', amount: 5000, category: 'housing', dueDay: Math.min(Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', day: '2-digit' }).format(new Date())) + 1, 28), isEssential: true }],
    }).expect(200);
    for (let offset = -3; offset <= -1; offset += 1) {
      const historicalMonth = shiftMonth(month, offset);
      await Transaction.create({ userId, description: 'Historical food', amountPaise: 10000, type: 'expense', category: 'food', date: eventDate(historicalMonth), source: 'manual' });
    }
    await Transaction.create({ userId, description: 'Allowance', amountPaise: 100000, type: 'income', category: 'allowance', date: eventDate(month, 2), source: 'manual' });
    await Transaction.create({ userId, description: 'Lunch', amountPaise: 10000, type: 'expense', category: 'food', date: eventDate(month, 3), source: 'manual' });

    const previousUrl = process.env.ML_SERVICE_URL;
    const previousFetch = global.fetch;
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:8001';
    global.fetch = jest.fn().mockRejectedValue(new Error('local ML service is offline'));
    try {
      const response = await agent.get(`/api/v1/analytics/forecast?month=${month}`).expect(200);
      expect(response.body.data).toMatchObject({
        month, currentActualCash: 50600, expectedRemainingIncome: 9000,
        shortageRisk: 'low', method: 'three_month_average_daily_spend',
        projectionMethod: 'calculated_cash_flow', predictionSource: 'formula',
        fallbackMethod: 'three_month_average_daily_spend', modelMethod: null,
        mlModelStatus: 'unavailable',
      });
      expect(response.body.data.predictedRemainingExpenses).toBeGreaterThanOrEqual(5000);
      expect(response.body.data.predictedMonthEndCash).toBeCloseTo(50600 + 9000 - response.body.data.predictedRemainingExpenses, 2);
      expect(response.body.data.assumptions.join(' ')).toContain('upcoming essential fixed plans');
      expect(response.body.data.assumptions.join(' ')).toContain('three_month_average_daily_spend');
      expect(await Profile.findOne({ userId }).then((doc) => doc.openingBalancePaise)).toBe(5000000);
      await agent.get(`/api/v1/analytics/forecast?month=${shiftMonth(month, -1)}`).expect(422);
    } finally {
      global.fetch = previousFetch;
      if (previousUrl === undefined) delete process.env.ML_SERVICE_URL;
      else process.env.ML_SERVICE_URL = previousUrl;
    }
  });

  test('uses the experimental synthetic forecast for discretionary spend and keeps unpaid bills separate', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    const previousUrl = process.env.ML_SERVICE_URL;
    const previousFetch = global.fetch;
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:8001';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ predicted_daily_discretionary_rupees: 100, method: 'random_forest', model_eligible: true }),
    });
    const today = new Date();
    for (let offset = 3; offset <= 75; offset += 3) {
      const historicalDate = new Date(today.getTime() - offset * 24 * 60 * 60 * 1000);
      await Transaction.create({
        userId, description: 'Historical food', amountPaise: 20000, type: 'expense', category: 'food',
        date: new Date(`${historicalDate.toISOString().slice(0, 10)}T12:00:00.000Z`), source: 'manual',
      });
    }
    try {
      const response = await agent.get(`/api/v1/analytics/forecast?month=${month}`).expect(200);
      expect(response.body.data.method).toBe('random_forest_discretionary_spend');
      expect(response.body.data).toMatchObject({
        projectionMethod: 'calculated_cash_flow', predictionSource: 'machine_learning',
        modelMethod: 'random_forest', fallbackMethod: null, mlModelStatus: 'available',
        discretionarySpendingForecast: { method: 'random_forest', predictedDailySpend: 100 },
      });
      expect(response.body.data.dataQuality).toContain('synthetic_model_estimate');
      expect(response.body.data.predictedRemainingExpenses).toBeGreaterThanOrEqual(3000);
      expect(response.body.data.assumptions.join(' ')).toContain('trained and evaluated on synthetic data');
      const payload = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(payload.history.length).toBeGreaterThanOrEqual(20);
      expect(payload.history.every((row) => row.date < payload.as_of && row.type === 'expense')).toBe(true);
    } finally {
      global.fetch = previousFetch;
      if (previousUrl === undefined) delete process.env.ML_SERVICE_URL;
      else process.env.ML_SERVICE_URL = previousUrl;
    }
  });

  test('flags explainable unusual spending only with category history and lists planned upcoming essentials', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    for (let offset = -3; offset <= -1; offset += 1) {
      await Transaction.create({ userId, description: 'Usual food', amountPaise: 10000, type: 'expense', category: 'food', date: eventDate(shiftMonth(month, offset)), source: 'manual' });
    }
    await Transaction.create({ userId, description: 'Large food purchase', amountPaise: 50000, type: 'expense', category: 'food', date: eventDate(month, 4), source: 'manual' });
    const anomalies = await agent.get(`/api/v1/analytics/anomalies?month=${month}`).expect(200);
    expect(anomalies.body.data).toHaveLength(1);
    expect(anomalies.body.data[0]).toMatchObject({
      amount: 500, category: 'food', severity: 'high', baselineAmount: 100,
      method: 'explainable_rules', feedback: null,
    });
    expect(anomalies.body.data[0].reason).toContain('recent 3-month average');
    await agent.patch(`/api/v1/analytics/anomalies/${String(anomalies.body.data[0].transactionId)}/feedback`)
      .send({ feedback: 'useful' }).expect(200)
      .then((response) => expect(response.body.data).toMatchObject({
        transactionId: anomalies.body.data[0].transactionId, feedback: 'useful',
      }));
    const savedFeedback = await agent.get(`/api/v1/analytics/anomalies?month=${month}`).expect(200);
    expect(savedFeedback.body.data[0].feedback).toBe('useful');

    const nextMonth = shiftMonth(month, 1);
    const upcoming = await agent.get(`/api/v1/expenses/upcoming?from=${nextMonth}-01&to=${nextMonth}-03&essentialOnly=true`).expect(200);
    expect(upcoming.body.data).toHaveLength(1);
    expect(upcoming.body.data[0]).toMatchObject({ name: 'Hostel', amount: 3000, dueDate: `${nextMonth}-01`, isEssential: true, status: 'planned' });
    expect(upcoming.body.data[0].sourcePlanId).toBeTruthy();

    await agent.get(`/api/v1/expenses/upcoming?from=${nextMonth}-01&to=${shiftMonth(nextMonth, 4)}-01`).expect(422);
  });

  test('creates one monthly bill occurrence and records its paid status and linked expense', async () => {
    const { agent, userId } = await authenticatedAgent();
    const nextMonth = shiftMonth(currentMonth(), 1);
    const planned = await agent.get(`/api/v1/expenses/upcoming?from=${nextMonth}-01&to=${nextMonth}-03&essentialOnly=true`).expect(200);
    expect(planned.body.data).toHaveLength(1);
    const bill = planned.body.data[0];
    expect(bill).toMatchObject({ dueDate: `${nextMonth}-01`, status: 'planned', isOverdue: false });
    expect(await BillOccurrence.countDocuments({ userId, fixedExpenseId: bill.sourcePlanId, month: nextMonth })).toBe(1);

    const transaction = await Transaction.create({
      userId, description: 'Hostel bill paid', amountPaise: 300000,
      type: 'expense', category: 'housing', date: eventDate(nextMonth, 1), source: 'manual',
    });
    await agent.patch(`/api/v1/expenses/occurrences/${bill.occurrenceId}`).send({ status: 'paid', transactionId: String(transaction._id) }).expect(200);
    const refreshed = await agent.get(`/api/v1/expenses/upcoming?from=${nextMonth}-01&to=${nextMonth}-03&essentialOnly=true`).expect(200);
    expect(refreshed.body.data[0]).toMatchObject({ status: 'paid', transactionId: String(transaction._id) });
    expect(await BillOccurrence.countDocuments({ userId, fixedExpenseId: bill.sourcePlanId, month: nextMonth })).toBe(1);

    const followingMonth = shiftMonth(nextMonth, 1);
    const following = await agent.get(`/api/v1/expenses/upcoming?from=${followingMonth}-01&to=${followingMonth}-03&essentialOnly=true`).expect(200);
    expect(following.body.data).toHaveLength(1);
    expect(following.body.data[0]).toMatchObject({ dueDate: `${followingMonth}-01`, status: 'planned' });
    expect(following.body.data[0].occurrenceId).not.toBe(bill.occurrenceId);
    expect(await BillOccurrence.countDocuments({ userId, fixedExpenseId: bill.sourcePlanId, month: followingMonth })).toBe(1);
  });

  test('returns empty analytics safely when history and profile cash data are missing', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    const month = currentMonth();
    const forecast = await agent.get(`/api/v1/analytics/forecast?month=${month}`).expect(200);
    expect(forecast.body.data).toMatchObject({ currentActualCash: null, predictedMonthEndCash: null, shortageRisk: 'insufficient_data', method: 'insufficient_history' });
    const anomalies = await agent.get(`/api/v1/analytics/anomalies?month=${month}`).expect(200);
    expect(anomalies.body.data).toEqual([]);
    expect(anomalies.body.meta.dataQuality).toContain('insufficient_history');
  });

  test('adds a synthetic-trained ML suggestion when the local service is available', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    await Transaction.create({
      userId, description: 'Prior coffee', amountPaise: 3000, type: 'expense', category: 'food',
      date: eventDate(month, 7), source: 'manual',
    });
    const transaction = await Transaction.create({
      userId, description: 'Coffee', amountPaise: 6500, type: 'expense', category: 'food',
      date: eventDate(month, 8), source: 'manual',
    });
    await Transaction.create({
      userId, description: 'Future coffee', amountPaise: 4000, type: 'expense', category: 'food',
      date: eventDate(month, 9), source: 'manual',
    });
    const previousUrl = process.env.ML_SERVICE_URL;
    const previousFetch = global.fetch;
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:8001';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ predictions: [{
        transaction_id: String(transaction._id), is_anomaly: true,
        method: 'isolation_forest', model_eligible: true, score: 0.72,
        evidence: [{ feature: 'amount_to_category_median', description: 'Amount was 2.2× the recent category median.' }],
      }] }),
    });
    try {
      const response = await agent.get(`/api/v1/analytics/anomalies?month=${month}`).expect(200);
      expect(response.body.meta.mlModelStatus).toBe('available');
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0]).toMatchObject({
        transactionId: String(transaction._id), modelScore: 0.72,
        signals: ['experimental_isolation_forest'], severity: 'low',
        method: 'isolation_forest', modelMethod: 'isolation_forest',
      });
      expect(response.body.data[0].reason).toContain('trained on synthetic data');
      expect(response.body.data[0].reason).toContain('2.2× the recent category median');
      const payload = JSON.parse(global.fetch.mock.calls[0][1].body);
      const coffeeCase = payload.cases.find((item) => item.candidate.transaction_id === String(transaction._id));
      expect(coffeeCase.candidate).not.toHaveProperty('description');
      expect(coffeeCase.candidate).not.toHaveProperty('notes');
      expect(coffeeCase.history).toHaveLength(1);
      expect(coffeeCase.history[0].date).toBe(`${month}-07`);
    } finally {
      global.fetch = previousFetch;
      if (previousUrl === undefined) delete process.env.ML_SERVICE_URL;
      else process.env.ML_SERVICE_URL = previousUrl;
    }
  });

  test('keeps the existing rule results when the local ML service is unavailable', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    for (let offset = -3; offset <= -1; offset += 1) {
      await Transaction.create({ userId, description: 'Usual food', amountPaise: 10000, type: 'expense', category: 'food', date: eventDate(shiftMonth(month, offset)), source: 'manual' });
    }
    const transaction = await Transaction.create({ userId, description: 'Large food purchase', amountPaise: 50000, type: 'expense', category: 'food', date: eventDate(month, 8), source: 'manual' });
    const previousUrl = process.env.ML_SERVICE_URL;
    const previousFetch = global.fetch;
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:8001';
    global.fetch = jest.fn().mockRejectedValue(new Error('local ML service is offline'));
    try {
      const response = await agent.get(`/api/v1/analytics/anomalies?month=${month}`).expect(200);
      expect(response.body.meta.mlModelStatus).toBe('unavailable');
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0]).toMatchObject({
        transactionId: String(transaction._id), method: 'explainable_rules', modelMethod: 'unavailable',
      });
      expect(response.body.data[0].signals).toContain('large_amount_vs_category_history');
    } finally {
      global.fetch = previousFetch;
      if (previousUrl === undefined) delete process.env.ML_SERVICE_URL;
      else process.env.ML_SERVICE_URL = previousUrl;
    }
  });

  test('same-day rule flags only purchases already logged before each transaction', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    for (let count = 1; count <= 3; count += 1) {
      await Transaction.create({
        userId, description: `Coffee ${count}`, amountPaise: 10000,
        type: 'expense', category: 'food', date: eventDate(month, 8), source: 'manual',
      });
      const response = await agent.get(`/api/v1/analytics/anomalies?month=${month}`).expect(200);
      expect(response.body.data).toHaveLength(count === 3 ? 1 : 0);
      if (count === 3) {
        expect(response.body.data[0].sameDayCategoryCount).toBe(3);
        expect(response.body.data[0].signals).toContain('same_day_category_burst');
      }
    }
  });
});
