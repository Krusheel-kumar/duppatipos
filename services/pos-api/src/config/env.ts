import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().default(8080),
  NODE_ENV: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.enum(['development', 'production', 'test']).default('development')
  ) as z.ZodType<'development' | 'production' | 'test'>,
  CORS_ORIGIN: z.string().trim().default('http://localhost:5173'),
  JWT_SECRET: z.string().trim().min(8).default('krunnex-local-dev-secret-change-in-prod'),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
