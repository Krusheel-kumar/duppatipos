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
  AUTH_KEY_MSG91: z.string().trim().optional(),
  MSG91_AUTH_KEY: z.string().trim().optional(),
  MSG91_WHATSAPP_NUMBER: z.string().trim().optional(),
  MSG91_WA_CUSTOMER_TEMPLATE: z.string().trim().default('customer_bill'),
  MSG91_WA_OWNER_TEMPLATE: z.string().trim().default('owner_alert_whatsup'),
  OWNER_ALERT_WHATSAPP: z.string().trim().optional(),
  MSG91_WA_NAMESPACE: z.string().trim().optional(),
  PUBLIC_POS_URL: z.string().trim().default('https://duppatipos.krunnex.in'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
