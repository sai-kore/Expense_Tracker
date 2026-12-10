const { z } = require('zod');
const { objectIdSchema, pageSchema, limitSchema, positiveMoneySchema, calendarDateSchema } = require('./common.validator');

const goalCreate = z.object({
  name: z.string().trim().min(1).max(80),
  targetAmount: positiveMoneySchema,
  deadline: calendarDateSchema.optional(),
}).strict();
const goalUpdate = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  targetAmount: positiveMoneySchema.optional(),
  deadline: z.union([calendarDateSchema, z.null()]).optional(),
  status: z.enum(['active', 'completed', 'archived']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');
const roundUpToSchema = z.union([z.literal(1), z.literal(5), z.literal(10), z.literal(50), z.literal(100)]);
const rulesBody = z.object({
  roundUpEnabled: z.boolean(),
  roundUpTo: roundUpToSchema,
  lowSpendStreakEnabled: z.boolean(),
  streakDays: z.number().int().min(2).max(30),
  weeklyContributionEnabled: z.boolean().optional(),
  weeklyContributionAmount: z.number().finite().min(0).refine((value) => {
    try { require('../utils/money').rupeesToPaise(value, { allowZero: true }); return true; } catch { return false; }
  }, 'Must be a non-negative amount with at most two decimal places').optional(),
  dailySavingsLimit: z.number().finite().refine((value) => {
    try { require('../utils/money').rupeesToPaise(value, { allowZero: true }); return true; } catch { return false; }
  }, 'Must be a non-negative amount with at most two decimal places'),
  monthlySavingsLimit: z.number().finite().refine((value) => {
    try { require('../utils/money').rupeesToPaise(value, { allowZero: true }); return true; } catch { return false; }
  }, 'Must be a non-negative amount with at most two decimal places').optional(),
  automationGoalId: objectIdSchema.nullable().optional(),
  lowSpendReward: positiveMoneySchema.optional().default(20),
}).strict().superRefine((value, ctx) => {
  if (value.weeklyContributionEnabled && value.weeklyContributionAmount === 0) {
    ctx.addIssue({ code: 'custom', path: ['weeklyContributionAmount'], message: 'Must be greater than zero when weekly contributions are enabled' });
  }
});
const createAllocation = z.object({
  goalId: objectIdSchema,
  amount: positiveMoneySchema,
  source: z.enum(['round_up', 'low_spend_streak', 'weekly_contribution', 'manual', 'surplus_recommendation']),
  transactionId: z.union([objectIdSchema, z.null()]).optional(),
  note: z.string().trim().max(300).optional().default(''),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.source === 'round_up' && !value.transactionId) ctx.addIssue({ code: 'custom', path: ['transactionId'], message: 'transactionId is required for round_up allocations' });
  if (value.source !== 'round_up' && value.transactionId) ctx.addIssue({ code: 'custom', path: ['transactionId'], message: 'transactionId is only supported for round_up allocations' });
  if (value.source === 'round_up' && value.idempotencyKey) ctx.addIssue({ code: 'custom', path: ['idempotencyKey'], message: 'Round-up idempotency is keyed by transactionId' });
  if (['low_spend_streak', 'weekly_contribution', 'surplus_recommendation'].includes(value.source) && !value.idempotencyKey) ctx.addIssue({ code: 'custom', path: ['idempotencyKey'], message: 'idempotencyKey is required for this allocation source' });
});
const releaseSavings = z.object({
  goalId: objectIdSchema, amount: positiveMoneySchema,
  note: z.string().trim().max(300).optional().default(''),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
}).strict();
const entriesQuery = z.object({
  page: pageSchema.default(1), limit: limitSchema.default(20),
  goalId: objectIdSchema.optional(), kind: z.enum(['allocation', 'release', 'reversal']).optional(),
  source: z.enum(['round_up', 'low_spend_streak', 'weekly_contribution', 'manual', 'surplus_recommendation', 'release', 'reversal']).optional(),
  from: calendarDateSchema.optional(), to: calendarDateSchema.optional(),
}).strict().superRefine((value, ctx) => {
  if (value.from && value.to && value.from > value.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'to must be on or after from' });
});

module.exports = {
  overview: {
    query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }).strict(),
    body: z.object({}).strict(),
  },
  listGoals: { query: z.object({ page: pageSchema.default(1), limit: limitSchema.default(20) }).strict() },
  createGoal: { body: goalCreate },
  updateGoal: { params: z.object({ id: objectIdSchema }).strict(), body: goalUpdate },
  removeGoal: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
  getRules: { query: z.object({}).strict(), body: z.object({}).strict() },
  putRules: { body: rulesBody },
  createAllocation: { body: createAllocation },
  releaseSavings: { body: releaseSavings },
  listEntries: { query: entriesQuery },
  getEntry: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
  streakCheck: { query: z.object({}).strict(), body: z.object({}).strict() },
  automationSafety: {
    query: z.object({
      status: z.enum(['allowed', 'skipped']).optional(),
      ruleType: z.enum(['round_up', 'low_spend_streak', 'weekly_contribution']).optional(),
      limit: z.coerce.number().int().min(1).max(50).optional(),
    }).strict(),
  },
};
