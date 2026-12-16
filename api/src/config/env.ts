import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(8),
  JWT_REFRESH_SECRET: z.string().min(8),
  ADMIN_EMAIL: z.string().email(),
  ADMIN_PASSWORD: z.string().min(6),
  ALLOWED_EMAIL_DOMAINS: z.string().default(''),
  ALLOWED_EMAILS: z.string().default(''),
  EMAIL_MODE: z.enum(['console', 'smtp2go']).default('console'),
  EMAIL_FROM: z.string().default('noreply@printq.local'),
  STUDENT_ORIGIN: z.string().default('http://localhost:5173'),
  STAFF_ORIGIN: z.string().default('http://localhost:5174'),
});

export const env = envSchema.parse(process.env);
