const { z } = require('zod');
const { objectIdSchema } = require('./common.validator');

module.exports = {
  update: {
    params: z.object({ id: objectIdSchema }).strict(),
    body: z.object({
      status: z.enum(['planned', 'paid']),
      transactionId: objectIdSchema.optional(),
    }).strict(),
  },
};
