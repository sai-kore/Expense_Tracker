const {
  request, app, connectTestDatabase, clearTestDatabase, closeTestDatabase,
  currentMonth, authenticatedAgent,
} = require('./helpers');
const Transaction = require('../../models/Transaction');
const SavingsEntry = require('../../models/SavingsEntry');

function localToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((item) => item.type !== 'literal').map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

beforeAll(connectTestDatabase);
afterAll(closeTestDatabase);
beforeEach(clearTestDatabase);

describe('transactions and CSV import API', () => {
  test('suggests a short merchant name and records optional self-reported spending intent', async () => {
    const { agent } = await authenticatedAgent();
    const suggestion = await agent.post('/api/v1/transactions/category-suggestion').send({ description: 'zomato' }).expect(200);
    expect(suggestion.body.data).toMatchObject({ category: 'food', needsReview: true, trainingData: 'synthetic_student_examples' });
    const ambiguous = await agent.post('/api/v1/transactions/category-suggestion').send({ description: 'xyzzy qwerty' }).expect(200);
    expect(ambiguous.body.data).toMatchObject({ category: null, needsReview: true });
    const transaction = await agent.post('/api/v1/transactions').send({
      description: 'Unplanned snacks', amount: 140, type: 'expense', category: 'food',
      spendingIntent: 'impulse', date: `${currentMonth()}-05`,
    }).expect(201);
    expect(transaction.body.data.spendingIntent).toBe('impulse');
    const changed = await agent.patch(`/api/v1/transactions/${transaction.body.data.id}`).send({ spendingIntent: 'planned' }).expect(200);
    expect(changed.body.data.spendingIntent).toBe('planned');
  });

  test('auto-categorises a missing create category and marks manual labels as user supplied', async () => {
    const { agent } = await authenticatedAgent();
    const automatic = await agent.post('/api/v1/transactions').send({
      description: 'Zomato dinner', amount: 240, type: 'expense', date: currentMonth() + '-05',
    }).expect(201);
    expect(automatic.body.data).toMatchObject({ category: 'food', categorySource: 'auto' });
    const manual = await agent.post('/api/v1/transactions').send({
      description: 'Zomato grocery order', amount: 240, type: 'expense', category: 'groceries', date: currentMonth() + '-06',
    }).expect(201);
    expect(manual.body.data).toMatchObject({ category: 'groceries', categorySource: 'user' });
  });

  test('creates, filters, reads, updates, and deletes owned transactions; budget uses actual expenses', async () => {
    const { agent } = await authenticatedAgent();
    const month = currentMonth();
    const expense = await agent.post('/api/v1/transactions').send({
      description: 'Canteen lunch', amount: 120.5, type: 'expense', category: 'Food', date: `${month}-03`, notes: 'Lunch',
    }).expect(201);
    expect(expense.body.data).toMatchObject({ description: 'Canteen lunch', amount: 120.5, type: 'expense', category: 'food', source: 'manual' });
    expect(expense.body.data.date).toBe(`${month}-03`);
    expect(expense.body.data.id).toBeTruthy();

    await agent.post('/api/v1/transactions').send({ description: 'Allowance', amount: 1000, type: 'income', category: 'allowance', date: `${month}-04` }).expect(201);
    const filtered = await agent.get(`/api/v1/transactions?month=${month}&type=expense&page=1&limit=10`).expect(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.pagination).toMatchObject({ page: 1, limit: 10, total: 1, totalPages: 1 });

    const read = await agent.get(`/api/v1/transactions/${expense.body.data.id}`).expect(200);
    expect(read.body.data.amount).toBe(120.5);
    await agent.post('/api/v1/budgets').send({ category: 'food', limit: 100, month }).expect(201);
    const budget = await agent.get(`/api/v1/budgets?month=${month}`).expect(200);
    expect(budget.body.data[0]).toMatchObject({ category: 'food', actualSpend: 120.5, remaining: -20.5, percentUsed: 120.5 });

    const changed = await agent.patch(`/api/v1/transactions/${expense.body.data.id}`).send({ amount: 80 }).expect(200);
    expect(changed.body.data.amount).toBe(80);
    const updatedBudget = await agent.get(`/api/v1/budgets?month=${month}`).expect(200);
    expect(updatedBudget.body.data[0].actualSpend).toBe(80);

    await agent.delete(`/api/v1/transactions/${expense.body.data.id}`).expect(200);
    await agent.get(`/api/v1/transactions/${expense.body.data.id}`).expect(404);
  });

  test('preserves India calendar dates through manual entry, filtering, edits, and CSV import', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    await agent.put('/api/v1/profile').send({
      monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
      savingsTarget: 1000, timezone: 'Asia/Kolkata', riskTolerance: 'low', fixedExpenses: [],
    }).expect(200);

    const manual = await agent.post('/api/v1/transactions').send({
      description: 'December lunch', amount: 120, type: 'expense', category: 'food', date: '2026-12-01',
    }).expect(201);
    expect(manual.body.data.date).toBe('2026-12-01');
    let stored = await Transaction.findOne({ _id: manual.body.data.id, userId }).lean();
    expect(stored.date.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect((await agent.get('/api/v1/transactions?month=2026-12').expect(200)).body.data[0].date).toBe('2026-12-01');

    const edited = await agent.patch(`/api/v1/transactions/${manual.body.data.id}`).send({ date: '2026-12-02' }).expect(200);
    expect(edited.body.data.date).toBe('2026-12-02');

    const csv = Buffer.from('Date,Description,Amount,Type\n2026-12-01,Imported lunch,80,expense\n');
    await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'december.csv', contentType: 'text/csv' }).expect(201);
    stored = await Transaction.findOne({ userId, description: 'Imported lunch' }).lean();
    expect(stored.date.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    const imported = await agent.get(`/api/v1/transactions/${stored._id}`).expect(200);
    expect(imported.body.data.date).toBe('2026-12-01');
  });

  test('imports historical calendar dates and timestamps separately from import creation time', async () => {
    const { agent, userId } = await authenticatedAgent();
    const csv = Buffer.from('Date,Description,Amount,Type,Category\n2026-10-10,Canteen snack,80,expense,food\n2026-10-11T17:30:00.000Z,Late canteen snack,90,expense,food\n');
    await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'historical.csv', contentType: 'text/csv' }).expect(201);
    const rows = await Transaction.find({ userId, source: 'csv' }).sort({ date: 1 }).lean();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: new Date('2026-10-09T18:30:00.000Z'), hasPurchaseTime: false });
    expect(rows[1]).toMatchObject({ date: new Date('2026-10-11T17:30:00.000Z'), hasPurchaseTime: true });

    const report = await agent.get('/api/v1/analytics/impulse?month=2026-10').expect(200);
    const dateOnly = report.body.data.items.find((item) => item.description === 'Canteen snack');
    const timestamp = report.body.data.items.find((item) => item.description === 'Late canteen snack');
    expect(dateOnly.triggers).toContain('weekend_purchase');
    expect(dateOnly.triggers).not.toContain('late_night_entry');
    expect(timestamp.triggers).toEqual(expect.arrayContaining(['weekend_purchase', 'late_night_entry']));
  });

  test('rejects invalid amounts and hides another user transaction IDs', async () => {
    const { agent: owner } = await authenticatedAgent();
    const { agent: other } = await authenticatedAgent();
    const created = await owner.post('/api/v1/transactions').send({ description: 'Bus', amount: 30, type: 'expense', category: 'transport', date: `${currentMonth()}-02` }).expect(201);
    await owner.post('/api/v1/transactions').send({ description: 'Bad', amount: -1, type: 'expense', category: 'food', date: `${currentMonth()}-02` }).expect(422);
    await other.get(`/api/v1/transactions/${created.body.data.id}`).expect(404);
    await other.patch(`/api/v1/transactions/${created.body.data.id}`).send({ amount: 35 }).expect(404);
    await other.delete(`/api/v1/transactions/${created.body.data.id}`).expect(404);
    await owner.post('/api/v1/transactions').set('Origin', 'https://attacker.invalid').send({ description: 'Blocked', amount: 3, type: 'expense', category: 'food', date: `${currentMonth()}-02` }).expect(403);
  });

  test('imports valid CSV rows, reports invalid rows, and deduplicates retries', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    const csv = Buffer.from(`Date,Description,Amount,Type,Category\n${month}-02,Coffee,45.50,expense,Food\n${month}-03,Bus,30,expense,Transport\n${month}-04,Invalid,abc,expense,Food\n`);
    const first = await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'statement.csv', contentType: 'text/csv' })
      .expect(201);
    expect(first.body.data).toMatchObject({ imported: 2, duplicates: 0, failed: 1 });
    expect(first.body.data.errors).toEqual([{ row: 4, field: 'amount', message: expect.any(String) }]);

    const retry = await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'statement.csv', contentType: 'text/csv' })
      .expect(201);
    expect(retry.body.data).toMatchObject({ imported: 0, duplicates: 2, failed: 1 });
    expect(await Transaction.countDocuments({ userId, source: 'csv' })).toBe(2);
  });

  test('preserves two identical same-day payments and recognizes an exact file retry', async () => {
    const { agent, userId } = await authenticatedAgent();
    const month = currentMonth();
    const csv = Buffer.from(`Date,Description,Amount,Type\n${month}-11,Coffee Shop,30,expense\n${month}-11,Coffee Shop,30,expense\n`);
    const first = await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'same-payments.csv', contentType: 'text/csv' })
      .expect(201);
    expect(first.body.data).toMatchObject({ imported: 2, duplicates: 0, failed: 0 });
    expect(first.body.data.autoCategorised).toBe(2);
    expect(await Transaction.countDocuments({ userId, source: 'csv' })).toBe(2);

    const retry = await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'same-payments.csv', contentType: 'text/csv' })
      .expect(201);
    expect(retry.body.data).toMatchObject({ imported: 0, duplicates: 2, failed: 0 });
    expect(await Transaction.countDocuments({ userId, source: 'csv' })).toBe(2);
  });

  test('stable transaction fingerprints block repeats across different CSV batches', async () => {
    const { agent, userId } = await authenticatedAgent();
    const date = `${currentMonth()}-12`;
    const first = Buffer.from(`Date,Description,Amount,Type,Reference\n${date},Coffee Shop,45,expense,UTR-CAFE\n`);
    const changedFile = Buffer.from(`Date,Description,Amount,Type,Category\n${date},coffee shop,45,expense,food\n`);

    const firstImport = await agent.post('/api/v1/transactions/import')
      .attach('file', first, { filename: 'first.csv', contentType: 'text/csv' })
      .expect(201);
    expect(firstImport.body.data).toMatchObject({ imported: 1, duplicates: 0 });
    const second = await agent.post('/api/v1/transactions/import')
      .attach('file', changedFile, { filename: 'second.csv', contentType: 'text/csv' })
      .expect(201);

    expect(second.body.data).toMatchObject({ imported: 0, duplicates: 1, failed: 0 });
    expect(await Transaction.countDocuments({ userId, source: 'csv' })).toBe(1);
  });

  test('wizard confirmation rechecks duplicates and ignores the client duplicate count', async () => {
    const { agent, userId } = await authenticatedAgent();
    const date = `${currentMonth()}-06`;
    await Transaction.create({
      userId,
      description: 'Repeated bank payment',
      amountPaise: 25000,
      type: 'expense',
      category: 'food',
      date: new Date(`${date}T12:00:00.000Z`),
      source: 'manual',
      reference: 'UTR-ONE',
    });

    const confirmed = await agent.post('/api/v1/transactions/import/confirm').send({
      source: 'csv',
      skippedDuplicates: 500,
      items: [{
        date: `${date.slice(0, 7)}-${date.slice(-2)}`,
        description: 'Changed client description',
        amount: 999,
        type: 'income',
        reference: 'utr one',
      }],
    }).expect(201);
    expect(confirmed.body.data).toMatchObject({ imported: 0, duplicates: 1, failed: 0 });
    expect(await Transaction.countDocuments({ userId })).toBe(1);
  });

  test('wizard confirmation rejects ambiguous CSV dates without a selected format', async () => {
    const { agent } = await authenticatedAgent();
    await agent.post('/api/v1/transactions/import/confirm').send({
      source: 'csv',
      items: [{
        date: '2026-02-01',
        rawDate: '01/02/2026',
        description: 'Coffee',
        amount: 45,
        type: 'expense',
      }],
    }).expect(422);
  });

  test('applies configured round-ups to newly imported same-day expenses within safety limits', async () => {
    const { agent, userId } = await authenticatedAgent();
    const today = localToday();
    await agent.put('/api/v1/profile').send({
      monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
      openingBalance: 10000, openingBalanceAsOf: today, savingsTarget: 1000,
      timezone: 'Asia/Kolkata', riskTolerance: 'low', fixedExpenses: [],
    }).expect(200);
    const goal = (await agent.post('/api/v1/savings/goals').send({ name: 'Small savings', targetAmount: 500 }).expect(201)).body.data;
    await agent.put('/api/v1/savings/rules').send({
      roundUpEnabled: true, roundUpTo: 10, lowSpendStreakEnabled: false, streakDays: 3,
      dailySavingsLimit: 100, automationGoalId: goal.id, lowSpendReward: 20,
    }).expect(200);
    const csv = Buffer.from(`Date,Description,Amount,Type\n${today},Coffee,23.50,expense\n`);
    const imported = await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'today.csv', contentType: 'text/csv' })
      .expect(201);
    expect(imported.body.data).toMatchObject({ imported: 1, automaticRoundUps: { allocated: 1, skipped: 0 } });
    const transaction = await Transaction.findOne({ userId, source: 'csv' }).lean();
    expect(await SavingsEntry.countDocuments({ userId, triggerTransactionId: transaction._id, source: 'round_up' })).toBe(1);
  });

  test('requires a CSV file and rejects unsupported upload sizes or extensions', async () => {
    const { agent } = await authenticatedAgent();
    await agent.post('/api/v1/transactions/import').expect(422);
    await agent.post('/api/v1/transactions/import')
      .attach('file', Buffer.from('not csv'), { filename: 'statement.txt', contentType: 'text/plain' })
      .expect(422);
  });
});
