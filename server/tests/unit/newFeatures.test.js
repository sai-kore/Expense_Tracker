const { computeDailyTimeline, inferAssumedIncomeDay } = require('../../services/forecast.service');
const { evaluateRuleReadiness, automationReasonMessage } = require('../../services/savings.service');
const { summarizeHealthTrend } = require('../../services/health.service');
const { computePersonalizedInsights } = require('../../services/analytics.service');

describe('Daily projected balance timeline', () => {
  test('models cash changes on individual income and bill dates', () => {
    const result = computeDailyTimeline({
      startDate: '2026-12-10',
      endDate: '2026-12-13',
      startingCashPaise: 600000, // ₹6,000
      reservedSavingsPaise: 200000, // ₹2,000
      bills: [
        { dueDate: '2026-12-11', name: 'Hostel Rent', category: 'housing', amountPaise: 500000, isEssential: true },
      ],
      incomeEvents: [
        { date: '2026-12-12', name: 'Monthly Stipend', amountPaise: 400000, estimated: true },
      ],
      discretionaryTotalPaise: 40000, // ₹100/day across 4 days
    });

    expect(result.days).toHaveLength(4);
    expect(result.days[0]).toMatchObject({ date: '2026-12-10', openingBalance: 6000, bills: 0, income: 0, estimatedDiscretionary: 100, closingBalance: 5900, isRiskDay: false });
    expect(result.days[1]).toMatchObject({ date: '2026-12-11', openingBalance: 5900, bills: 5000, closingBalance: 800, isRiskDay: true });
    expect(result.days[2]).toMatchObject({ date: '2026-12-12', openingBalance: 800, income: 4000, closingBalance: 4700, isRiskDay: false });
    expect(result.days[3]).toMatchObject({ date: '2026-12-13', closingBalance: 4600 });
    expect(result.lowestBalance).toBe(800);
    expect(result.lowestBalanceDate).toBe('2026-12-11');
    expect(result.deficitDaysCount).toBe(0);
    expect(result.eventDays).toHaveLength(2);
  });

  test('infers median income day from historical income transactions', () => {
    const day = inferAssumedIncomeDay([
      { date: '2026-09-05T06:00:00.000Z' },
      { date: '2026-10-03T06:00:00.000Z' },
      { date: '2026-11-10T06:00:00.000Z' },
    ], 'Asia/Kolkata');
    expect(day).toBe(5);
  });
});

describe('Savings automation safety readiness', () => {
  const base = {
    enabled: true,
    sampleAmountPaise: 5000,
    hasActiveGoal: true,
    goalRemainingPaise: 50000,
    dailyRemainingPaise: 10000,
    monthlyRemainingPaise: 100000,
    maxSafePaise: 20000,
  };

  test('returns ready when all safety guardrails pass', () => {
    expect(evaluateRuleReadiness(base).status).toBe('ready');
  });

  test('reports exact blocker for daily limit, monthly limit, and cash buffer', () => {
    expect(evaluateRuleReadiness({ ...base, enabled: false }).status).toBe('disabled');
    expect(evaluateRuleReadiness({ ...base, maxSafePaise: null }).blockerCode).toBe('opening_balance_missing');
    expect(evaluateRuleReadiness({ ...base, dailyRemainingPaise: 1000 }).blockerCode).toBe('daily_limit');
    expect(evaluateRuleReadiness({ ...base, monthlyRemainingPaise: 1000 }).blockerCode).toBe('monthly_limit');
    expect(evaluateRuleReadiness({ ...base, maxSafePaise: 1000 }).blockerCode).toBe('insufficient_available_cash');
    expect(automationReasonMessage('daily_limit')).toMatch(/Daily automated savings limit/i);
  });
});

describe('Financial health history trend', () => {
  test('computes delta, improving direction, average, and best month', () => {
    const summary = summarizeHealthTrend([
      { month: '2026-09', label: 'Sep 2026', score: null },
      { month: '2026-10', label: 'Oct 2026', score: 62 },
      { month: '2026-11', label: 'Nov 2026', score: 70 },
      { month: '2026-12', label: 'Dec 2026', score: 78 },
    ]);
    expect(summary).toEqual({
      deltaFromPrevious: 8,
      trendDirection: 'improving',
      bestMonth: { month: '2026-12', label: 'Dec 2026', score: 78 },
      averageScore: 70,
    });
  });

  test('handles empty scored history gracefully', () => {
    const summary = summarizeHealthTrend([{ month: '2026-12', label: 'Dec 2026', score: null }]);
    expect(summary.trendDirection).toBe('insufficient_data');
    expect(summary.bestMonth).toBeNull();
  });
});

describe('Personalized spending insights', () => {
  test('compares current pace and categories against personal baseline', () => {
    const result = computePersonalizedInsights({
      month: '2026-12',
      elapsedDays: 10,
      currentTotalPaise: 900000, // ₹9,000
      prevMonthTotalPaise: 750000, // ₹7,500
      baselineMonthTotalsPaise: [750000, 700000, 650000], // avg ₹7,000
      currentByCategory: new Map([['food', 450000], ['transport', 100000]]),
      prevByCategory: new Map([['food', 300000], ['transport', 180000]]),
      baselineByCategory: new Map([['food', 900000], ['transport', 540000]]),
      baselineCategoryMonthCount: 3,
      weekdayPattern: {
        hasData: true,
        weekdayAvgDaily: 300,
        weekendAvgDaily: 600,
        highestDayOfWeek: 'Saturday',
        weekendSharePercent: 40,
      },
    });

    expect(result.hasSufficientHistory).toBe(true);
    expect(result.pace.status).toBe('higher');
    expect(result.pace.vsLastMonthPercent).toBe(20);
    expect(result.categoryComparisons.find((c) => c.category === 'food').status).toBe('spike');
    expect(result.categoryComparisons.find((c) => c.category === 'transport').status).toBe('reduced');
    expect(result.insights.some((i) => i.type === 'pace')).toBe(true);
    expect(result.insights.some((i) => i.type === 'category_spike')).toBe(true);
    expect(result.insights.some((i) => i.type === 'category_saving')).toBe(true);
    expect(result.insights.some((i) => i.type === 'habit_pattern')).toBe(true);
  });

  test('returns onboarding insight when history is insufficient', () => {
    const result = computePersonalizedInsights({
      month: '2026-12',
      elapsedDays: 5,
      currentTotalPaise: 120000,
      prevMonthTotalPaise: 0,
      baselineMonthTotalsPaise: [0, 0, 0],
    });
    expect(result.hasSufficientHistory).toBe(false);
    expect(result.pace.status).toBe('insufficient_history');
    expect(result.insights[0].id).toBe('need-history');
  });
});
