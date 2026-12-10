const { z } = require('zod');
const { monthSchema } = require('./common.validator');
module.exports = {
  query: z.object({ month: monthSchema.optional() }).strict(),
  historyQuery: z.object({ months: z.coerce.number().int().min(2).max(12).default(6) }).strict(),
};
