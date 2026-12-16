import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { authRouter } from './routes/auth.js';
import { catalogRouter } from './routes/catalog.js';
import { ordersRouter } from './routes/orders.js';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: [env.STUDENT_ORIGIN, env.STAFF_ORIGIN, 'http://127.0.0.1:5173', 'http://127.0.0.1:5174'],
    credentials: true,
  }),
);
app.use(express.json({ limit: '5mb' }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});

app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'disconnected', message: (err as Error).message });
  }
});

app.use('/api/auth', authLimiter, authRouter);
app.use('/api/catalog', catalogRouter);
app.use('/api', ordersRouter);

app.use((err: Error & { errorCode?: string; name?: string }, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  const msg = err.message || '';
  const isDbConnError =
    err.name === 'PrismaClientInitializationError' ||
    err.errorCode === 'P1000' ||
    err.errorCode === 'P1001' ||
    /ENOTFOUND|tenant\/user|Can't reach database server|Authentication failed against database server/i.test(msg);

  if (isDbConnError) {
    const detailLine = msg.split('\n').map((l) => l.trim()).filter(Boolean).pop() || 'Database unavailable';
    res.status(503).json({
      error: `Database unavailable (${detailLine}). Check that your Supabase project is active and DATABASE_URL in api/.env is valid.`,
    });
    return;
  }

  res.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(env.PORT, () => {
  console.log(`PrintQ API running on http://localhost:${env.PORT}`);
});

const shutdown = async () => {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
