import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  generateOtpCode,
  hashOtp,
  hashPassword,
  isEmailAllowed,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export const authRouter = Router();

const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().length(6),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

function formatUser(user: {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'staff' | 'admin';
  isVerified: boolean;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isVerified: user.isVerified,
  };
}

authRouter.post('/signup', async (req, res, next) => {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      return;
    }
    const name = parsed.data.name;
    const email = parsed.data.email.toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);

    if (!isEmailAllowed(email)) {
      res.status(403).json({ error: 'Email domain or address is not allowlisted for signup' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing?.isVerified) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const user = existing
      ? await prisma.user.update({
          where: { id: existing.id },
          data: { name, passwordHash },
        })
      : await prisma.user.create({
          data: { name, email, passwordHash, role: 'student', isVerified: false },
        });

    const otp = generateOtpCode();
    await prisma.otpCode.create({
      data: {
        userId: user.id,
        codeHash: hashOtp(otp),
        purpose: 'signup',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    await prisma.notification.create({
      data: {
        userId: user.id,
        channel: 'email',
        type: 'otp',
        status: env.EMAIL_MODE === 'console' ? 'logged_console' : 'sent',
        message: `PrintQ verification OTP for ${email}`,
      },
    });

    if (env.EMAIL_MODE === 'console') {
      console.log(`[PrintQ OTP] ${email} -> ${otp}`);
    }

    res.status(201).json({
      message: 'Verification OTP generated',
      email: user.email,
      ...(env.NODE_ENV === 'development' && env.EMAIL_MODE === 'console' ? { devOtp: otp } : {}),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-otp', async (req, res, next) => {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }

    const latestOtp = await prisma.otpCode.findFirst({
      where: {
        userId: user.id,
        purpose: 'signup',
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestOtp) {
      res.status(400).json({ error: 'No active OTP found. Please sign up again.' });
      return;
    }

    if (latestOtp.attempts >= 5) {
      res.status(429).json({ error: 'Too many OTP attempts. Request a new OTP.' });
      return;
    }

    if (latestOtp.codeHash !== hashOtp(parsed.data.code)) {
      await prisma.otpCode.update({
        where: { id: latestOtp.id },
        data: { attempts: { increment: 1 } },
      });
      res.status(400).json({ error: 'Invalid OTP code' });
      return;
    }

    const [verifiedUser] = await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { isVerified: true },
      }),
      prisma.otpCode.update({
        where: { id: latestOtp.id },
        data: { usedAt: new Date() },
      }),
    ]);

    const accessToken = signAccessToken({
      sub: verifiedUser.id,
      email: verifiedUser.email,
      role: verifiedUser.role,
      name: verifiedUser.name,
    });
    const refreshToken = signRefreshToken(verifiedUser.id);

    res.json({
      accessToken,
      refreshToken,
      user: formatUser(verifiedUser),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({ error: 'Account is disabled' });
      return;
    }
    if (!user.isVerified) {
      res.status(403).json({ error: 'Email is not verified yet' });
      return;
    }

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });
    const refreshToken = signRefreshToken(user.id);

    res.json({
      accessToken,
      refreshToken,
      user: formatUser(user),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const parsed = refreshSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Refresh token is required' });
      return;
    }
    let decoded: { sub: string };
    try {
      decoded = verifyRefreshToken(parsed.data.refreshToken);
    } catch {
      res.status(401).json({ error: 'Invalid or expired refresh token' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.sub } });
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'User not found or inactive' });
      return;
    }

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    res.json({ accessToken, user: formatUser(user) });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: formatUser(user) });
  } catch (err) {
    next(err);
  }
});
