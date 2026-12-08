const { z } = require('zod');

const body = z.object({
  description: z.string().trim().min(1).max(160),
}).strict();

module.exports = { suggest: { body } };
