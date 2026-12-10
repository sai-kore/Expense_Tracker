const { eventDate, transactionDto } = require('../../services/transactions.service');

describe('transaction calendar dates', () => {
  test('serializes a date-only transaction using the profile timezone calendar day', () => {
    const timezone = 'Asia/Kolkata';
    const date = eventDate('2026-03-02', timezone);
    const result = transactionDto({
      _id: 'transaction-id',
      description: 'Canteen lunch',
      amountPaise: 12000,
      type: 'expense',
      category: 'food',
      date,
      createdAt: new Date('2026-03-02T06:00:00.000Z'),
    }, timezone);

    expect(date.toISOString()).toBe('2026-03-01T18:30:00.000Z');
    expect(result.date).toBe('2026-03-02');
  });

  test('serializes instants according to the requested timezone', () => {
    const result = transactionDto({
      _id: 'transaction-id',
      amountPaise: 100,
      createdAt: new Date('2026-03-02T06:00:00.000Z'),
      date: new Date('2026-03-02T00:00:00.000Z'),
    }, 'America/Los_Angeles');

    expect(result.date).toBe('2026-03-01');
  });
});
