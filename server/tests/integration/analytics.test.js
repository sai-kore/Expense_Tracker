const {
  connectTestDatabase, clearTestDatabase, closeTestDatabase,
  currentMonth, shiftMonth, authenticatedAgent,
} = require('./helpers');
const Transaction = require('../../models/Transaction');
const Profile = require('../../models/Profile');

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

    const response = await agent.get(`/api/v1/analytics/forecast?month=${month}`).expect(200);
    expect(response.body.data).toMatchObject({
      month, currentActualCash: 50600, expectedRemainingIncome: 9000,
      shortageRisk: 'low', method: 'three_month_average_daily_spend',
    });
    expect(response.body.data.predictedRemainingExpenses).toBeGreaterThanOrEqual(5000);
    expect(response.body.data.predictedMonthEndCash).toBeCloseTo(50600 + 9000 - response.body.data.predictedRemainingExpenses, 2);
    expect(response.body.data.assumptions.join(' ')).toContain('upcoming essential fixed plans');
    expect(response.body.data.assumptions.join(' ')).toContain('three_month_average_daily_spend');
    expect(await Profile.findOne({ userId }).then((doc) => doc.openingBalancePaise)).toBe(5000000);
    await agent.get(`/api/v1/analytics/forecast?month=${shiftMonth(month, -1)}`).expect(422);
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
    expect(anomalies.body.data[0]).toMatchObject({ amount: 500, category: 'food', severity: 'high', baselineAmount: 100 });
    expect(anomalies.body.data[0].reason).toContain('recent 3-month average');

    const nextMonth = shiftMonth(month, 1);
    const upcoming = await agent.get(`/api/v1/expenses/upcoming?from=${nextMonth}-01&to=${nextMonth}-03&essentialOnly=true`).expect(200);
    expect(upcoming.body.data).toHaveLength(1);
    expect(upcoming.body.data[0]).toMatchObject({ name: 'Hostel', amount: 3000, dueDate: `${nextMonth}-01`, isEssential: true, status: 'planned' });
    expect(upcoming.body.data[0].sourcePlanId).toBeTruthy();

    await agent.get(`/api/v1/expenses/upcoming?from=${nextMonth}-01&to=${shiftMonth(nextMonth, 4)}-01`).expect(422);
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
});
