import { Router } from 'express';
import { z } from 'zod';
import { one, query } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createOrder, findCoupon, fulfillOrder, getOrder, ORDER_STATUSES, priceLines, refundItems, transitionOrder, type PricedLine } from '../services/orders.js';

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

ordersRouter.get('/', wrap(async (req, res) => {
  const status = typeof req.query.status === 'string' && (ORDER_STATUSES as readonly string[]).includes(req.query.status) ? req.query.status : null;
  const items = await query(
    `SELECT o.id, o.status, o.label, o.total_cents, o.created_at, c.name AS customer_name
     FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
     WHERE o.tenant_id = $1 AND ($2::text IS NULL OR o.status = $2)
     ORDER BY o.created_at DESC LIMIT 100`,
    [req.auth!.tenantId, status],
  );
  res.json({ items });
}));

ordersRouter.get('/:id', wrap(async (req, res) => {
  const order = await getOrder(req.auth!.tenantId, requireUuid(req.params.id));
  const items = await query('SELECT id, name, unit_price_cents, quantity, refunded_qty FROM order_items WHERE order_id = $1 ORDER BY name', [order.id]);
  const refunds = await query('SELECT id, amount_cents, created_at FROM refunds WHERE order_id = $1 ORDER BY created_at', [order.id]);
  const customer = order.customer_id ? await one('SELECT id, name FROM customers WHERE id = $1', [order.customer_id]) : null;
  const invoice = await one('SELECT id, number FROM invoices WHERE order_id = $1', [order.id]);
  res.json({ order, items, refunds, customer, invoice });
}));

const createSchema = z.object({
  customerId: z.string().uuid().nullish(),
  label: z.string().trim().max(160).nullish(),
  couponCode: z.string().trim().max(40).nullish(),
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(1000) })).min(1).max(50),
});

ordersRouter.post('/', requireRole('owner', 'manager', 'seller'), wrap(async (req, res) => {
  const input = parse(createSchema, req.body);
  const tenantId = req.auth!.tenantId;
  if (input.customerId && !(await one('SELECT 1 FROM customers WHERE id = $1 AND tenant_id = $2', [input.customerId, tenantId]))) {
    throw new HttpError(404, 'Cliente não encontrado');
  }
  const lines: PricedLine[] = [];
  for (const item of input.items) {
    const product = await one<{ id: string; name: string; price_cents: number; stock: number }>(
      'SELECT id, name, price_cents, stock FROM products WHERE id = $1 AND tenant_id = $2 AND active', [item.productId, tenantId]);
    if (!product) throw new HttpError(404, 'Produto não encontrado');
    if (product.stock < item.quantity) throw new HttpError(409, `Estoque insuficiente para ${product.name}`, 'out_of_stock');
    lines.push({ productId: product.id, name: product.name, unitPriceCents: product.price_cents, quantity: item.quantity });
  }
  const coupon = await findCoupon(tenantId, input.couponCode);
  if (input.couponCode && !coupon) throw new HttpError(404, 'Cupom inválido');
  const order = await createOrder({
    tenantId, customerId: input.customerId ?? null, createdBy: req.auth!.userId, status: 'awaiting_payment',
    label: input.label || null, lines, pricing: priceLines(lines, coupon), couponCode: input.couponCode?.toUpperCase() ?? null,
    giftCardCents: 0, cardCents: 0, cardLast4: null,
  });
  res.status(201).json({ id: order.id });
}));

for (const action of ['pay', 'deliver', 'cancel'] as const) {
  ordersRouter.post(`/:id/${action}`, requireRole('owner', 'manager'), wrap(async (req, res) => {
    const order = await transitionOrder(req.auth!.tenantId, requireUuid(req.params.id), action);
    res.json({ status: order.status });
  }));
}

ordersRouter.post('/:id/fulfill', requireRole('owner', 'manager', 'seller'), wrap(async (req, res) => {
  const order = await fulfillOrder(req.auth!.tenantId, requireUuid(req.params.id));
  res.json({ status: order.status });
}));

ordersRouter.post('/:id/refunds', requireRole('owner', 'manager'), wrap(async (req, res) => {
  const { items } = parse(z.object({
    items: z.array(z.object({ itemId: z.string().uuid(), quantity: z.number().int().min(1).max(1000) })).min(1).max(50),
  }), req.body);
  const result = await refundItems(req.auth!.tenantId, requireUuid(req.params.id), items, req.auth!.userId);
  res.status(201).json(result);
}));
