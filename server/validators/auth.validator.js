const { z } = require('zod');

const passwordSchema = z.string().min(8).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be no more than 72 bytes');
const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: passwordSchema,
}).strict();
const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be no more than 72 bytes'),
}).strict();

module.exports = {
  register: { body: registerSchema },
  login: { body: loginSchema },
  empty: { body: z.object({}).strict(), query: z.object({}).strict() },
};
