const {
  connectTestDatabase, clearTestDatabase, closeTestDatabase,
  currentMonth, authenticatedAgent,
} = require('./helpers');
const Transaction = require('../../models/Transaction');
const SavingsEntry = require('../../models/SavingsEntry');
const SavingsRule = require('../../models/SavingsRule');

beforeAll(connectTestDatabase);
afterAll(closeTestDatabase);
beforeEach(clearTestDatabase);

function localToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((item) => item.type !== 'literal').map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function dayOffset(offset) {
  const [year, month, day] = localToday().split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

async function setCashProfile(agent, openingBalance = 10000) {
  await agent.put('/api/v1/profile').send({
    monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
    openingBalance, openingBalanceAsOf: localToday(), savingsTarget: 1000,
    timezone: 'Asia/Kolkata', riskTolerance: 'low', fixedExpenses: [],
  }).expect(200);
}

async function createGoal(agent, targetAmount = 1000) {
  const response = await agent.post('/api/v1/savings/goals').send({ name: 'Laptop', targetAmount }).expect(201);
  return response.body.data;
}

describe('virtual savings goals, rules, and append-only allocations', () => {
  test('shows defaults, creates goals, allocates virtual savings, and leaves actual cash unchanged', async () => {
    const { agent } = await authenticatedAgent();
    await setCashProfile(agent);
    expect((await agent.get('/api/v1/savings/rules').expect(200)).body.data).toEqual({
      roundUpEnabled: false, roundUpTo: 10, lowSpendStreakEnabled: false, streakDays: 3, dailySavingsLimit: 100, monthlySavingsLimit: 3000,
      weeklyContributionEnabled: false, weeklyContributionAmount: 100,
      automationGoalId: null, lowSpendReward: 20,
      lastEvaluatedAt: null, lastEvaluatedDate: null, lastEvaluationStatus: null,
    });
    const goal = await createGoal(agent, 1000);
    const allocation = await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 50, source: 'manual', transactionId: null, note: 'weekly savings',
    }).expect(201);
    expect(allocation.body.data).toMatchObject({ reservedSavings: 50, entry: { amount: 50, kind: 'allocation', source: 'manual', goalId: goal.id } });
    expect(allocation.body.data.entry.id).toBeTruthy();

    const overview = await agent.get('/api/v1/savings').expect(200);
    expect(overview.body.data).toMatchObject({ reservedSavings: 50, availableCash: 9950, goalsCount: 1, monthlyAllocated: 50, monthlyReleased: 0 });
    const historicalOverview = await agent.get('/api/v1/savings?month=2000-01').expect(200);
    expect(historicalOverview.body.data.monthlyAllocated).toBe(0);
    const summary = await agent.get(`/api/v1/analytics/summary?month=${currentMonth()}`).expect(200);
    expect(summary.body.data).toMatchObject({ actualCashBalance: 10000, availableCash: 9950 });
    const goals = await agent.get('/api/v1/savings/goals').expect(200);
    expect(goals.body.data[0]).toMatchObject({ id: goal.id, targetAmount: 1000, savedAmount: 50, remainingAmount: 950, status: 'active' });
    await agent.delete(`/api/v1/savings/goals/${goal.id}`).expect(409);
  });

  test('releases only saved virtual funds, reopens a completed goal, and records a ledger entry', async () => {
    const { agent } = await authenticatedAgent();
    await setCashProfile(agent, 1000);
    const goal = await createGoal(agent, 100);
    await agent.post('/api/v1/savings/allocations').send({ goalId: goal.id, amount: 100, source: 'manual' }).expect(201);

    const released = await agent.post('/api/v1/savings/releases').send({
      goalId: goal.id, amount: 40, note: 'Need cash for a bill', idempotencyKey: 'release-40-once',
    }).expect(201);
    expect(released.body.data).toMatchObject({
      reservedSavings: 60,
      goal: { savedAmount: 60, status: 'active' },
      entry: { kind: 'release', source: 'release', amount: 40, note: 'Need cash for a bill' },
    });
    expect((await agent.get('/api/v1/savings').expect(200)).body.data).toMatchObject({ reservedSavings: 60, availableCash: 940, monthlyReleased: 40 });
    await agent.post('/api/v1/savings/releases').send({ goalId: goal.id, amount: 61 }).expect(409);
    await agent.post('/api/v1/savings/releases').send({ goalId: goal.id, amount: 10, idempotencyKey: 'release-40-once' }).expect(409);
    await agent.delete(`/api/v1/savings/goals/${goal.id}`).expect(409);
  });

  test('validates goal updates, completion thresholds, ownership, and safe deletion', async () => {
    const { agent } = await authenticatedAgent();
    const { agent: other } = await authenticatedAgent();
    const goal = await createGoal(agent, 100);
    await agent.patch(`/api/v1/savings/goals/${goal.id}`).send({ status: 'completed' }).expect(409);
    const updated = await agent.patch(`/api/v1/savings/goals/${goal.id}`).send({ name: 'Books', deadline: dayOffset(20) }).expect(200);
    expect(updated.body.data.deadline).toBe(dayOffset(20));
    await other.delete(`/api/v1/savings/goals/${goal.id}`).expect(404);
    await other.patch(`/api/v1/savings/goals/${goal.id}`).send({ name: 'Intrusion' }).expect(404);
    await agent.delete(`/api/v1/savings/goals/${goal.id}`).expect(200);
    await agent.get(`/api/v1/savings/goals`).expect(200);
    await agent.post('/api/v1/savings/goals').send({ name: 'Past', targetAmount: 50, deadline: dayOffset(-1) }).expect(422);
  });

  test('manual and automatic round-ups match the configured step, remain idempotent, and protect linked transactions', async () => {
    const { agent, userId } = await authenticatedAgent();
    await setCashProfile(agent);
    const goal = await createGoal(agent, 1000);
    const transaction = await agent.post('/api/v1/transactions').send({
      description: 'Coffee', amount: 23.5, type: 'expense', category: 'food', date: localToday(),
    }).expect(201);
    await agent.put('/api/v1/savings/rules').send({
      roundUpEnabled: true, roundUpTo: 10, lowSpendStreakEnabled: false, streakDays: 3, dailySavingsLimit: 100,
    }).expect(200);
    const backdated = await agent.post('/api/v1/transactions').send({
      description: 'Backdated campus coffee', amount: 23.5, type: 'expense', category: 'food', date: dayOffset(-3),
    }).expect(201);
    expect(backdated.body.data.automaticSavings).toMatchObject({ status: 'allocated', amount: 6.5 });
    expect(await SavingsEntry.countDocuments({ userId, triggerTransactionId: backdated.body.data.id, source: 'round_up' })).toBe(1);
    await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 6, source: 'round_up', transactionId: transaction.body.data.id,
    }).expect(422);
    const entry = await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 6.5, source: 'round_up', transactionId: transaction.body.data.id,
    }).expect(201);
    expect(entry.body.data.entry).toMatchObject({ amount: 6.5, source: 'round_up', transactionId: transaction.body.data.id });
    await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 6.5, source: 'round_up', transactionId: transaction.body.data.id,
    }).expect(409);
    const deleted = await agent.delete(`/api/v1/transactions/${transaction.body.data.id}`).expect(200);
    expect(deleted.body.data.reversedSavings).toHaveLength(1);
    expect(deleted.body.data.reversedSavings[0]).toMatchObject({ kind: 'reversal', amount: 6.5 });
    const automatic = await agent.post('/api/v1/transactions').send({
      description: 'Coffee', amount: 23.5, type: 'expense', category: 'food', date: localToday(),
    }).expect(201);
    expect(automatic.body.data.automaticSavings).toMatchObject({ status: 'allocated', amount: 6.5, goalName: 'Laptop' });
    expect(await SavingsEntry.countDocuments({ userId, triggerTransactionId: automatic.body.data.id, source: 'round_up' })).toBe(1);
    const automaticTransaction = await Transaction.findById(automatic.body.data.id);
    expect(await require('../../services/savings.service').autoRoundUpForTransaction(userId, automaticTransaction)).toMatchObject({ status: 'already_allocated', amount: 6.5 });
    expect(await SavingsEntry.countDocuments({ userId })).toBe(4);
    expect(automaticTransaction).toBeTruthy();
  });

  test('enforces available cash, goal target, daily automated limit, and idempotency', async () => {
    const { agent } = await authenticatedAgent();
    await setCashProfile(agent, 40);
    const goal = await createGoal(agent, 200);
    const rejected = await agent.post('/api/v1/savings/allocations').send({ goalId: goal.id, amount: 41, source: 'manual' }).expect(409);
    expect(rejected.body.error.code).toBe('INSUFFICIENT_AVAILABLE_CASH');
    await agent.post('/api/v1/savings/allocations').send({ goalId: goal.id, amount: 20, source: 'manual' }).expect(201);
    await agent.post('/api/v1/savings/allocations').send({ goalId: goal.id, amount: 21, source: 'manual' }).expect(409);
    await agent.put('/api/v1/savings/rules').send({
      roundUpEnabled: false, roundUpTo: 10, lowSpendStreakEnabled: false, streakDays: 3, dailySavingsLimit: 5,
    }).expect(200);
    await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 6, source: 'surplus_recommendation', idempotencyKey: 'surplus-demo-1',
    }).expect(409);
    await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 4, source: 'surplus_recommendation', idempotencyKey: 'surplus-demo-1',
    }).expect(201);
    await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 1, source: 'surplus_recommendation', idempotencyKey: 'surplus-demo-1',
    }).expect(409);
    await agent.patch(`/api/v1/savings/goals/${goal.id}`).send({ targetAmount: 10 }).expect(409);
  });

  test('runs one weekly contribution per local week and retries after an affordability skip', async () => {
    const { agent, userId } = await authenticatedAgent();
    await setCashProfile(agent, 20);
    const goal = await createGoal(agent, 500);
    await agent.put('/api/v1/savings/rules').send({
      roundUpEnabled: false, roundUpTo: 10, lowSpendStreakEnabled: false, streakDays: 3,
      dailySavingsLimit: 100, weeklyContributionEnabled: true, weeklyContributionAmount: 25,
    }).expect(200);
    const runWeeklySavingsCheck = require('../../services/savings.service').runWeeklySavingsCheck;

    const unaffordable = await runWeeklySavingsCheck(userId);
    expect(unaffordable).toMatchObject({ status: 'skipped', reason: 'insufficient_available_cash' });
    expect(await SavingsEntry.countDocuments({ userId, source: 'weekly_contribution' })).toBe(0);

    await agent.post('/api/v1/transactions').send({
      description: 'Allowance', amount: 10, type: 'income', category: 'allowance', date: localToday(),
    }).expect(201);
    const allocated = await runWeeklySavingsCheck(userId);
    expect(allocated).toMatchObject({ status: 'allocated', amount: 25 });
    const entry = await SavingsEntry.findOne({ userId, source: 'weekly_contribution' }).lean();
    expect(entry).toMatchObject({
      amountPaise: 2500,
      idempotencyKey: `auto-weekly-contribution:${allocated.weekStart}`,
    });
    expect(String(entry.goalId)).toBe(goal.id);
    expect(await runWeeklySavingsCheck(userId)).toMatchObject({ status: 'already_allocated', weekStart: allocated.weekStart });
    expect(await SavingsEntry.countDocuments({ userId, idempotencyKey: entry.idempotencyKey })).toBe(1);
  });

  test('requires configured low-spend streak and a qualifying measured streak before rewarding it', async () => {
    const { agent, userId } = await authenticatedAgent();
    await setCashProfile(agent);
    const goal = await createGoal(agent, 500);
    await agent.put('/api/v1/savings/rules').send({
      roundUpEnabled: false, roundUpTo: 10, lowSpendStreakEnabled: true, streakDays: 3, dailySavingsLimit: 100,
    }).expect(200);
    for (const offset of [-30, -27, -24, -21, -18, -15, -12, -9]) {
      await Transaction.create({ userId, description: 'Historical spend', amountPaise: 10000, type: 'expense', category: 'food', date: new Date(`${dayOffset(offset)}T12:00:00.000Z`), source: 'manual' });
    }
    const reward = await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 20, source: 'low_spend_streak', idempotencyKey: 'streak-demo-1',
    }).expect(201);
    expect(reward.body.data.entry.source).toBe('low_spend_streak');
    await agent.post('/api/v1/savings/allocations').send({
      goalId: goal.id, amount: 20, source: 'low_spend_streak', idempotencyKey: 'streak-demo-1',
    }).expect(409);
    const firstCheck = await agent.post('/api/v1/savings/streak-check').send({}).expect(200);
    expect(firstCheck.body.data).toMatchObject({ status: 'allocated', amount: 20 });
    expect(firstCheck.body.data.evaluatedDate).toBe(localToday());
    const evaluatedRule = await SavingsRule.findOne({ userId }).lean();
    expect(evaluatedRule).toMatchObject({ lastEvaluatedDate: localToday(), lastEvaluationStatus: 'allocated' });
    expect(evaluatedRule.lastEvaluatedAt).toBeInstanceOf(Date);
    const secondCheck = await agent.post('/api/v1/savings/streak-check').send({}).expect(200);
    expect(secondCheck.body.data.status).toBe('already_allocated');
    expect(await SavingsEntry.countDocuments({ userId, source: 'low_spend_streak' })).toBe(2);
    expect(await SavingsEntry.countDocuments({ userId, idempotencyKey: `auto-low-spend:${localToday()}` })).toBe(1);
  });

  test('lists and reads only the authenticated user savings ledger', async () => {
    const { agent } = await authenticatedAgent();
    const { agent: other } = await authenticatedAgent();
    await setCashProfile(agent);
    const goal = await createGoal(agent);
    const created = await agent.post('/api/v1/savings/allocations').send({ goalId: goal.id, amount: 12.34, source: 'manual' }).expect(201);
    const id = created.body.data.entry.id;
    const list = await agent.get('/api/v1/savings/entries?kind=allocation&source=manual').expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id, goalId: goal.id, amount: 12.34, kind: 'allocation' });
    expect(list.body.pagination.total).toBe(1);
    expect((await agent.get(`/api/v1/savings/entries/${id}`).expect(200)).body.data.amount).toBe(12.34);
    await other.get(`/api/v1/savings/entries/${id}`).expect(404);
    await other.get('/api/v1/savings/entries').expect(200).then((response) => expect(response.body.data).toEqual([]));
  });
});
