import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SJFLinearAgingScheduler } from '../sjf-print-scheduler/src/scheduler.ts';
import { PrintSimulationEngine } from '../sjf-print-scheduler/src/simulation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');
const port = Number(process.env.PORT || 5174);
const apiBaseUrl = process.env.API_URL || 'http://localhost:3001';
const VALID_TIE_BREAKERS = new Set(['FIFO', 'LIFO', 'SHORTER_INITIAL_DURATION', 'ID']);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function toPrintJobs(orders) {
  const baseMs = Math.min(
    ...orders.map((o) => new Date(o.paidAt || o.createdAt || Date.now()).getTime()),
  );
  const currentTime = Number(Math.max(0, (Date.now() - baseMs) / 60000).toFixed(2));

  const jobs = orders.map((order) => {
    const items = Array.isArray(order.items) ? order.items : [];
    const totalMinutes = items.reduce(
      (sum, item) => sum + (Number(item.estimatedMinutes) || 0),
      0,
    );
    const totalPages = items.reduce(
      (sum, item) => sum + (Number(item.pagesToPrint) || 0) * (Number(item.copies) || 1),
      0,
    );
    const fileNames = items
      .map((item) => item.upload?.fileName || 'Document')
      .join(', ');
    const arrivalMs = new Date(order.paidAt || order.createdAt || Date.now()).getTime();
    const arrivalTime = Number(Math.max(0, (arrivalMs - baseMs) / 60000).toFixed(2));

    return {
      id: order.orderRef || order.id,
      name: fileNames || order.orderRef || order.id,
      duration: Number(Math.max(0.1, totalMinutes).toFixed(2)),
      arrivalTime,
      customer: order.user?.name || order.user?.email || 'Student',
      metadata: {
        orderId: order.id,
        orderRef: order.orderRef,
        token: order.token ?? null,
        status: order.status,
        totalPages,
        totalPaise: order.totalPaise,
        manualPriority: Boolean(order.manualPriority),
        createdAt: order.createdAt,
        paidAt: order.paidAt ?? null,
        customerEmail: order.user?.email ?? null,
      },
    };
  });

  return { baseTimeIso: new Date(baseMs).toISOString(), currentTime, jobs };
}

const server = http.createServer(async (req, res) => {
  try {
    const reqPath = (req.url || '/').split('?')[0];

    if (req.method === 'POST' && reqPath === '/api/schedule') {
      const body = await readJsonBody(req);
      const agingRate = Number(body.agingRate ?? 0.5);
      const tieBreaker = VALID_TIE_BREAKERS.has(body.tieBreaker) ? body.tieBreaker : 'FIFO';
      const printerCount = Math.min(10, Math.max(1, Math.trunc(Number(body.printerCount ?? 1))));
      const includePendingPayment = Boolean(body.includePendingPayment);

      if (!Number.isFinite(agingRate) || agingRate < 0) {
        sendJson(res, 400, { error: 'agingRate must be a non-negative number' });
        return;
      }

      let orders = Array.isArray(body.orders) ? body.orders : null;
      if (!orders) {
        const auth = req.headers.authorization;
        if (!auth) {
          sendJson(res, 401, { error: 'Missing orders payload or Authorization header' });
          return;
        }
        const apiRes = await fetch(`${apiBaseUrl}/api/orders`, {
          headers: { Authorization: auth },
        });
        const apiData = await apiRes.json().catch(() => ({}));
        if (!apiRes.ok) {
          sendJson(res, apiRes.status, { error: apiData.error || 'Failed to load orders from API' });
          return;
        }
        orders = apiData.orders || [];
      }

      const eligibleStatuses = includePendingPayment
        ? new Set(['QUEUED', 'PAYMENT_SUBMITTED'])
        : new Set(['QUEUED']);
      const eligibleOrders = orders.filter((o) => eligibleStatuses.has(o.status));

      if (eligibleOrders.length === 0) {
        sendJson(res, 200, {
          agingRate,
          tieBreaker,
          printerCount,
          currentTime: 0,
          baseTimeIso: null,
          snapshots: [],
          scheduledOrder: [],
          metrics: null,
        });
        return;
      }

      const { baseTimeIso, currentTime, jobs } = toPrintJobs(eligibleOrders);

      // 1. Real-time SJF + Linear Aging priority snapshot at currentTime
      const scheduler = new SJFLinearAgingScheduler({ agingRate, tieBreaker });
      for (const job of jobs) {
        scheduler.enqueue(job);
      }
      const snapshots = scheduler.getAllAvailableSnapshots(currentTime);

      // 2. Full dispatch order simulation starting right now (at currentTime)
      const engine = new PrintSimulationEngine({
        schedulerConfig: { agingRate, tieBreaker },
        printerCount,
      });
      engine.currentTime = currentTime;
      engine.submitJobs(jobs);
      const metrics = engine.run();

      sendJson(res, 200, {
        agingRate,
        tieBreaker,
        printerCount,
        currentTime,
        baseTimeIso,
        snapshots,
        scheduledOrder: engine.completedJobs,
        metrics,
      });
      return;
    }

    const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const resolved = path.resolve(publicDir, relPath);
    if (!resolved.startsWith(publicDir)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const content = await fs.readFile(resolved);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Failed to load staff-site: ' + err.message);
  }
});

server.listen(port, () => {
  console.log(`PrintQ Staff Portal running on http://localhost:${port}`);
});
