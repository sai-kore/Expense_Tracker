const { z } = require('zod');
const { monthSchema, pageSchema, limitSchema } = require('./common.validator');
const { parseCalendarDate } = require('../utils/date');

const dateSchema = z.string().refine((value) => { try { parseCalendarDate(value); return true; } catch { return false; } }, 'Must be a valid YYYY-MM-DD date');
const anomalyFeedbackParams = z.object({ transactionId: z.string().regex(/^[a-f\d]{24}$/i) }).strict();
const anomalyFeedbackBody = z.object({ feedback: z.enum(['useful', 'incorrect']) }).strict();
const summaryQuery = z.object({ month: monthSchema.optional() }).strict();
const trendsQuery = z.object({
  from: monthSchema.optional(),
  to: monthSchema.optional(),
  metric: z.enum(['income', 'expenses', 'net']).optional(),
}).strict().superRefine((value, ctx) => {
  if ((value.from && !value.to) || (!value.from && value.to)) ctx.addIssue({ code: 'custom', path: ['from'], message: 'from and to must be supplied together' });
  if (value.from && value.to) {
    const [fy, fm] = value.from.split('-').map(Number);
    const [ty, tm] = value.to.split('-').map(Number);
    const span = (ty - fy) * 12 + tm - fm + 1;
    if (span < 1) ctx.addIssue({ code: 'custom', path: ['to'], message: 'to must not precede from' });
    if (span > 24) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Range cannot exceed 24 months' });
  }
});
const anomalyQuery = z.object({
  month: monthSchema.optional(),
  page: pageSchema.default(1),
  limit: limitSchema.default(20),
  severity: z.enum(['low', 'moderate', 'high']).optional(),
}).strict();
const upcomingQuery = z.object({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  essentialOnly: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  page: pageSchema.default(1),
  limit: limitSchema.default(20),
}).strict().superRefine((value, ctx) => {
  if (value.from && value.to && value.from > value.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'to must be on or after from' });
});

module.exports = {
  summary: { query: summaryQuery },
  spendingBreakdown: { query: summaryQuery },
  trends: { query: trendsQuery },
  forecast: { query: summaryQuery },
  cashFlowTimeline: { query: summaryQuery },
  insights: { query: summaryQuery },
  anomalies: { query: anomalyQuery },
  anomalyFeedback: { params: anomalyFeedbackParams, body: anomalyFeedbackBody },
  impulse: { query: summaryQuery },
  spendingIntent: { query: summaryQuery },
  upcoming: { query: upcomingQuery },
};
