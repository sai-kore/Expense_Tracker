const { z } = require('zod');
const mongoose = require('mongoose');
const { parseCalendarDate } = require('../utils/date');
const { rupeesToPaise } = require('../utils/money');

const objectIdSchema = z.string().refine(mongoose.isValidObjectId, 'Must be a valid MongoDB ObjectId');
const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must use YYYY-MM format');
const calendarDateSchema = z.string().refine((value) => {
  try { parseCalendarDate(value); return true; } catch { return false; }
}, 'Must be a valid YYYY-MM-DD date');
const moneySchema = z.number().finite().refine((value) => {
  try { rupeesToPaise(value, { allowZero: true }); return true; } catch { return false; }
}, 'Must be a non-negative amount with at most two decimal places');
const positiveMoneySchema = z.number().finite().refine((value) => {
  try { rupeesToPaise(value); return true; } catch { return false; }
}, 'Must be a positive amount with at most two decimal places');
const paginationQuerySchema = z.object({ page: pageSchema, limit: limitSchema }).strict();

module.exports = { objectIdSchema, pageSchema, limitSchema, monthSchema, calendarDateSchema, moneySchema, positiveMoneySchema, paginationQuerySchema };
