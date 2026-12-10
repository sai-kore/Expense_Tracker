jest.mock('../../models/Transaction', () => ({ aggregate: jest.fn() }));
jest.mock('../../models/SavingsEntry', () => ({ aggregate: jest.fn() }));

const Transaction = require('../../models/Transaction');
const SavingsEntry = require('../../models/SavingsEntry');
const { dateRangeForLocalDay } = require('../../utils/date');
const { expenseStability, monthlySavingsConsistency, ratingFor, recommendationsFor } = require('../../services/health.service');

function daysInMonth(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}

describe('financial health expense stability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('financial health ratings and recommendations', () => {
    test.each([
      [null, 'insufficient_data'],
      [39, 'needs_attention'],
      [40, 'fair'],
      [59, 'fair'],
      [60, 'good'],
      [79, 'good'],
      [80, 'strong'],
    ])('rates score %s as %s', (score, expected) => {
      expect(ratingFor(score)).toBe(expected);
    });

    test('uses the score band and lowest available factor in recommendations', () => {
      const components = {
        expenseStability: { score: 45 },
        emergencyLiquidity: { score: 80 },
      };
      const recommendations = recommendationsFor(58, 'fair', components, [], ['budgetAdherence']);

      expect(recommendations[0]).toContain('fair (58/100)');
      expect(recommendations[0]).toContain('expense stability (45/100)');
      expect(recommendations.some((item) => item.includes('missing factors'))).toBe(true);
      expect(recommendations.some((item) => item.includes('investment contribution'))).toBe(false);
    });
  });

  test('normalizes a partial current month to observed days and excludes later dates', async () => {
    const months = ['2026-10', '2026-11', '2026-12'];
    const totals = [
      daysInMonth(months[0]) * 10000,
      daysInMonth(months[1]) * 10000,
      10 * 10000,
    ];
    Transaction.aggregate
      .mockResolvedValueOnce([{ totalPaise: totals[0], count: 1 }])
      .mockResolvedValueOnce([{ totalPaise: totals[1], count: 1 }])
      .mockResolvedValueOnce([{ totalPaise: totals[2], count: 1 }]);

    const score = await expenseStability(
      '507f1f77bcf86cd799439011',
      '2026-12',
      'Asia/Kolkata',
      new Date('2026-12-10T12:00:00.000Z'),
    );

    expect(score).toBeCloseTo(100, 10);
    expect(Transaction.aggregate.mock.calls[2][0][0].$match.date.$lt)
      .toEqual(dateRangeForLocalDay('2026-12-10', 'Asia/Kolkata').endExclusive);
  });
});

describe('financial health savings consistency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns null when profile has no positive savings target', async () => {
    await expect(monthlySavingsConsistency('507f1f77bcf86cd799439011', null, '2026-12', 'Asia/Kolkata')).resolves.toBeNull();
    await expect(monthlySavingsConsistency('507f1f77bcf86cd799439011', { savingsTargetPaise: 0 }, '2026-12', 'Asia/Kolkata')).resolves.toBeNull();
  });

  test('prorates the current-month savings target by elapsed days and caps query at asOf day', async () => {
    // Target: ₹3,000/month (300000 paise). On Dec 5 (5/31 of month), prorated target is ~₹483.87.
    // Saving ₹500 (50000 paise) by Dec 5 meets 100% of the prorated target.
    SavingsEntry.aggregate
      .mockResolvedValueOnce([{ _id: 'allocation', totalPaise: 300000 }]) // Oct: 100%
      .mockResolvedValueOnce([{ _id: 'allocation', totalPaise: 150000 }]) // Nov: 50%
      .mockResolvedValueOnce([{ _id: 'allocation', totalPaise: 50000 }]); // Dec 1-5: 100% of prorated

    const score = await monthlySavingsConsistency(
      '507f1f77bcf86cd799439011',
      { savingsTargetPaise: 300000 },
      '2026-12',
      'Asia/Kolkata',
      new Date('2026-12-05T12:00:00.000Z'),
    );

    expect(score).toBeCloseTo((1 + 0.5 + 1) / 3 * 100, 10);
    expect(SavingsEntry.aggregate.mock.calls[2][0][0].$match.createdAt.$lt)
      .toEqual(dateRangeForLocalDay('2026-12-05', 'Asia/Kolkata').endExclusive);
  });

  test('compares historical completed months against the full monthly savings target', async () => {
    SavingsEntry.aggregate
      .mockResolvedValueOnce([{ _id: 'allocation', totalPaise: 300000 }]) // Aug: 100%
      .mockResolvedValueOnce([{ _id: 'allocation', totalPaise: 150000 }, { _id: 'release', totalPaise: 50000 }]) // Sep: net 100000 -> 1/3
      .mockResolvedValueOnce([{ _id: 'allocation', totalPaise: 150000 }]); // Oct: 50%

    const score = await monthlySavingsConsistency(
      '507f1f77bcf86cd799439011',
      { savingsTargetPaise: 300000 },
      '2026-10',
      'Asia/Kolkata',
      new Date('2026-12-05T12:00:00.000Z'),
    );

    expect(score).toBeCloseTo((1 + (1 / 3) + 0.5) / 3 * 100, 10);
  });
});
