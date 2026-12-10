jest.mock('../../models/Profile', () => ({ findOne: jest.fn() }));
jest.mock('../../services/forecast.service', () => ({ buildForecast: jest.fn() }));
jest.mock('../../services/risk.service', () => ({ getLiquidity: jest.fn() }));
jest.mock('../../services/expenses.service', () => ({
  localDateString: jest.fn(),
  daysBetweenInclusive: jest.fn(),
}));

const Profile = require('../../models/Profile');
const forecastService = require('../../services/forecast.service');
const riskService = require('../../services/risk.service');
const expensesService = require('../../services/expenses.service');
const { runWhatIf } = require('../../services/whatif.service');
const whatIfBodySchema = require('../../validators/whatif.validator').create.body;

describe('what-if emergency overrides', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Profile.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        timezone: 'UTC',
        fixedExpenses: [],
      }),
    });
    forecastService.buildForecast.mockResolvedValue({
      predictedMonthEndCash: 900,
      expectedRemainingIncome: 0,
    });
    riskService.getLiquidity.mockResolvedValue({
      actualCash: 1000,
      reservedSavings: 0,
      upcomingPlannedBills: 450,
      upcomingEssentialExpenses: 400,
      availableToSpend: 550,
      averageDailySpend: 100,
      emergencyTarget: 400,
    });
    expensesService.localDateString.mockReturnValue('2026-12-10');
    expensesService.daysBetweenInclusive.mockReturnValue(22);
  });

  test('uses adjusted cash and essential costs for the baseline and projection', async () => {
    const result = await runWhatIf('user-id', {
      scenario: 'extra_expense',
      amount: 250,
      durationMonths: 1,
      actualCash: 2000,
      upcomingEssentialExpenses: 100,
    });

    expect(result.baseline).toMatchObject({
      actualCash: 2000,
      reservedSavings: 0,
      upcomingEssentialExpenses: 100,
      upcomingPlannedBills: 150,
      availableToSpend: 1850,
      predictedMonthEndCash: 1900,
      averageDailySpend: 100,
    });
    expect(result.projected).toMatchObject({
      actualCashEquivalent: 1750,
      availableToSpend: 1600,
      predictedMonthEndCash: 1650,
    });
  });

  test.each([
    ['extra_expense', { amount: 250, durationMonths: 1 }, { actualCashEquivalent: 750, availableToSpend: 300, predictedMonthEndCash: 650 }],
    ['income_reduction', { amount: 250, durationMonths: 1 }, { actualCashEquivalent: 750 }],
    ['allowance_delay', { amount: 500, durationMonths: 1, delayDays: 90 }, { actualCashEquivalent: 1000, predictedMonthEndCash: 400 }],
    ['savings_increase', { amount: 100, durationMonths: 3 }, { actualCashEquivalent: 1000, availableToSpend: 450, goalImpact: 300 }],
  ])('returns consistent planning outputs for %s', async (scenario, assumptions, expected) => {
    if (scenario === 'allowance_delay') {
      forecastService.buildForecast.mockResolvedValue({
        predictedMonthEndCash: 900,
        expectedRemainingIncome: 500,
      });
    }
    const result = await runWhatIf('user-id', {
      scenario,
      ...assumptions,
      actualCash: 1000,
      upcomingEssentialExpenses: 400,
    });

    expect(result.scenario).toMatchObject({ type: scenario, ...assumptions });
    expect(result.projected).toMatchObject(expected);
    expect(result.projected.estimatedRunwayDays).toBe(Number((result.projected.availableToSpend / 100).toFixed(1)));
  });

  test('accepts zero-valued overrides but rejects negative money', () => {
    const base = { scenario: 'extra_expense', amount: 1 };
    expect(whatIfBodySchema.safeParse({
      ...base, actualCash: 0, upcomingEssentialExpenses: 0,
    }).success).toBe(true);
    expect(whatIfBodySchema.safeParse({ ...base, actualCash: -1 }).success).toBe(false);
  });
});
