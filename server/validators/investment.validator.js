const { z } = require('zod');
const { objectIdSchema, pageSchema, limitSchema, positiveMoneySchema, calendarDateSchema } = require('./common.validator');

const createBody = z.object({
  monthlyAmount: positiveMoneySchema,
  durationMonths: z.number().int().min(1).max(600),
  optionId: z.enum(['index_fund', 'liquid_fund', 'digital_gold']),
  scenario: z.enum(['conservative', 'moderate', 'optimistic']),
  contributionTiming: z.enum(['beginning', 'end']).default('end'),
}).strict();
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
  list: { query: listQuery },
  get: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
  remove: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
};
