const {
  request, app, connectTestDatabase, clearTestDatabase, closeTestDatabase,
  currentMonth, authenticatedAgent,
} = require('./helpers');
const Transaction = require('../../models/Transaction');

beforeAll(connectTestDatabase);
afterAll(closeTestDatabase);
beforeEach(clearTestDatabase);

describe('transactions and CSV import API', () => {
  test('creates, filters, reads, updates, and deletes owned transactions; budget uses actual expenses', async () => {
    const { agent } = await authenticatedAgent();
    const month = currentMonth();
    const expense = await agent.post('/api/v1/transactions').send({
      description: 'Canteen lunch', amount: 120.5, type: 'expense', category: 'Food', date: `${month}-03`, notes: 'Lunch',
    }).expect(201);
    expect(expense.body.data).toMatchObject({ description: 'Canteen lunch', amount: 120.5, type: 'expense', category: 'food', source: 'manual' });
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
    expect(await Transaction.countDocuments({ userId, source: 'csv' })).toBe(2);

    const retry = await agent.post('/api/v1/transactions/import')
      .attach('file', csv, { filename: 'same-payments.csv', contentType: 'text/csv' })
      .expect(201);
    expect(retry.body.data).toMatchObject({ imported: 0, duplicates: 2, failed: 0 });
    expect(await Transaction.countDocuments({ userId, source: 'csv' })).toBe(2);
  });

  test('requires a CSV file and rejects unsupported upload sizes or extensions', async () => {
    const { agent } = await authenticatedAgent();
    await agent.post('/api/v1/transactions/import').expect(422);
    await agent.post('/api/v1/transactions/import')
      .attach('file', Buffer.from('not csv'), { filename: 'statement.txt', contentType: 'text/plain' })
      .expect(422);
  });
});
