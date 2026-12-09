const { z } = require('zod');
const { monthSchema, pageSchema, limitSchema, positiveMoneySchema, objectIdSchema } = require('./common.validator');
const { parseCalendarDate } = require('../utils/date');

const transactionDateSchema = z.string().refine((value) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    try { parseCalendarDate(value); return true; } catch { return false; }
  }
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}, 'Must be a valid ISO 8601 date or timestamp').refine((value) => {
  const date = new Date(value);
  const fiveYearsAhead = new Date();
  fiveYearsAhead.setUTCFullYear(fiveYearsAhead.getUTCFullYear() + 5);
  return date <= fiveYearsAhead;
}, 'Date cannot be more than five years in the future');

const createBody = z.object({
  description: z.string().trim().min(1).max(160),
  amount: positiveMoneySchema,
  type: z.enum(['income', 'expense']),
  category: z.string().trim().min(1).max(40).transform((value) => value.toLowerCase()).optional(),
  spendingIntent: z.enum(['planned', 'impulse']).nullable().optional(),
  date: transactionDateSchema,
  notes: z.string().max(500).optional().default(''),
  source: z.literal('manual').optional(),
}).strict();

const updateBody = z.object({
  description: z.string().trim().min(1).max(160).optional(),
  amount: positiveMoneySchema.optional(),
  type: z.enum(['income', 'expense']).optional(),
  category: z.string().trim().min(1).max(40).transform((value) => value.toLowerCase()).optional(),
  spendingIntent: z.enum(['planned', 'impulse']).nullable().optional(),
  date: transactionDateSchema.optional(),
  notes: z.string().max(500).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');

const querySchema = z.object({
  page: pageSchema.default(1),
  limit: limitSchema.default(20),
  type: z.enum(['income', 'expense']).optional(),
  category: z.string().trim().min(1).max(40).transform((value) => value.toLowerCase()).optional(),
  month: monthSchema.optional(),
  from: z.string().refine((value) => { try { parseCalendarDate(value); return true; } catch { return false; } }, 'Must use a valid YYYY-MM-DD date').optional(),
  to: z.string().refine((value) => { try { parseCalendarDate(value); return true; } catch { return false; } }, 'Must use a valid YYYY-MM-DD date').optional(),
  sort: z.enum(['recent', 'oldest']).default('recent'),
}).strict().superRefine((value, ctx) => {
  if (value.month && (value.from || value.to)) ctx.addIssue({ code: 'custom', path: ['month'], message: 'month cannot be combined with from or to' });
  if (value.from && value.to && value.from > value.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'to must be on or after from' });
});

module.exports = {
  create: { body: createBody },
  list: { query: querySchema },
  get: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
  update: { params: z.object({ id: objectIdSchema }).strict(), body: updateBody },
  remove: { params: z.object({ id: objectIdSchema }).strict(), query: z.object({}).strict(), body: z.object({}).strict() },
};
