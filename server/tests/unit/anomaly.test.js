jest.mock('../../models/Profile', () => ({ findOne: jest.fn() }));
jest.mock('../../models/Transaction', () => ({ aggregate: jest.fn(), find: jest.fn() }));
jest.mock('../../models/Alert', () => ({ findOne: jest.fn(), create: jest.fn() }));
jest.mock('../../models/Budget', () => ({ find: jest.fn() }));

const Profile = require('../../models/Profile');
const Transaction = require('../../models/Transaction');
const Alert = require('../../models/Alert');
const Budget = require('../../models/Budget');
const { findAnomalies, scoreAnomaly } = require('../../services/anomaly.service');
const alertsService = require('../../services/alerts.service');

describe('anomaly thresholds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('uses explainable ratio bands and ignores ordinary or invalid baselines', () => {
    expect(scoreAnomaly(249, 100)).toBeNull();
    expect(scoreAnomaly(250, 100)).toEqual({ ratio: 2.5, severity: 'low' });
    expect(scoreAnomaly(300, 100)).toEqual({ ratio: 3, severity: 'moderate' });
    expect(scoreAnomaly(400, 100)).toEqual({ ratio: 4, severity: 'high' });
    expect(scoreAnomaly(100, 0)).toBeNull();
  });

  test('tracks useful/incorrect feedback summary and non-impulse disclaimer', async () => {
    Profile.findOne.mockReturnValue({ select: () => ({ lean: async () => ({ timezone: 'UTC' }) }) });
    Transaction.aggregate.mockResolvedValue([{ _id: 'food', averagePaise: 10000, count: 5 }]);
    Transaction.find.mockReturnValue({
      sort: () => ({
        lean: async () => [
          { _id: 'tx1', amountPaise: 35000, category: 'food', date: new Date('2026-12-05T12:00:00Z'), anomalyFeedback: 'useful' },
          { _id: 'tx2', amountPaise: 26000, category: 'food', date: new Date('2026-12-06T12:00:00Z'), anomalyFeedback: 'incorrect' },
        ],
      }),
    });

    const result = await findAnomalies('507f1f77bcf86cd799439011', { month: '2026-12', page: 1, limit: 20 });
    expect(result.items).toHaveLength(2);
    expect(result.items.every((item) => item.evidence.length > 0 && item.reason.length > 0)).toBe(true);
    expect(result.meta.feedbackSummary).toEqual({
      useful: 1,
      incorrect: 1,
      unreviewed: 0,
      totalFlagged: 2,
      precision: 0.5,
    });
    expect(result.meta.disclaimer).toContain('not fraud or a confirmed impulse purchase');
  });

  test('alerts service skips incorrect-feedback and single-signal low-severity anomalies', async () => {
    Profile.findOne.mockReturnValue({ select: () => ({ lean: async () => ({ timezone: 'UTC', fixedExpenses: [] }) }) });
    Budget.find.mockReturnValue({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => [] }) }) }) });
    Transaction.aggregate.mockResolvedValue([{ _id: 'food', averagePaise: 10000, count: 5 }]);
    Transaction.find.mockReturnValue({
      sort: () => ({
        lean: async () => [
          { _id: 'tx-incorrect', amountPaise: 40000, category: 'food', date: new Date('2026-12-05T12:00:00Z'), anomalyFeedback: 'incorrect' },
          { _id: 'tx-low', amountPaise: 26000, category: 'food', date: new Date('2026-12-06T12:00:00Z') },
          { _id: 'tx-mod', amountPaise: 32000, category: 'food', date: new Date('2026-12-07T12:00:00Z') },
        ],
      }),
    });
    Alert.findOne.mockResolvedValue(null);
    Alert.create.mockResolvedValue({});

    const budgetService = require('../../services/budgets.service');
    const forecastService = require('../../services/forecast.service');
    const expensesService = require('../../services/expenses.service');
    const riskService = require('../../services/risk.service');
    jest.spyOn(budgetService, 'listBudgets').mockResolvedValue({ items: [] });
    jest.spyOn(forecastService, 'buildForecast').mockResolvedValue({ shortageRisk: 'low' });
    jest.spyOn(expensesService, 'listUpcoming').mockResolvedValue({ items: [] });
    jest.spyOn(riskService, 'getLiquidity').mockResolvedValue({ runwayDays: 30 });

    await alertsService.syncGeneratedAlerts('507f1f77bcf86cd799439011');
    expect(Alert.create).toHaveBeenCalledTimes(1);
    expect(Alert.create.mock.calls[0][0].dedupeKey).toBe('unusual-spend:tx-mod');
  });
});
