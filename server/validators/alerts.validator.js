const { z } = require('zod');
const { pageSchema, limitSchema, objectIdSchema } = require('./common.validator');
module.exports = {
  list: { query: z.object({
    page: pageSchema.default(1), limit: limitSchema.default(20),
    unread: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
    type: z.enum(['budget_threshold', 'unusual_spend', 'cash_shortage', 'upcoming_expense', 'savings_hint', 'liquidity_risk']).optional(),
    severity: z.enum(['low', 'moderate', 'high']).optional(),
  }).strict() },
  read: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
  remove: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
};
