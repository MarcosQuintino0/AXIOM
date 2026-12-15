import type pg from 'pg';
import { HttpError } from '../lib/errors.js';
import { emitEvent } from './webhooks.js';
import { one, query, withTx } from '../db.js';

export const ORDER_STATUSES = ['awaiting_payment', 'paid', 'fulfilled', 'delivered', 'cancelled', 'refunded', 'partially_refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface OrderRow {
  id: string;
  tenant_id: string;
  customer_id: string | null;
  status: OrderStatus;
  label: string | null;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  gift_card_cents: number;
  card_cents: number;
  coupon_code: string | null;
  card_last4: string | null;
  created_at: Date;
  paid_at: Date | null;
}

export interface PricedLine {
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
}

export interface Pricing {
  subtotal: number;
  discount: number;
  total: number;
}

interface CouponRow {
  kind: 'percent' | 'fixed';
  value: number;
}

export async function findCoupon(tenantId: string, code: string | null | undefined): Promise<CouponRow | undefined> {
  if (!code) return undefined;
  return one<CouponRow>('SELECT kind, value FROM coupons WHERE tenant_id = $1 AND code = $2 AND active', [tenantId, code.toUpperCase()]);
}

export function priceLines(lines: PricedLine[], coupon: CouponRow | undefined): Pricing {
  const subtotal = lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);
  let discount = 0;
  if (coupon?.kind === 'percent') discount = Math.round((subtotal * coupon.value) / 100);
  if (coupon?.kind === 'fixed') discount = Math.min(coupon.value, Math.max(subtotal, 0));
  return { subtotal, discount, total: subtotal - discount };
}

export interface NewOrder {
  tenantId: string;
  customerId: string | null;
  createdBy: string | null;
  status: 'awaiting_payment' | 'paid';
  label: string | null;
  lines: PricedLine[];
  pricing: Pricing;
  couponCode: string | null;
  giftCardCents: number;
  cardCents: number;
  cardLast4: string | null;
  stockReserved?: boolean;
}

async function takeStock(client: pg.PoolClient, tenantId: string, line: PricedLine): Promise<void> {
  const updated = await client.query('UPDATE products SET stock = stock - $1 WHERE id = $2 AND tenant_id = $3 AND stock >= $1', [line.quantity, line.productId, tenantId]);
  if (updated.rowCount === 0) throw new HttpError(409, `Estoque insuficiente para ${line.name}`, 'out_of_stock');
}

export async function reserveStock(tenantId: string, lines: PricedLine[]): Promise<void> {
  await withTx(async (client) => {
    for (const line of lines) await takeStock(client, tenantId, line);
  });
}

export async function releaseStock(tenantId: string, lines: PricedLine[]): Promise<void> {
  await withTx(async (client) => {
    for (const line of lines) await client.query('UPDATE products SET stock = stock + $1 WHERE id = $2 AND tenant_id = $3', [line.quantity, line.productId, tenantId]);
  });
}

async function issueInvoice(client: pg.PoolClient, order: OrderRow, customerName: string, lines: PricedLine[]): Promise<void> {
  await client.query(
    `INSERT INTO invoices (tenant_id, order_id, customer_name, lines, total_cents)
     VALUES ($1, $2, $3, $4, $5)`,
    [order.tenant_id, order.id, customerName, JSON.stringify(lines), order.total_cents],
  );
}

async function customerName(client: pg.PoolClient, customerId: string | null): Promise<string> {
  if (!customerId) return 'Consumidor final';
  const res = await client.query<{ name: string }>('SELECT name FROM customers WHERE id = $1', [customerId]);
  return res.rows[0]?.name ?? 'Consumidor final';
}

export async function createOrder(input: NewOrder): Promise<OrderRow> {
  const order = await withTx(async (client) => {
    const res = await client.query<OrderRow>(
      `INSERT INTO orders (tenant_id, customer_id, status, label, subtotal_cents, discount_cents, total_cents,
                           gift_card_cents, card_cents, coupon_code, card_last4, created_by, paid_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $3 = 'paid' THEN now() END)
       RETURNING *`,
      [input.tenantId, input.customerId, input.status, input.label, input.pricing.subtotal, input.pricing.discount,
        input.pricing.total, input.giftCardCents, input.cardCents, input.couponCode, input.cardLast4, input.createdBy],
    );
    const row = res.rows[0]!;
    for (const line of input.lines) {
      await client.query(
        'INSERT INTO order_items (order_id, product_id, name, unit_price_cents, quantity) VALUES ($1,$2,$3,$4,$5)',
        [row.id, line.productId, line.name, line.unitPriceCents, line.quantity],
      );
      if (!input.stockReserved) await takeStock(client, input.tenantId, line);
    }
    if (input.status === 'paid') await issueInvoice(client, row, await customerName(client, input.customerId), input.lines);
    return row;
  });
  await emitEvent(order.tenant_id, 'order.created', { orderId: order.id, total: order.total_cents });
  if (order.status === 'paid') await emitEvent(order.tenant_id, 'order.paid', { orderId: order.id, total: order.total_cents });
  return order;
}

export async function getOrder(tenantId: string, id: string): Promise<OrderRow> {
  const order = await one<OrderRow>('SELECT * FROM orders WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!order) throw new HttpError(404, 'Pedido não encontrado');
  return order;
}

export const REVENUE_STATUSES = ['paid', 'fulfilled', 'delivered', 'partially_refunded'];

const TRANSITIONS: Record<string, { from: OrderStatus[]; to: OrderStatus }> = {
  pay: { from: ['awaiting_payment'], to: 'paid' },
  deliver: { from: ['fulfilled'], to: 'delivered' },
  cancel: { from: ['awaiting_payment', 'paid'], to: 'cancelled' },
};

export async function transitionOrder(tenantId: string, id: string, action: keyof typeof TRANSITIONS): Promise<OrderRow> {
  const order = await getOrder(tenantId, id);
  const rule = TRANSITIONS[action]!;
  if (!rule.from.includes(order.status)) throw new HttpError(409, `Não é possível aplicar "${action}" a um pedido ${order.status}`, 'invalid_transition');
  const updated = await withTx(async (client) => {
    const res = await client.query<OrderRow>(
      `UPDATE orders SET status = $1, paid_at = CASE WHEN $1 = 'paid' THEN now() ELSE paid_at END
       WHERE id = $2 AND tenant_id = $3 AND status = ANY($4::text[]) RETURNING *`,
      [rule.to, id, tenantId, rule.from],
    );
    const row = res.rows[0];
    if (!row) throw new HttpError(409, `Não é possível aplicar "${action}" a este pedido`, 'invalid_transition');
    if (action === 'pay') {
      const items = await client.query<{ product_id: string; name: string; unit_price_cents: number; quantity: number }>(
        'SELECT product_id, name, unit_price_cents, quantity FROM order_items WHERE order_id = $1', [id]);
      await issueInvoice(client, row, await customerName(client, row.customer_id),
        items.rows.map((i) => ({ productId: i.product_id, name: i.name, unitPriceCents: i.unit_price_cents, quantity: i.quantity })));
    }
    if (action === 'cancel') {
      await client.query(
        `UPDATE products p SET stock = p.stock + i.quantity FROM order_items i
         WHERE i.order_id = $1 AND i.product_id = p.id`, [id]);
    }
    return row;
  });
  await emitEvent(tenantId, action === 'pay' ? 'order.paid' : action === 'deliver' ? 'order.delivered' : 'order.cancelled', { orderId: id });
  return updated;
}

export async function fulfillOrder(tenantId: string, id: string): Promise<OrderRow> {
  const order = await getOrder(tenantId, id);
  if (order.status === 'cancelled' || order.status === 'fulfilled' || order.status === 'delivered') {
    throw new HttpError(409, `Não é possível despachar um pedido ${order.status}`, 'invalid_transition');
  }
  const [row] = await query<OrderRow>("UPDATE orders SET status = 'fulfilled' WHERE id = $1 AND tenant_id = $2 RETURNING *", [id, tenantId]);
  await emitEvent(tenantId, 'order.fulfilled', { orderId: id });
  return row!;
}

export interface RefundRequest {
  itemId: string;
  quantity: number;
}

export async function refundItems(tenantId: string, orderId: string, requested: RefundRequest[], userId: string | null): Promise<{ amountCents: number; status: OrderStatus }> {
  const order = await getOrder(tenantId, orderId);
  if (!['paid', 'fulfilled', 'delivered', 'partially_refunded'].includes(order.status)) {
    throw new HttpError(409, 'Pedido não pode ser reembolsado neste estado', 'invalid_transition');
  }
  const result = await withTx(async (client) => {
    let amount = 0;
    for (const entry of requested) {
      const res = await client.query<{ id: string; unit_price_cents: number; quantity: number; refunded_qty: number }>(
        'SELECT id, unit_price_cents, quantity, refunded_qty FROM order_items WHERE id = $1 AND order_id = $2 FOR UPDATE',
        [entry.itemId, orderId],
      );
      const item = res.rows[0];
      if (!item) throw new HttpError(404, 'Item do pedido não encontrado');
      if (entry.quantity > item.quantity - item.refunded_qty) throw new HttpError(409, 'Quantidade acima do disponível para reembolso', 'refund_exceeds_item');
      amount += item.unit_price_cents * entry.quantity;
      await client.query('UPDATE order_items SET refunded_qty = refunded_qty + $1 WHERE id = $2', [entry.quantity, item.id]);
    }
    await client.query('INSERT INTO refunds (order_id, amount_cents, created_by) VALUES ($1,$2,$3)', [orderId, amount, userId]);
    const remaining = await client.query<{ open: string }>('SELECT count(*) AS open FROM order_items WHERE order_id = $1 AND refunded_qty < quantity', [orderId]);
    const status: OrderStatus = Number(remaining.rows[0]!.open) === 0 ? 'refunded' : 'partially_refunded';
    await client.query('UPDATE orders SET status = $1 WHERE id = $2', [status, orderId]);
    return { amountCents: amount, status };
  });
  await emitEvent(tenantId, 'order.refunded', { orderId, amount: result.amountCents });
  return result;
}
