const { eventDate, transactionDto } = require('../../services/transactions.service');

describe('transaction calendar dates', () => {
  test('serializes a date-only transaction using the profile timezone calendar day', () => {
    const timezone = 'Asia/Kolkata';
    const event = eventDate('2026-03-02', timezone);
    const result = transactionDto({
      _id: 'transaction-id',
      description: 'Canteen lunch',
      amountPaise: 12000,
      type: 'expense',
      category: 'food',
      date: event.date,
      createdAt: new Date('2026-03-02T06:00:00.000Z'),
    }, timezone);

    expect(event.date.toISOString()).toBe('2026-03-01T18:30:00.000Z');
    expect(event.hasPurchaseTime).toBe(false);
    expect(result.date).toBe('2026-03-02');
  });

  test('serializes instants according to the requested timezone', () => {
    const event = eventDate('2026-03-02T00:00:00.000Z', 'America/Los_Angeles');
    const result = transactionDto({
      _id: 'transaction-id',
      amountPaise: 100,
      createdAt: new Date('2026-03-02T06:00:00.000Z'),
      date: event.date,
    }, 'America/Los_Angeles');

    expect(result.date).toBe('2026-03-01');
    expect(event.hasPurchaseTime).toBe(true);
  });
});
