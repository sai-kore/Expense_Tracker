const { z } = require('zod');
const { objectIdSchema, pageSchema, limitSchema, monthSchema, positiveMoneySchema } = require('./common.validator');

const categorySchema = z.string().trim().min(1).max(40).transform((value) => value.toLowerCase());
const budgetCreateSchema = z.object({
  category: categorySchema,
  limit: positiveMoneySchema,
  month: monthSchema,
}).strict();
const budgetPatchSchema = z.object({
  category: categorySchema.optional(),
  limit: positiveMoneySchema.optional(),
  month: monthSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');

module.exports = {
  list: { query: z.object({ month: monthSchema.optional(), page: pageSchema.default(1), limit: limitSchema.default(20) }).strict() },
  create: { body: budgetCreateSchema },
  update: { params: z.object({ id: objectIdSchema }).strict(), body: budgetPatchSchema },
  remove: { params: z.object({ id: objectIdSchema }).strict(), body: z.object({}).strict() },
};
