const { z } = require('zod');
module.exports = {
  query: z.object({
    proposedMonthlyInvestment: z.string().regex(/^\d+(?:\.\d{1,2})?$/, 'Must be a non-negative amount with at most two decimal places').transform(Number).optional().refine((value) => {
      if (value === undefined) return true;
      try { require('../utils/money').rupeesToPaise(value, { allowZero: true }); return true; } catch { return false; }
    }, 'Must be a non-negative amount with at most two decimal places'),
    horizonDays: z.coerce.number().int().min(1).max(90).default(30),
  }).strict(),
};
