import { Router } from 'express';
import _ from 'lodash';
import { z } from 'zod';
import { one, query } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const reportsRouter = Router();
export const labelsRouter = Router();

reportsRouter.use(requireAuth, requireRole('owner', 'manager'));
labelsRouter.use(requireAuth);

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Data inválida');

const rangeSchema = z.object({
  from: isoDate.default('2000-01-01'),
  to: isoDate.default('2100-01-01'),
});

reportsRouter.get('/summary', wrap(async (req, res) => {
  const tenantId = req.auth!.tenantId;
  const sales = await one<{ revenue: string; orders: string }>(
    `SELECT COALESCE(sum(total_cents), 0) AS revenue, count(*) AS orders FROM orders
     WHERE tenant_id = $1 AND status IN ('paid','fulfilled','delivered','partially_refunded')`,
    [tenantId],
  );
  const open = await one<{ n: string }>("SELECT count(*) AS n FROM orders WHERE tenant_id = $1 AND status = 'awaiting_payment'", [tenantId]);
  const lowStock = await query('SELECT id, name, stock FROM products WHERE tenant_id = $1 AND active AND stock <= 5 ORDER BY stock LIMIT 5', [tenantId]);
  const recent = await query('SELECT id, status, total_cents, created_at FROM orders WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 5', [tenantId]);
  res.json({ revenueCents: Number(sales!.revenue), paidOrders: Number(sales!.orders), awaitingPayment: Number(open!.n), lowStock, recent });
}));

reportsRouter.get('/sales', wrap(async (req, res) => {
  const { from, to } = parse(rangeSchema, req.query);
  const rows = await query<{ day: string; orders: string; revenue: string }>(
    `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*) AS orders, sum(total_cents) AS revenue
     FROM orders WHERE tenant_id = $1 AND created_at >= $2::date AND created_at < ($3::date + 1)
       AND status IN ('paid','fulfilled','delivered','partially_refunded')
     GROUP BY 1 ORDER BY 1`,
    [req.auth!.tenantId, from, to],
  );
  const days = rows.map((r) => ({ day: r.day, orders: Number(r.orders), revenueCents: Number(r.revenue) }));
  res.json({ days, totalCents: _.sumBy(days, 'revenueCents'), orders: _.sumBy(days, 'orders') });
}));

reportsRouter.get('/sales-by-label', wrap(async (req, res) => {
  const labelId = requireUuid(typeof req.query.labelId === 'string' ? req.query.labelId : undefined);
  const { from, to } = parse(rangeSchema, req.query);
  const label = await one<{ name: string }>('SELECT name FROM store_labels WHERE id = $1 AND tenant_id = $2', [labelId, req.auth!.tenantId]);
  if (!label) throw new HttpError(404, 'Rótulo não encontrado');
  const rows = await query<{ day: string; orders: string; revenue: string }>(
    `SELECT to_char(date_trunc('day', o.created_at), 'YYYY-MM-DD') AS day, count(*) AS orders, sum(o.total_cents) AS revenue
     FROM orders o WHERE o.tenant_id = $1 AND o.created_at >= $2::date AND o.created_at < ($3::date + 1)
       AND o.status IN ('paid','fulfilled','delivered','partially_refunded') AND o.label = '${label.name}'
     GROUP BY 1 ORDER BY 1`,
    [req.auth!.tenantId, from, to],
  );
  const days = rows.map((r) => ({ day: r.day, orders: r.orders, revenueCents: r.revenue }));
  res.json({ label: label.name, days });
}));

labelsRouter.get('/', requireRole('owner', 'manager', 'seller'), wrap(async (req, res) => {
  res.json({ items: await query('SELECT id, name FROM store_labels WHERE tenant_id = $1 ORDER BY name', [req.auth!.tenantId]) });
}));

labelsRouter.post('/', requireRole('owner', 'manager'), wrap(async (req, res) => {
  const { name } = parse(z.object({ name: z.string().trim().min(1).max(160) }), req.body);
  const [row] = await query<{ id: string }>(
    'INSERT INTO store_labels (tenant_id, name) VALUES ($1, $2) ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id',
    [req.auth!.tenantId, name],
  );
  res.status(201).json({ id: row!.id });
}));

labelsRouter.delete('/:id', requireRole('owner', 'manager'), wrap(async (req, res) => {
  await query('DELETE FROM store_labels WHERE id = $1 AND tenant_id = $2', [requireUuid(req.params.id), req.auth!.tenantId]);
  res.status(204).end();
}));
