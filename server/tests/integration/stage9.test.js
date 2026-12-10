const {
  connectTestDatabase, clearTestDatabase, closeTestDatabase,
  currentMonth, shiftMonth, authenticatedAgent,
} = require('./helpers');
const Budget = require('../../models/Budget');
const Transaction = require('../../models/Transaction');
const SavingsGoal = require('../../models/SavingsGoal');
const SavingsEntry = require('../../models/SavingsEntry');
const InvestmentSimulation = require('../../models/InvestmentSimulation');
const Alert = require('../../models/Alert');

beforeAll(connectTestDatabase);
afterAll(closeTestDatabase);
beforeEach(clearTestDatabase);

function localToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((item) => item.type !== 'literal').map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function localDay(day) { return `${localToday().slice(0, 7)}-${String(day).padStart(2, '0')}`; }
function dateAfter(date, days) {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}
async function setProfile(agent, { openingBalance = 1000, savingsTarget = 100, fixedExpenses = [], monthlyAllowance = 10000 } = {}) {
  await agent.put('/api/v1/profile').send({
    monthlyAllowance, monthlyStipend: 0, monthlyOtherIncome: 0,
    openingBalance, openingBalanceAsOf: localToday(), savingsTarget,
    timezone: 'Asia/Kolkata', riskTolerance: 'low', fixedExpenses,
  }).expect(200);
}
async function addExpense(userId, date, amount = 100, category = 'food') {
  return Transaction.create({ userId, description: 'Seed expense', amountPaise: Math.round(amount * 100), type: 'expense', category, date: new Date(`${date}T12:00:00.000Z`), source: 'manual' });
}

const todayDay = () => Number(localToday().slice(-2));

describe('Stage 9 health, liquidity, alerts, and what-if', () => {
  test('requires authentication for Stage 9 endpoints', async () => {
    const request = require('supertest');
    const { createApp } = require('../../app');
    const env = {
      NODE_ENV: 'test', PORT: 0, MONGODB_URI: 'mongodb://127.0.0.1:27017/expensetracker_stage9_test',
      JWT_SECRET: 'stage56-test-secret-with-more-than-thirty-two-characters',
      FRONTEND_ORIGINS: ['http://localhost:5173'], COOKIE_NAME: 'smartfin_token', COOKIE_DOMAIN: '', TRUST_PROXY: false,
    };
    const app = createApp({ env });
    await request(app).get('/api/v1/financial-health').expect(401);
    await request(app).get('/api/v1/risk/liquidity').expect(401);
    await request(app).get('/api/v1/alerts').expect(401);
    await request(app).post('/api/v1/what-if').send({ scenario: 'extra_expense', amount: 1 }).expect(401);
  });

  test('returns explicit missing-cash data for liquidity and health instead of treating it as zero', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    const risk = await agent.get('/api/v1/risk/liquidity?proposedMonthlyInvestment=100').expect(200);
    expect(risk.body.data).toMatchObject({ actualCash: null, availableToSpend: null, affordable: null, runwayDays: null });
    expect(risk.body.data.dataQuality).toContain('opening_balance_missing');
    const health = await agent.get('/api/v1/financial-health').expect(200);
    expect(health.body.data).toMatchObject({ score: null, rating: 'insufficient_data', availableWeight: 0 });
    expect(health.body.data.missingComponents).toHaveLength(5);
  });

  test('calculates horizon essentials, cash runway, and proposal affordability', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    await setProfile(agent, { openingBalance: 2000, fixedExpenses: [{ name: 'Hostel', amount: 500, category: 'housing', dueDay: todayDay(), isEssential: true }] });
    for (const offset of [-3, -2, -1]) await addExpense(userId, `${shiftMonth(currentMonth(), offset)}-10`, 100);
    const affordable = await agent.get('/api/v1/risk/liquidity?proposedMonthlyInvestment=1500&horizonDays=30').expect(200);
    expect(affordable.body.data).toMatchObject({ actualCash: 2000, upcomingEssentialExpenses: 500, availableToSpend: 1500, emergencyTarget: 500, proposedMonthlyInvestment: 1500, affordable: false });
    expect(affordable.body.data.runwayDays).toBeGreaterThan(0);
    expect(affordable.body.data.grossRunwayDays).toBeGreaterThan(affordable.body.data.runwayDays);
    const tooLarge = await agent.get('/api/v1/risk/liquidity?proposedMonthlyInvestment=1500.01').expect(200);
    expect(tooLarge.body.data.affordable).toBe(false);
    await agent.get('/api/v1/risk/liquidity?horizonDays=91').expect(422);
    await agent.get('/api/v1/risk/liquidity?proposedMonthlyInvestment=-1').expect(422);
  });

  test('manages recurring expense plans and uses active occurrences in liquidity calculations', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    const today = localToday();
    const dueDay = Number(today.slice(-2));
    const dueMonth = Number(today.slice(5, 7));
    const profileBody = {
      monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
      openingBalance: 10000, openingBalanceAsOf: today, savingsTarget: 0,
      timezone: 'Asia/Kolkata', riskTolerance: 'low',
      fixedExpenses: [
        { name: 'Hostel fees', amount: 500, category: 'housing', dueDay, isEssential: true },
        { name: 'Transport pass', amount: 200, category: 'transport', dueDay, dueMonth, recurrence: 'quarterly', isEssential: true },
        { name: 'Old subscription', amount: 100, category: 'subscriptions', dueDay, isEssential: false, isActive: false },
      ],
    };
    const created = await agent.put('/api/v1/profile').send(profileBody).expect(200);
    const [hostel, pass] = created.body.data.fixedExpenses;
    expect(hostel).toMatchObject({ name: 'Hostel fees', recurrence: 'monthly', isActive: true });
    expect(pass).toMatchObject({ name: 'Transport pass', recurrence: 'quarterly', dueMonth, isActive: true });

    const query = `from=${today}&to=${dateAfter(today, 30)}`;
    const upcoming = await agent.get(`/api/v1/expenses/upcoming?${query}`).expect(200);
    expect(upcoming.body.data.map((item) => item.amount).sort((a, b) => a - b)).toEqual([500, 600]);
    const liquidity = await agent.get('/api/v1/risk/liquidity?horizonDays=30').expect(200);
    expect(liquidity.body.data).toMatchObject({ upcomingPlannedBills: 1100, upcomingEssentialExpenses: 1100 });

    profileBody.fixedExpenses = [{
      ...profileBody.fixedExpenses[0], id: hostel.id, name: 'Hostel and mess', amount: 700,
    }];
    const updated = await agent.put('/api/v1/profile').send(profileBody).expect(200);
    expect(updated.body.data.fixedExpenses).toHaveLength(1);
    expect(updated.body.data.fixedExpenses[0]).toMatchObject({ id: hostel.id, name: 'Hostel and mess', amount: 700 });
    expect((await agent.get(`/api/v1/expenses/upcoming?${query}`).expect(200)).body.data.map((item) => item.amount)).toEqual([700]);
    expect((await agent.get('/api/v1/risk/liquidity?horizonDays=30').expect(200)).body.data.upcomingPlannedBills).toBe(700);

    profileBody.fixedExpenses = [];
    await agent.put('/api/v1/profile').send(profileBody).expect(200);
    expect((await agent.get(`/api/v1/expenses/upcoming?${query}`).expect(200)).body.data).toEqual([]);
    expect((await agent.get('/api/v1/risk/liquidity?horizonDays=30').expect(200)).body.data.upcomingPlannedBills).toBe(0);
  });

  test('computes a weighted health score from available budgets, savings, stability, liquidity, and investment components', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    await setProfile(agent, {
      openingBalance: 50000, fixedExpenses: [
        { name: 'Hostel', amount: 200, category: 'housing', dueDay: todayDay(), isEssential: true },
        { name: 'Streaming', amount: 50, category: 'entertainment', dueDay: todayDay(), isEssential: false },
      ],
    });
    const month = currentMonth();
    for (const offset of [-3, -2, -1]) await addExpense(userId, `${shiftMonth(month, offset)}-10`, 100);
    await addExpense(userId, localToday(), 200);
    await Budget.create({ userId, category: 'food', month, limitPaise: 100000 });
    const goal = await SavingsGoal.create({ userId, name: 'Emergency fund', targetAmountPaise: 50000, status: 'active' });
    for (const offset of [-2, -1, 0]) {
      await SavingsEntry.create({ userId, goalId: goal._id, kind: 'allocation', amountPaise: 10000, source: 'manual', createdAt: new Date(`${shiftMonth(month, offset)}-15T12:00:00.000Z`) });
    }
    await InvestmentSimulation.create({
      userId, optionId: 'index_fund', monthlyAmountPaise: 10000, durationMonths: 12,
      scenario: 'moderate', contributionTiming: 'end', annualReturnBps: 800,
      investedAmountPaise: 120000, estimatedValuePaise: 126000, estimatedGainPaise: 6000,
      riskLevel: 'high', formulaVersion: 'monthly-effective-rate-v1', disclaimer: 'Illustrative only.',
    });
    const health = await agent.get(`/api/v1/financial-health?month=${month}`).expect(200);
    expect(health.body.data.score).toBeGreaterThanOrEqual(0);
    expect(health.body.data.score).toBeLessThanOrEqual(100);
    expect(health.body.data.availableWeight).toBe(100);
    expect(Object.keys(health.body.data.components)).toEqual(expect.arrayContaining([
      'budgetAdherence', 'savingsConsistency', 'expenseStability', 'emergencyLiquidity', 'investmentAffordability',
    ]));
    expect(health.body.data.components.budgetAdherence.score).toBe(100);
    expect(health.body.data.components.investmentAffordability.score).toBe(100);
    expect(health.body.data.methodology).toContain('not a validated');
    await agent.get('/api/v1/financial-health?month=2026-13').expect(422);
  });

  test('generates budget and upcoming-expense alerts, preserves read state, dismisses idempotently, and scopes by user', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    const { agent: other } = await authenticatedAgent({ profile: false });
    await setProfile(agent, { fixedExpenses: [{ name: 'Hostel', amount: 500, category: 'housing', dueDay: todayDay(), isEssential: true }] });
    const month = currentMonth();
    await agent.post('/api/v1/budgets').send({ category: 'food', limit: 100, month }).expect(201);
    for (const offset of [-3, -2, -1]) await addExpense(userId, `${shiftMonth(month, offset)}-10`, 100);
    await agent.post('/api/v1/transactions').send({ description: 'Food', amount: 100, type: 'expense', category: 'food', date: localToday() }).expect(201);
    await agent.post('/api/v1/transactions').send({ description: 'Large food order', amount: 300, type: 'expense', category: 'food', date: localToday() }).expect(201);
    const response = await agent.get('/api/v1/alerts?unread=true').expect(200);
    expect(response.body.data.map((item) => item.type)).toEqual(expect.arrayContaining(['budget_threshold', 'unusual_spend', 'upcoming_expense']));
    const budgetAlert = response.body.data.find((item) => item.type === 'budget_threshold');
    expect(budgetAlert).toMatchObject({ severity: 'high', readAt: null });
    expect(await Alert.countDocuments({ dismissedAt: { $exists: false } })).toBeGreaterThanOrEqual(2);
    const read = await agent.patch(`/api/v1/alerts/${budgetAlert.id}/read`).expect(200);
    expect(read.body.data.readAt).toBeTruthy();
    await agent.patch(`/api/v1/alerts/${budgetAlert.id}/read`).expect(200);
    expect((await agent.get('/api/v1/alerts?unread=false&type=budget_threshold').expect(200)).body.data).toHaveLength(1);
    await other.patch(`/api/v1/alerts/${budgetAlert.id}/read`).expect(404);
    await other.delete(`/api/v1/alerts/${budgetAlert.id}`).expect(404);
    await agent.delete(`/api/v1/alerts/${budgetAlert.id}`).expect(200);
    await agent.delete(`/api/v1/alerts/${budgetAlert.id}`).expect(200);
    expect((await agent.get('/api/v1/alerts?type=budget_threshold').expect(200)).body.data).toEqual([]);
    await agent.get('/api/v1/alerts?limit=101').expect(422);
  });

  test('generates cash-shortage and low-runway alerts from forecast and transaction history', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    await setProfile(agent, { openingBalance: 100, savingsTarget: 0, monthlyAllowance: 0 });
    const month = currentMonth();
    for (const offset of [-3, -2, -1]) await addExpense(userId, `${shiftMonth(month, offset)}-10`, 1000);
    const response = await agent.get('/api/v1/alerts').expect(200);
    expect(response.body.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'cash_shortage', severity: 'high' }),
      expect.objectContaining({ type: 'liquidity_risk', severity: 'moderate' }),
    ]));
  });

  test('what-if scenarios calculate emergency actions without persisting any financial records', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    await setProfile(agent, {
      openingBalance: 1000,
      fixedExpenses: [
        { name: 'Hostel', amount: 400, category: 'housing', dueDay: todayDay(), isEssential: true },
        { name: 'Streaming', amount: 50, category: 'entertainment', dueDay: todayDay(), isEssential: false },
      ],
    });
    const beforeTx = await Transaction.countDocuments({ userId });
    const beforeSavings = await SavingsEntry.countDocuments({ userId });
    const beforeSimulations = await InvestmentSimulation.countDocuments({ userId });
    const extra = await agent.post('/api/v1/what-if').send({ scenario: 'extra_expense', amount: 250, durationMonths: 2 }).expect(200);
    expect(extra.body.data.baseline).toMatchObject({ actualCash: 1000, upcomingEssentialExpenses: 400, availableToSpend: 550 });
    expect(extra.body.data.projected.actualCashEquivalent).toBe(500);
    expect(extra.body.data.projected.availableToSpend).toBe(300);
    expect(extra.body.data.projected.liquidityWarning).toBe(true);
    expect(extra.body.data.emergencyActions).toMatchObject({ protectEssentialExpenses: true, pauseSuggestedInvestmentContributions: true, essentialExpensesNext30Days: 400 });
    expect(extra.body.data.emergencyActions.optionalExpensesToReview[0]).toMatchObject({ name: 'Streaming', monthlyAmount: 50 });

    const adjusted = await agent.post('/api/v1/what-if').send({
      scenario: 'extra_expense', amount: 250, durationMonths: 1,
      actualCash: 2000, upcomingEssentialExpenses: 100,
    }).expect(200);
    expect(adjusted.body.data.baseline).toMatchObject({
      actualCash: 2000, upcomingEssentialExpenses: 100, availableToSpend: 1850,
    });
    expect(adjusted.body.data.projected).toMatchObject({
      actualCashEquivalent: 1750, availableToSpend: 1600,
    });

    const savings = await agent.post('/api/v1/what-if').send({ scenario: 'savings_increase', amount: 100, durationMonths: 3 }).expect(200);
    expect(savings.body.data.projected).toMatchObject({ actualCashEquivalent: 1000, goalImpact: 300 });
    const income = await agent.post('/api/v1/what-if').send({ scenario: 'income_reduction', amount: 500, durationMonths: 1 }).expect(200);
    expect(income.body.data.projected.predictedMonthEndCash).toBeLessThan(income.body.data.baseline.predictedMonthEndCash);
    const delay = await agent.post('/api/v1/what-if').send({ scenario: 'allowance_delay', amount: 500, durationMonths: 1, delayDays: 90 }).expect(200);
    expect(delay.body.data.scenario.delayDays).toBe(90);
    expect(delay.body.data.projected.actualCashEquivalent).toBe(1000);
    expect(delay.body.data.projected.availableToSpend).toBe(550);
    expect(delay.body.data.projected.predictedMonthEndCash).toBeLessThan(delay.body.data.baseline.predictedMonthEndCash);
    await agent.post('/api/v1/what-if').send({ scenario: 'income_reduction', amount: 100, durationMonths: 1, delayDays: 10 }).expect(422);
    await agent.post('/api/v1/what-if').send({ scenario: 'extra_expense', amount: 0 }).expect(422);
    expect(await Transaction.countDocuments({ userId })).toBe(beforeTx);
    expect(await SavingsEntry.countDocuments({ userId })).toBe(beforeSavings);
    expect(await InvestmentSimulation.countDocuments({ userId })).toBe(beforeSimulations);
    expect(await Alert.countDocuments({ userId })).toBe(0);
  });
});
