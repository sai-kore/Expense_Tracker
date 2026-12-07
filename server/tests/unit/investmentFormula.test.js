const { FORMULA_VERSION, futureValueOfMonthlyContributions } = require('../../utils/investmentFormula');

describe('monthly investment projection formula', () => {
  test('zero return equals contributions for end and beginning timing', () => {
    const end = futureValueOfMonthlyContributions({ monthlyAmountPaise: 50000, durationMonths: 12, annualReturnBps: 0, contributionTiming: 'end' });
    const beginning = futureValueOfMonthlyContributions({ monthlyAmountPaise: 50000, durationMonths: 12, annualReturnBps: 0, contributionTiming: 'beginning' });
    expect(end).toMatchObject({ investedAmountPaise: 600000, estimatedValuePaise: 600000, estimatedGainPaise: 0 });
    expect(beginning.estimatedValuePaise).toBe(600000);
    expect(FORMULA_VERSION).toBe('monthly-effective-rate-v1');
  });

  test('positive return grows the value and beginning contributions exceed end contributions', () => {
    const end = futureValueOfMonthlyContributions({ monthlyAmountPaise: 50000, durationMonths: 12, annualReturnBps: 800, contributionTiming: 'end' });
    const beginning = futureValueOfMonthlyContributions({ monthlyAmountPaise: 50000, durationMonths: 12, annualReturnBps: 800, contributionTiming: 'beginning' });
    expect(end.estimatedValuePaise).toBeGreaterThan(end.investedAmountPaise);
    expect(beginning.estimatedValuePaise).toBeGreaterThan(end.estimatedValuePaise);
    expect(beginning.estimatedGainPaise).toBe(beginning.estimatedValuePaise - beginning.investedAmountPaise);
  });

  test('negative returns lower value without creating a negative portfolio estimate', () => {
    const estimate = futureValueOfMonthlyContributions({ monthlyAmountPaise: 50000, durationMonths: 12, annualReturnBps: -500, contributionTiming: 'end' });
    expect(estimate.estimatedValuePaise).toBeGreaterThan(0);
    expect(estimate.estimatedValuePaise).toBeLessThan(estimate.investedAmountPaise);
    expect(estimate.estimatedGainPaise).toBeLessThan(0);
  });

  test('rejects invalid contributions, terms, rates, timings, and unsafe totals', () => {
    expect(() => futureValueOfMonthlyContributions({ monthlyAmountPaise: 0, durationMonths: 12, annualReturnBps: 0 })).toThrow();
    expect(() => futureValueOfMonthlyContributions({ monthlyAmountPaise: 100, durationMonths: 601, annualReturnBps: 0 })).toThrow();
    expect(() => futureValueOfMonthlyContributions({ monthlyAmountPaise: 100, durationMonths: 12, annualReturnBps: -10000 })).toThrow();
    expect(() => futureValueOfMonthlyContributions({ monthlyAmountPaise: 100, durationMonths: 12, annualReturnBps: 0, contributionTiming: 'daily' })).toThrow();
    expect(() => futureValueOfMonthlyContributions({ monthlyAmountPaise: Number.MAX_SAFE_INTEGER, durationMonths: 2, annualReturnBps: 0 })).toThrow(/supported money range/);
  });
});
