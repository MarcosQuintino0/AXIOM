import bcrypt from 'bcryptjs';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { one, query } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { signToken } from '../lib/jwt.js';
import { bearerCustomer } from '../middleware/auth.js';
import { assertNotLimited, recordFailure } from '../middleware/rateLimit.js';
import { listProducts } from './products.js';
import { createOrder, findCoupon, priceLines, releaseStock, reserveStock, type PricedLine } from '../services/orders.js';

export const storeRouter = Router();

interface TenantRow {
  id: string;
  name: string;
  slug: string;
}

async function tenantBySlug(slug: string | undefined): Promise<TenantRow> {
  const tenant = await one<TenantRow>('SELECT id, name, slug FROM tenants WHERE slug = $1', [slug]);
  if (!tenant) throw new HttpError(404, 'Loja não encontrada');
  return tenant;
}

storeRouter.get('/:slug', wrap(async (req, res) => {
  const tenant = await tenantBySlug(req.params.slug);
  res.json({ name: tenant.name, slug: tenant.slug, publishableKey: config.publishableKey });
}));

storeRouter.get('/:slug/products', wrap(async (req, res) => {
  const tenant = await tenantBySlug(req.params.slug);
  const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 80) : undefined;
  const sort = typeof req.query.sort === 'string' ? req.query.sort : undefined;
  res.json({ items: await listProducts({ tenantId: tenant.id, search, sort, activeOnly: true }) });
}));

storeRouter.get('/:slug/products/:id', wrap(async (req, res) => {
  const tenant = await tenantBySlug(req.params.slug);
  const id = requireUuid(req.params.id);
  const product = await one(
    'SELECT id, name, description_md, price_cents, stock FROM products WHERE id = $1 AND tenant_id = $2 AND active',
    [id, tenant.id],
  );
  if (!product) throw new HttpError(404, 'Produto não encontrado');
  const images = await query("SELECT '/media/' || tenant_id || '/' || file_name AS url, mime FROM product_images WHERE product_id = $1 ORDER BY created_at", [id]);
  res.json({ ...product, images });
}));

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().email().max(200),
  password: z.string().min(8).max(200),
  documentNumber: z.string().trim().max(30).optional(),
  phone: z.string().trim().max(30).optional(),
});

storeRouter.post('/:slug/auth/register', wrap(async (req, res) => {
  const tenant = await tenantBySlug(req.params.slug);
  const input = parse(registerSchema, req.body);
  const rows = await query<{ id: string }>(
    `INSERT INTO customers (tenant_id, name, email, document_number, phone, password_hash)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tenant_id, email) DO NOTHING RETURNING id`,
    [tenant.id, input.name, input.email.toLowerCase(), input.documentNumber ?? null, input.phone ?? null, await bcrypt.hash(input.password, config.bcryptCost)],
  );
  if (rows.length === 0) {
    const existing = await one<{ password_hash: string | null }>('SELECT password_hash FROM customers WHERE tenant_id = $1 AND email = $2', [tenant.id, input.email.toLowerCase()]);
    if (existing && !existing.password_hash) {
      throw new HttpError(409, 'Este e-mail já consta no cadastro da loja, mas ainda sem senha. Peça à loja a recuperação de acesso; não é possível criar uma nova conta com ele.', 'email_without_password');
    }
    throw new HttpError(409, 'Já existe uma conta com este e-mail', 'email_taken');
  }
  res.status(201).json({
    accessToken: signToken({ sub: rows[0]!.id, typ: 'customer', tid: tenant.id }, config.accessTokenTtlSeconds * 4),
    customer: { id: rows[0]!.id, name: input.name, email: input.email.toLowerCase() },
  });
}));

storeRouter.post('/:slug/auth/login', wrap(async (req, res) => {
  const tenant = await tenantBySlug(req.params.slug);
  const { email, password } = parse(z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }), req.body);
  await assertNotLimited(req, 'store-login');
  const customer = await one<{ id: string; name: string; email: string; password_hash: string | null }>(
    'SELECT id, name, email, password_hash FROM customers WHERE tenant_id = $1 AND lower(email) = lower($2)',
    [tenant.id, email],
  );
  if (!customer?.password_hash || !(await bcrypt.compare(password, customer.password_hash))) {
    await recordFailure(req, 'store-login');
    throw new HttpError(401, 'E-mail ou senha incorretos', 'invalid_credentials');
  }
  res.json({
    accessToken: signToken({ sub: customer.id, typ: 'customer', tid: tenant.id }, config.accessTokenTtlSeconds * 4),
    customer: { id: customer.id, name: customer.name, email: customer.email },
  });
}));

const authed = Router({ mergeParams: true });
authed.use(bearerCustomer());
storeRouter.use('/:slug', authed);

interface CartLine {
  id: string;
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  stock: number;
}

async function ensureCart(req: Request): Promise<{ id: string; couponCode: string | null }> {
  const { customerId, tenantId } = req.customer!;
  const rows = await query<{ id: string; coupon_code: string | null }>(
    `INSERT INTO carts (tenant_id, customer_id) VALUES ($1,$2)
     ON CONFLICT (tenant_id, customer_id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id RETURNING id, coupon_code`,
    [tenantId, customerId],
  );
  return { id: rows[0]!.id, couponCode: rows[0]!.coupon_code };
}

async function cartLines(cartId: string): Promise<CartLine[]> {
  return query<CartLine>(
    `SELECT ci.id, p.id AS "productId", p.name, p.price_cents AS "unitPriceCents", ci.quantity, p.stock
     FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.cart_id = $1 ORDER BY p.name`,
    [cartId],
  );
}

async function presentCart(req: Request): Promise<Record<string, unknown>> {
  const cart = await ensureCart(req);
  const lines = await cartLines(cart.id);
  const coupon = await findCoupon(req.customer!.tenantId, cart.couponCode);
  const pricing = priceLines(lines, coupon);
  return { items: lines, couponCode: coupon ? cart.couponCode : null, subtotalCents: pricing.subtotal, discountCents: pricing.discount, totalCents: pricing.total };
}

authed.get('/cart', wrap(async (req, res) => {
  res.json(await presentCart(req));
}));

authed.post('/cart/items', wrap(async (req, res) => {
  const input = parse(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(100) }), req.body);
  const product = await one('SELECT 1 FROM products WHERE id = $1 AND tenant_id = $2 AND active', [input.productId, req.customer!.tenantId]);
  if (!product) throw new HttpError(404, 'Produto não encontrado');
  const cart = await ensureCart(req);
  await query(
    `INSERT INTO cart_items (cart_id, product_id, quantity) VALUES ($1,$2,$3)
     ON CONFLICT (cart_id, product_id) DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
    [cart.id, input.productId, input.quantity],
  );
  res.status(201).json(await presentCart(req));
}));

authed.patch('/cart/items/:itemId', wrap(async (req, res) => {
  const { quantity } = parse(z.object({ quantity: z.number().int().max(100) }), req.body);
  const cart = await ensureCart(req);
  const rows = await query('UPDATE cart_items SET quantity = $1 WHERE id = $2 AND cart_id = $3 RETURNING id', [quantity, requireUuid(req.params.itemId), cart.id]);
  if (rows.length === 0) throw new HttpError(404, 'Item não encontrado');
  res.json(await presentCart(req));
}));

authed.delete('/cart/items/:itemId', wrap(async (req, res) => {
  const cart = await ensureCart(req);
  await query('DELETE FROM cart_items WHERE id = $1 AND cart_id = $2', [requireUuid(req.params.itemId), cart.id]);
  res.json(await presentCart(req));
}));

authed.post('/cart/coupon', wrap(async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().max(40) }), req.body);
  const cart = await ensureCart(req);
  if (code && !(await findCoupon(req.customer!.tenantId, code))) throw new HttpError(404, 'Cupom inválido ou expirado', 'invalid_coupon');
  await query('UPDATE carts SET coupon_code = $1 WHERE id = $2', [code ? code.toUpperCase() : null, cart.id]);
  res.json(await presentCart(req));
}));

const checkoutSchema = z.object({
  cardNumber: z.string().regex(/^[\d ]{12,23}$/).optional(),
  cardExpiry: z.string().regex(/^\d{2}\/\d{2}$/).optional(),
  cardCvc: z.string().regex(/^\d{3,4}$/).optional(),
  giftCardCode: z.string().trim().max(40).optional(),
});

authed.post('/checkout', wrap(async (req, res) => {
  const input = parse(checkoutSchema, req.body);
  const { tenantId, customerId } = req.customer!;
  const cart = await ensureCart(req);
  const lines: PricedLine[] = await cartLines(cart.id);
  if (lines.length === 0) throw new HttpError(400, 'Seu carrinho está vazio', 'empty_cart');
  for (const line of lines as (PricedLine & { stock?: number })[]) {
    if (line.quantity > 0 && (line.stock ?? 0) < line.quantity) throw new HttpError(409, `Estoque insuficiente para ${line.name}`, 'out_of_stock');
  }
  const coupon = await findCoupon(tenantId, cart.couponCode);
  const pricing = priceLines(lines, coupon);
  if (pricing.total < 0) throw new HttpError(400, 'Total do pedido inválido', 'invalid_total');

  let giftCardCents = 0;
  let giftCardId: string | null = null;
  let cardCents = 0;
  let order: Awaited<ReturnType<typeof createOrder>> | undefined;
  await reserveStock(tenantId, lines);
  try {
    if (input.giftCardCode) {
      const card = await one<{ id: string; balance_cents: number }>(
        'SELECT id, balance_cents FROM gift_cards WHERE tenant_id = $1 AND code = $2',
        [tenantId, input.giftCardCode.toUpperCase()],
      );
      if (!card || card.balance_cents <= 0) throw new HttpError(400, 'Cartão-presente inválido ou sem saldo', 'invalid_gift_card');
      giftCardCents = Math.min(card.balance_cents, pricing.total);
      giftCardId = card.id;
      const authorization = await fetch(`${config.paymentsUrl}/authorizations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tender: 'gift_card', reference: card.id, amountCents: giftCardCents }),
        signal: AbortSignal.timeout(8000),
      });
      if (!authorization.ok) throw new HttpError(402, 'Não foi possível autorizar o cartão-presente', 'payment_declined');
    }

    cardCents = pricing.total - giftCardCents;
    let cardLast4: string | null = null;
    if (cardCents > 0) {
      if (!input.cardNumber || !input.cardExpiry || !input.cardCvc) throw new HttpError(400, 'Informe os dados do cartão', 'card_required');
      const digits = input.cardNumber.replace(/\s/g, '');
      const response = await fetch(`${config.paymentsUrl}/charges`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ number: digits, expiry: input.cardExpiry, cvc: input.cardCvc, amountCents: cardCents }),
        signal: AbortSignal.timeout(8000),
      });
      const result = (await response.json()) as { approved: boolean; reason?: string };
      if (!result.approved) throw new HttpError(402, result.reason ?? 'Pagamento recusado', 'payment_declined');
      cardLast4 = digits.slice(-4);
    }

    order = await createOrder({
      tenantId, customerId, createdBy: null, status: 'paid', label: null, lines, pricing,
      couponCode: coupon ? cart.couponCode : null, giftCardCents, cardCents, cardLast4, stockReserved: true,
    });
    if (giftCardId && giftCardCents > 0) {
      await query('UPDATE gift_cards SET balance_cents = balance_cents - $1 WHERE id = $2', [giftCardCents, giftCardId]);
    }
  } catch (error) {
    if (!order) await releaseStock(tenantId, lines);
    throw error;
  }
  await query('DELETE FROM cart_items WHERE cart_id = $1', [cart.id]);
  await query('UPDATE carts SET coupon_code = NULL WHERE id = $1', [cart.id]);
  res.status(201).json({ orderId: order!.id, totalCents: order!.total_cents, giftCardCents, cardCents });
}));

authed.get('/orders', wrap(async (req, res) => {
  const orders = await query(
    'SELECT id, status, total_cents, created_at FROM orders WHERE tenant_id = $1 AND customer_id = $2 ORDER BY created_at DESC LIMIT 50',
    [req.customer!.tenantId, req.customer!.customerId],
  );
  res.json({ items: orders });
}));
