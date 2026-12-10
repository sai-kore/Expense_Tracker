const { z } = require('zod');
const { moneySchema, positiveMoneySchema } = require('./common.validator');

const bodySchema = z.object({
  scenario: z.enum(['extra_expense', 'income_reduction', 'allowance_delay', 'savings_increase']),
  amount: positiveMoneySchema,
  durationMonths: z.number().int().min(1).max(12).default(1),
  delayDays: z.number().int().min(1).max(90).optional(),
  actualCash: moneySchema.optional(),
  upcomingEssentialExpenses: moneySchema.optional(),
}).strict().superRefine((value, ctx) => {
  if (value.delayDays !== undefined && value.scenario !== 'allowance_delay') {
    ctx.addIssue({ code: 'custom', path: ['delayDays'], message: 'delayDays is only valid for allowance_delay' });
  }
});
module.exports = { create: { body: bodySchema } };
