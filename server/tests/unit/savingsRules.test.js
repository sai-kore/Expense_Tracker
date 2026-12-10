const savingsValidators = require('../../validators/savings.validator');
const { weeklyContributionPeriod } = require('../../services/savings.service');

describe('weekly savings rules', () => {
  test('uses the same idempotency key from Monday through Sunday in a calendar week', () => {
    const monday = weeklyContributionPeriod('2026-03-02');
    const sunday = weeklyContributionPeriod('2026-03-08');

    expect(monday).toEqual({
      weekStart: '2026-03-02',
      idempotencyKey: 'auto-weekly-contribution:2026-03-02',
    });
    expect(sunday).toEqual(monday);
    expect(weeklyContributionPeriod('2026-03-09').idempotencyKey).not.toBe(monday.idempotencyKey);
  });

  test('requires an idempotency key for a weekly allocation', () => {
    const base = { goalId: '665000000000000000000020', amount: 25, source: 'weekly_contribution' };

    expect(savingsValidators.createAllocation.body.safeParse(base).success).toBe(false);
    expect(savingsValidators.createAllocation.body.safeParse({
      ...base,
      idempotencyKey: 'auto-weekly-contribution:2026-03-02',
    }).success).toBe(true);
  });

  test('requires a positive configured amount when weekly contributions are enabled', () => {
    const base = {
      roundUpEnabled: false,
      roundUpTo: 10,
      lowSpendStreakEnabled: false,
      streakDays: 3,
      dailySavingsLimit: 100,
      weeklyContributionEnabled: true,
    };

    expect(savingsValidators.putRules.body.safeParse({ ...base, weeklyContributionAmount: 0 }).success).toBe(false);
    expect(savingsValidators.putRules.body.safeParse({ ...base, weeklyContributionAmount: 25 }).success).toBe(true);
  });
});
