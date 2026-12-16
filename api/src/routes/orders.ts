import crypto from 'node:crypto';
import { Router } from 'express';
import type { OrderStatus } from '@prisma/client';
import { z } from 'zod';
import { countPagesInRange } from '../lib/pricing.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth.js';

export const ordersRouter = Router();

const uploadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().positive().max(50 * 1024 * 1024),
  pageCount: z.number().int().positive().max(2000),
});

const orderItemSchema = z.object({
  uploadId: z.string().min(1),
  colorMode: z.enum(['bw', 'color']),
  paperSize: z.string().trim().min(1).default('A4'),
  sides: z.enum(['single', 'double']),
  copies: z.number().int().min(1).max(200),
  pageRange: z.string().trim().optional(),
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  bindingId: z.string().optional().nullable(),
});

const createOrderSchema = z.object({
  items: z.array(orderItemSchema).min(1).max(20),
});

const submitPaymentSchema = z.object({
  upiRef: z.string().trim().min(4).max(80),
  screenshotKey: z.string().trim().optional(),
});

const verifyPaymentSchema = z.object({
  approved: z.boolean(),
  rejectReason: z.string().trim().max(300).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum([
    'QUEUED',
    'PRINTING',
    'READY_FOR_COLLECTION',
    'COMPLETED',
    'CANCELLED',
    'REFUNDED',
  ]),
  note: z.string().trim().max(300).optional(),
});

function generateOrderRef(): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `PQ-${stamp}-${rand}`;
}

async function generateQueueToken(): Promise<string> {
  const count = await prisma.order.count({
    where: { token: { not: null } },
  });
  return `T-${String(count + 1).padStart(3, '0')}`;
}

ordersRouter.post('/uploads', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid upload payload' });
      return;
    }

    const fileKey = `uploads/${req.user!.sub}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${parsed.data.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const upload = await prisma.upload.create({
      data: {
        userId: req.user!.sub,
        fileKey,
        fileName: parsed.data.fileName,
        sizeBytes: parsed.data.sizeBytes,
        pageCount: parsed.data.pageCount,
      },
    });

    res.status(201).json({ upload });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get('/orders', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const statusParam = typeof req.query.status === 'string' ? req.query.status : undefined;
    const isStaff = req.user!.role === 'staff' || req.user!.role === 'admin';

    const orders = await prisma.order.findMany({
      where: {
        ...(isStaff ? {} : { userId: req.user!.sub }),
        ...(statusParam ? { status: statusParam as OrderStatus } : {}),
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            upload: { select: { id: true, fileName: true, pageCount: true, sizeBytes: true } },
            binding: { select: { id: true, name: true, feePaise: true } },
          },
        },
        payments: { orderBy: { submittedAt: 'desc' } },
        statusHistory: { orderBy: { changedAt: 'asc' } },
      },
      orderBy: [{ manualPriority: 'desc' }, { createdAt: 'desc' }],
    });

    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post('/orders', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid order payload' });
      return;
    }

    const userId = req.user!.sub;
    const uploadIds = [...new Set(parsed.data.items.map((item) => item.uploadId))];
    const bindingIds = [
      ...new Set(parsed.data.items.map((item) => item.bindingId).filter((v): v is string => Boolean(v))),
    ];

    const [uploads, pricingRules, bindings, windowSetting] = await Promise.all([
      prisma.upload.findMany({ where: { id: { in: uploadIds }, userId } }),
      prisma.pricingRule.findMany({ where: { active: true } }),
      bindingIds.length
        ? prisma.bindingOption.findMany({ where: { id: { in: bindingIds }, active: true } })
        : Promise.resolve([]),
      prisma.setting.findUnique({ where: { key: 'payment_window_minutes' } }),
    ]);

    const uploadMap = new Map(uploads.map((u) => [u.id, u]));
    const bindingMap = new Map(bindings.map((b) => [b.id, b]));
    const ruleMap = new Map(
      pricingRules.map((r) => [`${r.paperSize}:${r.colorMode}:${r.sides}`, r]),
    );

    const preparedItems: Array<{
      uploadId: string;
      colorMode: 'bw' | 'color';
      paperSize: string;
      sides: 'single' | 'double';
      copies: number;
      pageRange: string | null;
      orientation: string;
      bindingId: string | null;
      pagesToPrint: number;
      itemCostPaise: number;
      estimatedMinutes: number;
    }> = [];

    let totalPaise = 0;

    for (const item of parsed.data.items) {
      const upload = uploadMap.get(item.uploadId);
      if (!upload) {
        res.status(404).json({ error: `Upload ${item.uploadId} not found` });
        return;
      }

      const rule = ruleMap.get(`${item.paperSize}:${item.colorMode}:${item.sides}`);
      if (!rule) {
        res.status(400).json({
          error: `No active pricing rule for ${item.paperSize} ${item.colorMode} ${item.sides}`,
        });
        return;
      }

      const binding = item.bindingId ? bindingMap.get(item.bindingId) : null;
      if (item.bindingId && !binding) {
        res.status(400).json({ error: `Binding option ${item.bindingId} not found` });
        return;
      }

      let pagesToPrint: number;
      try {
        pagesToPrint = countPagesInRange(upload.pageCount, item.pageRange);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
        return;
      }

      const bindingFee = binding ? binding.feePaise : 0;
      const itemCostPaise = pagesToPrint * item.copies * rule.pricePerPagePaise + bindingFee * item.copies;
      const estimatedMinutes = Number(
        ((pagesToPrint * item.copies * 0.15) + (binding ? binding.extraMinutes : 0)).toFixed(2),
      );

      totalPaise += itemCostPaise;
      preparedItems.push({
        uploadId: upload.id,
        colorMode: item.colorMode,
        paperSize: item.paperSize,
        sides: item.sides,
        copies: item.copies,
        pageRange: item.pageRange || null,
        orientation: item.orientation,
        bindingId: binding?.id ?? null,
        pagesToPrint,
        itemCostPaise,
        estimatedMinutes,
      });
    }

    const windowMinutes =
      typeof windowSetting?.value === 'number' && windowSetting.value > 0
        ? windowSetting.value
        : 15;

    const order = await prisma.order.create({
      data: {
        orderRef: generateOrderRef(),
        userId,
        status: 'AWAITING_PAYMENT',
        totalPaise,
        expectedAmountPaise: totalPaise,
        paymentWindowEndsAt: new Date(Date.now() + windowMinutes * 60 * 1000),
        items: { create: preparedItems },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: 'AWAITING_PAYMENT',
            changedBy: userId,
            note: 'Order created',
          },
        },
      },
      include: {
        items: {
          include: {
            upload: { select: { id: true, fileName: true, pageCount: true } },
            binding: { select: { id: true, name: true, feePaise: true } },
          },
        },
        payments: true,
        statusHistory: true,
      },
    });

    res.status(201).json({ order });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post('/orders/:id/payment', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = submitPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payment payload' });
      return;
    }

    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { payments: true },
    });

    if (!order || order.userId !== req.user!.sub) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    if (order.status !== 'AWAITING_PAYMENT' && order.status !== 'PAYMENT_REJECTED') {
      res.status(400).json({ error: `Cannot submit payment in status ${order.status}` });
      return;
    }

    const existingRef = await prisma.payment.findUnique({
      where: { upiRef: parsed.data.upiRef },
    });
    if (existingRef) {
      res.status(409).json({ error: 'This UPI reference number has already been used' });
      return;
    }

    const previousStatus = order.status;
    const [, updatedOrder] = await prisma.$transaction([
      prisma.payment.create({
        data: {
          orderId: order.id,
          method: 'upi_manual',
          expectedAmountPaise: order.expectedAmountPaise,
          upiRef: parsed.data.upiRef,
          screenshotKey: parsed.data.screenshotKey ?? null,
          status: 'submitted',
          attemptNo: order.payments.length + 1,
        },
      }),
      prisma.order.update({
        where: { id: order.id },
        data: {
          status: 'PAYMENT_SUBMITTED',
          statusHistory: {
            create: {
              fromStatus: previousStatus,
              toStatus: 'PAYMENT_SUBMITTED',
              changedBy: req.user!.sub,
              note: `UPI Ref: ${parsed.data.upiRef}`,
            },
          },
        },
        include: {
          payments: { orderBy: { submittedAt: 'desc' } },
          items: { include: { upload: true, binding: true } },
        },
      }),
    ]);

    res.json({ order: updatedOrder });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post(
  '/orders/:id/verify-payment',
  requireAuth,
  requireRole('staff', 'admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = verifyPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' });
        return;
      }

      const order = await prisma.order.findUnique({
        where: { id: String(req.params.id) },
        include: { payments: { orderBy: { submittedAt: 'desc' } } },
      });
      if (!order) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }
      if (order.status !== 'PAYMENT_SUBMITTED') {
        res.status(400).json({ error: `Order is not awaiting verification (status: ${order.status})` });
        return;
      }

      const latestPayment = order.payments[0];
      if (!latestPayment) {
        res.status(400).json({ error: 'No payment submission found for order' });
        return;
      }

      if (parsed.data.approved) {
        const token = order.token ?? (await generateQueueToken());
        const [, updatedOrder] = await prisma.$transaction([
          prisma.payment.update({
            where: { id: latestPayment.id },
            data: {
              status: 'verified',
              verifiedBy: req.user!.sub,
              verifiedAt: new Date(),
            },
          }),
          prisma.order.update({
            where: { id: order.id },
            data: {
              status: 'QUEUED',
              token,
              paidAt: new Date(),
              statusHistory: {
                create: {
                  fromStatus: 'PAYMENT_SUBMITTED',
                  toStatus: 'QUEUED',
                  changedBy: req.user!.sub,
                  note: `Payment verified; queue token ${token}`,
                },
              },
            },
            include: { payments: true, items: { include: { upload: true, binding: true } } },
          }),
          prisma.notification.create({
            data: {
              userId: order.userId,
              orderId: order.id,
              channel: 'in_app',
              type: 'info',
              status: 'unread',
              message: `Payment verified for ${order.orderRef}. Queue token: ${token}.`,
            },
          }),
        ]);
        res.json({ order: updatedOrder });
        return;
      }

      const reason = parsed.data.rejectReason || 'Payment details could not be verified';
      const [, updatedOrder] = await prisma.$transaction([
        prisma.payment.update({
          where: { id: latestPayment.id },
          data: {
            status: 'rejected',
            verifiedBy: req.user!.sub,
            verifiedAt: new Date(),
            rejectReason: reason,
          },
        }),
        prisma.order.update({
          where: { id: order.id },
          data: {
            status: 'PAYMENT_REJECTED',
            statusHistory: {
              create: {
                fromStatus: 'PAYMENT_SUBMITTED',
                toStatus: 'PAYMENT_REJECTED',
                changedBy: req.user!.sub,
                note: reason,
              },
            },
          },
          include: { payments: true, items: { include: { upload: true, binding: true } } },
        }),
        prisma.notification.create({
          data: {
            userId: order.userId,
            orderId: order.id,
            channel: 'in_app',
            type: 'payment_rejected',
            status: 'unread',
            message: `Payment rejected for ${order.orderRef}: ${reason}`,
          },
        }),
      ]);

      res.json({ order: updatedOrder });
    } catch (err) {
      next(err);
    }
  },
);

ordersRouter.patch(
  '/orders/:id/status',
  requireAuth,
  requireRole('staff', 'admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = updateStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid status' });
        return;
      }

      const order = await prisma.order.findUnique({ where: { id: String(req.params.id) } });
      if (!order) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      const nextStatus = parsed.data.status;
      const now = new Date();
      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: {
          status: nextStatus,
          ...(nextStatus === 'READY_FOR_COLLECTION' ? { readyAt: now } : {}),
          ...(nextStatus === 'COMPLETED' ? { completedAt: now } : {}),
          ...(nextStatus === 'CANCELLED' ? { cancelReason: parsed.data.note ?? 'Cancelled by staff' } : {}),
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: nextStatus,
              changedBy: req.user!.sub,
              note: parsed.data.note ?? null,
            },
          },
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          payments: { orderBy: { submittedAt: 'desc' } },
          items: { include: { upload: true, binding: true } },
        },
      });

      if (nextStatus === 'READY_FOR_COLLECTION') {
        await prisma.notification.create({
          data: {
            userId: order.userId,
            orderId: order.id,
            channel: 'in_app',
            type: 'ready',
            status: 'unread',
            message: `Order ${order.orderRef} (Token ${order.token ?? '-'}) is ready for collection!`,
          },
        });
      }

      res.json({ order: updatedOrder });
    } catch (err) {
      next(err);
    }
  },
);

ordersRouter.get('/notifications', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.sub, channel: 'in_app' },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

ordersRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const notif = await prisma.notification.findUnique({ where: { id: String(req.params.id) } });
    if (!notif || notif.userId !== req.user!.sub) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    const updated = await prisma.notification.update({
      where: { id: notif.id },
      data: { status: 'read' },
    });
    res.json({ notification: updated });
  } catch (err) {
    next(err);
  }
});
