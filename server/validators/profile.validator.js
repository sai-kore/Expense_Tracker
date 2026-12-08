const { z } = require('zod');
const mongoose = require('mongoose');
const { moneySchema, positiveMoneySchema, calendarDateSchema } = require('./common.validator');

const fixedExpenseSchema = z.object({
  id: z.string().refine(mongoose.isValidObjectId, 'Must be a valid expense id').optional(),
  name: z.string().trim().min(1).max(80),
  amount: positiveMoneySchema,
  category: z.string().trim().min(1).max(40),
  dueDay: z.number().int().min(1).max(31),
  isEssential: z.boolean().default(true),
}).strict();

const profileBodySchema = z.object({
  monthlyAllowance: moneySchema.default(0),
  monthlyStipend: moneySchema.default(0),
  monthlyOtherIncome: moneySchema.default(0),
  openingBalance: moneySchema.optional(),
  openingBalanceAsOf: calendarDateSchema.optional(),
  fixedExpenses: z.array(fixedExpenseSchema).max(50).default([]),
  savingsTarget: moneySchema.default(0),
  riskTolerance: z.enum(['low', 'moderate', 'high']).default('low'),
  timezone: z.string().min(1).default('Asia/Kolkata').refine((value) => {
    try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; }
  }, 'Must be a valid IANA timezone'),
}).strict().superRefine((value, ctx) => {
  if ((value.openingBalance === undefined) !== (value.openingBalanceAsOf === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['openingBalance'], message: 'openingBalance and openingBalanceAsOf must be provided together' });
  }
});

module.exports = { get: { body: z.object({}).strict(), query: z.object({}).strict() }, put: { body: profileBodySchema } };
