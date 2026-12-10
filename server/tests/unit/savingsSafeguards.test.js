const mongoose = require('mongoose');
const SavingsRule = require('../../models/SavingsRule');
const SavingsEntry = require('../../models/SavingsEntry');
const SavingsGoal = require('../../models/SavingsGoal');
const Transaction = require('../../models/Transaction');
const Profile = require('../../models/Profile');
const riskService = require('../../services/risk.service');
const forecastService = require('../../services/forecast.service');
const savingsService = require('../../services/savings.service');
const transactionsService = require('../../services/transactions.service');
const savingsValidators = require('../../validators/savings.validator');

describe('savings safeguards: monthly limit, liquidity protection, and reversals', () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const goalId = new mongoose.Types.ObjectId().toString();

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('SavingsRule defaults monthlySavingsLimitPaise to 300000 and validator accepts configurable limits', () => {
    const rule = new SavingsRule({ userId });
    expect(rule.monthlySavingsLimitPaise).toBe(300000);

    const base = {
      roundUpEnabled: true,
      roundUpTo: 10,
      lowSpendStreakEnabled: false,
      streakDays: 3,
      dailySavingsLimit: 100,
    };
    expect(savingsValidators.putRules.body.safeParse({ ...base, monthlySavingsLimit: 5000 }).success).toBe(true);
    expect(savingsValidators.putRules.body.safeParse({ ...base, monthlySavingsLimit: 0 }).success).toBe(true);
    expect(savingsValidators.putRules.body.safeParse({ ...base, monthlySavingsLimit: -1 }).success).toBe(false);
    expect(savingsValidators.putRules.body.safeParse({ ...base, monthlySavingsLimit: 10.123 }).success).toBe(false);
  });

  test('SavingsEntry validates reversal entries and defaults roundUpRevision to 0', async () => {
    const txId = new mongoose.Types.ObjectId();
    const origId = new mongoose.Types.ObjectId();

    const roundUp = new SavingsEntry({
      userId, goalId, kind: 'allocation', amountPaise: 650, source: 'round_up', triggerTransactionId: txId,
    });
    await expect(roundUp.validate()).resolves.toBeUndefined();
    expect(roundUp.roundUpRevision).toBe(0);

    const validReversal = new SavingsEntry({
      userId, goalId, kind: 'reversal', amountPaise: 650, source: 'reversal', triggerTransactionId: txId, reversedEntryId: origId,
    });
    await expect(validReversal.validate()).resolves.toBeUndefined();

    const invalidReversal = new SavingsEntry({
      userId, goalId, kind: 'reversal', amountPaise: 650, source: 'round_up', triggerTransactionId: txId,
    });
    await expect(invalidReversal.validate()).rejects.toBeDefined();

    const invalidAlloc = new SavingsEntry({
      userId, goalId, kind: 'allocation', amountPaise: 650, source: 'reversal',
    });
    await expect(invalidAlloc.validate()).rejects.toBeDefined();
  });

  test('enforces monthlySavingsLimitPaise for automated sources without blocking manual allocations', async () => {
    jest.spyOn(Profile, 'findOne').mockReturnValue({ lean: async () => ({ timezone: 'Asia/Kolkata' }) });
    jest.spyOn(SavingsGoal, 'findOne').mockResolvedValue({
      _id: goalId, userId, name: 'Laptop', targetAmountPaise: 500000, status: 'active', save: jest.fn(),
    });
    jest.spyOn(SavingsRule, 'findOne').mockReturnValue({
      lean: async () => ({
        userId,
        roundUpEnabled: true,
        roundUpToPaise: 1000,
        weeklyContributionEnabled: true,
        weeklyContributionAmountPaise: 10000,
        dailySavingsLimitPaise: 20000,
        monthlySavingsLimitPaise: 15000,
      }),
    });
    jest.spyOn(SavingsEntry, 'aggregate')
      // balancesByGoal
      .mockResolvedValueOnce([{ _id: goalId, balancePaise: 0 }])
      // totalReserved
      .mockResolvedValueOnce([{ balancePaise: 10000 }])
      // daily used (0)
      .mockResolvedValueOnce([{ totalPaise: 0 }])
      // monthly used (10000 -> only 5000 left of 15000)
      .mockResolvedValueOnce([{ totalPaise: 10000 }]);

    const { idempotencyKey } = savingsService.weeklyContributionPeriod(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
    );

    await expect(savingsService.createAllocation(userId, {
      goalId,
      amount: 100,
      source: 'weekly_contribution',
      idempotencyKey,
    })).rejects.toMatchObject({ statusCode: 409, code: 'MONTHLY_SAVINGS_LIMIT' });

    // Manual allocation is not blocked by monthly automated limit
    jest.spyOn(SavingsEntry, 'aggregate')
      .mockResolvedValueOnce([{ _id: goalId, balancePaise: 0 }])
      .mockResolvedValueOnce([{ balancePaise: 10000 }]);
    jest.spyOn(forecastService, 'getActualCash').mockResolvedValue(100000);
    const createdEntry = {
      _id: new mongoose.Types.ObjectId(),
      userId, goalId, kind: 'allocation', amountPaise: 10000, source: 'manual',
      createdAt: new Date(), note: 'Manual top-up',
    };
    jest.spyOn(SavingsEntry, 'create').mockResolvedValue(createdEntry);

    const manual = await savingsService.createAllocation(userId, {
      goalId, amount: 100, source: 'manual', note: 'Manual top-up',
    });
    expect(manual.entry).toMatchObject({ amount: 100, source: 'manual' });
  });

  test('protects essential expenses and risk reserves via riskService.getLiquidity before autoRoundUp', async () => {
    const txId = new mongoose.Types.ObjectId();
    jest.spyOn(SavingsRule, 'findOne').mockReturnValue({
      lean: async () => ({
        userId,
        roundUpEnabled: true,
        roundUpToPaise: 1000,
        dailySavingsLimitPaise: 10000,
        monthlySavingsLimitPaise: 300000,
        automationGoalId: goalId,
      }),
    });
    jest.spyOn(SavingsEntry, 'find').mockReturnValue({
      select: () => ({ lean: async () => [] }),
    });
    jest.spyOn(SavingsGoal, 'findOne').mockResolvedValue({
      _id: goalId, userId, name: 'Emergency', targetAmountPaise: 100000, status: 'active', save: jest.fn(),
    });
    jest.spyOn(SavingsEntry, 'aggregate')
      .mockResolvedValueOnce([{ _id: goalId, balancePaise: 0 }])
      .mockResolvedValueOnce([{ totalPaise: 0 }])
      .mockResolvedValueOnce([{ totalPaise: 0 }]);
    jest.spyOn(Profile, 'findOne').mockReturnValue({ lean: async () => ({ timezone: 'Asia/Kolkata' }) });
    // Actual cash is ₹10,000, reserved ₹1,000, but upcoming bills + risk reserve leave only ₹2 safely available
    jest.spyOn(riskService, 'getLiquidity').mockResolvedValue({
      actualCash: 10000,
      reservedSavings: 1000,
      maxSafeMonthlyInvestment: 2,
    });

    const result = await savingsService.autoRoundUpForTransaction(userId, {
      _id: txId,
      type: 'expense',
      amountPaise: 2350, // ₹6.50 round-up > ₹2 safely available
      date: new Date(),
    });

    expect(result).toEqual({ status: 'skipped', reason: 'insufficient_available_cash' });
  });

  test('reverses linked round-up on transaction update and re-allocates if updated expense still qualifies', async () => {
    const txId = new mongoose.Types.ObjectId();
    const origEntryId = new mongoose.Types.ObjectId();
    const reversalEntryId = new mongoose.Types.ObjectId();
    const newEntryId = new mongoose.Types.ObjectId();
    const txDate = new Date();
    const txDoc = {
      _id: txId,
      userId,
      description: 'Coffee',
      amountPaise: 2350,
      type: 'expense',
      category: 'food',
      date: txDate,
      hasPurchaseTime: true,
      source: 'manual',
      categorySource: 'user',
      createdAt: txDate,
      save: jest.fn().mockResolvedValue(true),
    };

    jest.spyOn(Profile, 'findOne').mockReturnValue({
      select: () => ({ lean: async () => ({ timezone: 'Asia/Kolkata' }) }),
      lean: async () => ({ timezone: 'Asia/Kolkata' }),
    });
    jest.spyOn(Transaction, 'findOne').mockResolvedValue(txDoc);
    jest.spyOn(SavingsEntry, 'find')
      // 1st call: inside reverseSavingsForTransaction
      .mockReturnValueOnce({
        sort: () => ({
          lean: async () => [{
            _id: origEntryId, userId, goalId, kind: 'allocation', source: 'round_up', amountPaise: 650, triggerTransactionId: txId,
          }],
        }),
      })
      // 2nd call: inside autoRoundUpForTransaction
      .mockReturnValueOnce({
        select: () => ({
          lean: async () => [
            { _id: origEntryId, kind: 'allocation', source: 'round_up', amountPaise: 650 },
            { _id: reversalEntryId, kind: 'reversal', source: 'reversal', amountPaise: 650, reversedEntryId: origEntryId },
          ],
        }),
      });
    jest.spyOn(SavingsGoal, 'findOne').mockResolvedValue({
      _id: goalId, userId, name: 'Laptop', targetAmountPaise: 100000, status: 'active', save: jest.fn(),
    });
    jest.spyOn(SavingsRule, 'findOne').mockReturnValue({
      lean: async () => ({
        userId, roundUpEnabled: true, roundUpToPaise: 1000,
        dailySavingsLimitPaise: 10000, monthlySavingsLimitPaise: 300000, automationGoalId: goalId,
      }),
    });
    jest.spyOn(SavingsEntry, 'aggregate')
      .mockResolvedValueOnce([{ _id: goalId, balancePaise: 0 }])
      .mockResolvedValueOnce([{ totalPaise: 0 }])
      .mockResolvedValueOnce([{ totalPaise: 0 }]);
    jest.spyOn(riskService, 'getLiquidity').mockResolvedValue({
      actualCash: 10000, reservedSavings: 0, maxSafeMonthlyInvestment: 5000,
    });
    const createSpy = jest.spyOn(SavingsEntry, 'create')
      .mockResolvedValueOnce({
        _id: reversalEntryId, userId, goalId, kind: 'reversal', amountPaise: 650, source: 'reversal',
        triggerTransactionId: txId, reversedEntryId: origEntryId, createdAt: new Date(), note: 'Source transaction updated',
      })
      .mockResolvedValueOnce({
        _id: newEntryId, userId, goalId, kind: 'allocation', amountPaise: 550, source: 'round_up',
        triggerTransactionId: txId, roundUpRevision: 1, createdAt: new Date(), note: 'Automatic expense round-up',
      });

    const updated = await transactionsService.updateTransaction(userId, txId.toString(), { amount: 24.5 });

    expect(createSpy).toHaveBeenNthCalledWith(1, expect.objectContaining({
      kind: 'reversal', source: 'reversal', amountPaise: 650, reversedEntryId: origEntryId, triggerTransactionId: txId,
    }));
    expect(createSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({
      kind: 'allocation', source: 'round_up', amountPaise: 550, triggerTransactionId: txId, roundUpRevision: 1,
    }));
    expect(updated.reversedSavings).toHaveLength(1);
    expect(updated.reversedSavings[0]).toMatchObject({ kind: 'reversal', amount: 6.5, reversedEntryId: origEntryId.toString() });
    expect(updated.automaticSavings).toMatchObject({ status: 'allocated', amount: 5.5 });
  });

  test('reverses linked savings entries when deleting a transaction', async () => {
    const txId = new mongoose.Types.ObjectId();
    const origEntryId = new mongoose.Types.ObjectId();
    const reversalEntryId = new mongoose.Types.ObjectId();
    jest.spyOn(Transaction, 'findOne').mockResolvedValue({ _id: txId, userId });
    jest.spyOn(Transaction, 'deleteOne').mockResolvedValue({ deletedCount: 1 });
    jest.spyOn(SavingsEntry, 'find').mockReturnValue({
      sort: () => ({
        lean: async () => [{
          _id: origEntryId, userId, goalId, kind: 'allocation', source: 'round_up', amountPaise: 650, triggerTransactionId: txId,
        }],
      }),
    });
    jest.spyOn(SavingsGoal, 'findOne').mockResolvedValue({
      _id: goalId, userId, name: 'Laptop', targetAmountPaise: 1000, status: 'completed', save: jest.fn(),
    });
    jest.spyOn(SavingsEntry, 'aggregate').mockResolvedValueOnce([{ _id: goalId, balancePaise: 350 }]);
    jest.spyOn(SavingsEntry, 'create').mockResolvedValueOnce({
      _id: reversalEntryId, userId, goalId, kind: 'reversal', amountPaise: 650, source: 'reversal',
      triggerTransactionId: txId, reversedEntryId: origEntryId, createdAt: new Date(), note: 'Source transaction deleted',
    });

    const deleted = await transactionsService.deleteTransaction(userId, txId.toString());

    expect(deleted.deleted).toBe(true);
    expect(deleted.reversedSavings).toHaveLength(1);
    expect(deleted.reversedSavings[0]).toMatchObject({ kind: 'reversal', amount: 6.5, reversedEntryId: origEntryId.toString() });
  });
});
