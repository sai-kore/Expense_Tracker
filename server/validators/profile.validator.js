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
  recurrence: z.enum(['monthly', 'quarterly', 'yearly']).default('monthly'),
  dueMonth: z.number().int().min(1).max(12).optional(),
  isActive: z.boolean().default(true),
}).strict();
const riskAssessmentSchema = z.object({
  incomeRegularity: z.enum(['regular', 'variable', 'irregular']),
  monthlyEssentialExpenses: moneySchema,
  existingSavings: moneySchema,
  investmentHorizonMonths: z.number().int().min(1).max(600),
  lossComfort: z.enum(['low', 'moderate', 'high']),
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
  riskAssessment: riskAssessmentSchema.optional(),
  timezone: z.string().min(1).default('Asia/Kolkata').refine((value) => {
    try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; }
  }, 'Must be a valid IANA timezone'),
}).strict().superRefine((value, ctx) => {
  if ((value.openingBalance === undefined) !== (value.openingBalanceAsOf === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['openingBalance'], message: 'openingBalance and openingBalanceAsOf must be provided together' });
  }
  value.fixedExpenses.forEach((expense, index) => {
    if (expense.recurrence !== 'monthly' && expense.dueMonth === undefined) {
      ctx.addIssue({ code: 'custom', path: ['fixedExpenses', index, 'dueMonth'], message: 'dueMonth is required for quarterly and yearly expenses' });
    }
  });
});

module.exports = { get: { body: z.object({}).strict(), query: z.object({}).strict() }, put: { body: profileBodySchema } };
