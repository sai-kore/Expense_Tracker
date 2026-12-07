const { z } = require('zod');
const { monthSchema } = require('./common.validator');
module.exports = { query: z.object({ month: monthSchema.optional() }).strict() };
