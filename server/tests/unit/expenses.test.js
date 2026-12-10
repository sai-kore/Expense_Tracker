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

  test('schedules active quarterly and yearly expenses at their due dates and scales monthly amounts', () => {
    const recurringProfile = {
      fixedExpenses: [
        { _id: 'quarterly', name: 'Transport pass', amountPaise: 20000, dueDay: 15, dueMonth: 1, recurrence: 'quarterly', isEssential: true, isActive: true },
        { _id: 'yearly', name: 'Course renewal', amountPaise: 10000, dueDay: 8, dueMonth: 2, recurrence: 'yearly', isEssential: false, isActive: true },
        { _id: 'inactive', name: 'Old plan', amountPaise: 50000, dueDay: 1, isEssential: true, isActive: false },
      ],
    };
    expect(occurrences(recurringProfile, '2026-01-01', '2026-12-31', false)).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourcePlanId: 'quarterly', dueDate: '2026-01-15', amount: 600 }),
      expect.objectContaining({ sourcePlanId: 'quarterly', dueDate: '2026-04-15', amount: 600 }),
      expect.objectContaining({ sourcePlanId: 'yearly', dueDate: '2026-02-08', amount: 1200 }),
    ]));
    expect(occurrences(recurringProfile, '2026-01-01', '2026-12-31', false)).toHaveLength(5);
  });
});
