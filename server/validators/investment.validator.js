const { z } = require('zod');
const { objectIdSchema, pageSchema, limitSchema, positiveMoneySchema, calendarDateSchema } = require('./common.validator');

const createBody = z.object({
  monthlyAmount: positiveMoneySchema,
  durationMonths: z.number().int().min(1).max(600),
  optionId: z.enum(['index_fund', 'liquid_fund', 'digital_gold']),
  scenario: z.enum(['conservative', 'moderate', 'optimistic']),
  contributionTiming: z.enum(['beginning', 'end']).default('end'),
}).strict();
const compareBody = z.object({
  monthlyAmount: positiveMoneySchema,
  durationMonths: z.number().int().min(1).max(600),
  optionId: z.enum(['index_fund', 'liquid_fund', 'digital_gold']).optional(),
  scenario: z.enum(['conservative', 'moderate', 'optimistic']).optional(),
  contributionTiming: z.enum(['beginning', 'end']).default('end'),
}).strict().superRefine((value, ctx) => {
  if (Boolean(value.optionId) !== Boolean(value.scenario)) {
    ctx.addIssue({ code: 'custom', message: 'optionId and scenario must be provided together' });
  }
});
const holdingCreateBody = z.object({
  label: z.string().trim().min(1).max(80),
  assetType: z.enum(['equity', 'debt', 'gold', 'other']),
  currentValue: positiveMoneySchema,
  note: z.string().trim().max(300).optional().default(''),
}).strict();
const holdingUpdateBody = holdingCreateBody.partial().strict().refine((value) => Object.keys(value).length > 0, 'At least one holding field must be provided');
const listQuery = z.object({
  page: pageSchema.default(1),
  limit: limitSchema.default(20),
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
  optionId: z.enum(['index_fund', 'liquid_fund', 'digital_gold']).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.from && value.to && value.from > value.to) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'to must be on or after from' });
  }
});

module.exports = {
  options: { query: z.object({}).strict(), body: z.object({}).strict() },
  create: { body: createBody },
  compare: { body: compareBody },
  list: { query: listQuery },
  get: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
  remove: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
  holdingsList: { query: z.object({ page: pageSchema.default(1), limit: limitSchema.default(20) }).strict(), body: z.object({}).strict() },
  holdingCreate: { body: holdingCreateBody },
  holdingUpdate: { params: z.object({ id: objectIdSchema }).strict(), body: holdingUpdateBody },
  holdingRemove: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
};
