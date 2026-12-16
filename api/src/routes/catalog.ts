import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const catalogRouter = Router();

const paymentSettingsSchema = z.object({
  upiId: z.string().trim().min(3).max(120).optional(),
  upiQrImage: z
    .string()
    .max(4 * 1024 * 1024)
    .refine(
      (val) => val === '' || /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(val),
      'QR image must be a valid base64 data:image/* URL or empty string',
    )
    .optional(),
});

catalogRouter.get('/', async (_req, res, next) => {
  try {
    const [pricingRules, bindingOptions, settingRows] = await Promise.all([
      prisma.pricingRule.findMany({
        where: { active: true },
        orderBy: [{ paperSize: 'asc' }, { colorMode: 'asc' }, { sides: 'asc' }],
      }),
      prisma.bindingOption.findMany({
        where: { active: true },
        orderBy: { feePaise: 'asc' },
      }),
      prisma.setting.findMany(),
    ]);

    const settings: Record<string, unknown> = {};
    for (const row of settingRows) {
      settings[row.key] = row.value;
    }

    res.json({ pricingRules, bindingOptions, settings });
  } catch (err) {
    next(err);
  }
});

catalogRouter.put(
  '/payment-settings',
  requireAuth,
  requireRole('staff', 'admin'),
  async (req, res, next) => {
    try {
      const parsed = paymentSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payment settings' });
        return;
      }

      const ops = [];
      if (parsed.data.upiId !== undefined) {
        ops.push(
          prisma.setting.upsert({
            where: { key: 'upi_id' },
            update: { value: parsed.data.upiId },
            create: { key: 'upi_id', value: parsed.data.upiId },
          }),
        );
      }
      if (parsed.data.upiQrImage !== undefined) {
        ops.push(
          prisma.setting.upsert({
            where: { key: 'upi_qr_image' },
            update: { value: parsed.data.upiQrImage },
            create: { key: 'upi_qr_image', value: parsed.data.upiQrImage },
          }),
        );
      }

      if (ops.length > 0) {
        await prisma.$transaction(ops);
      }

      const settingRows = await prisma.setting.findMany({
        where: { key: { in: ['upi_id', 'upi_qr_image'] } },
      });
      const settings: Record<string, unknown> = {};
      for (const row of settingRows) {
        settings[row.key] = row.value;
      }

      res.json({ settings });
    } catch (err) {
      next(err);
    }
  },
);
