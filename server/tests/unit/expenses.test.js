const { occurrences, sumUpcomingEssential } = require('../../services/expenses.service');

describe('planned fixed expense occurrences', () => {
  const profile = {
    fixedExpenses: [
      { _id: 'essential', name: 'Hostel', amountPaise: 300000, dueDay: 31, isEssential: true, category: 'housing' },
      { _id: 'optional', name: 'Streaming', amountPaise: 20000, dueDay: 2, isEssential: false, category: 'entertainment' },
    ],
  };

  test('clamps due days to month-end and excludes optional plans when requested', () => {
    const rows = occurrences(profile, '2026-02-01', '2026-02-28', true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sourcePlanId: 'essential', dueDate: '2026-02-28', status: 'planned' });
  });

  test('sums essential occurrences efficiently across a date span', async () => {
    await expect(sumUpcomingEssential(profile, '2026-02-01', '2026-03-31')).resolves.toBe(600000);
  });
});
