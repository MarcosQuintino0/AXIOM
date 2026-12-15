import { Router } from 'express';
import { REVENUE_STATUSES } from '../services/orders.js';
import { buildSchema } from 'graphql';
import { createHandler } from 'graphql-http/lib/use/express';
import { query } from '../db.js';
import { HttpError, wrap } from '../lib/errors.js';
import { loadUserContext, verifyBearer } from '../middleware/auth.js';
import type { AuthContext } from '../types.js';

export const graphqlRouter = Router();

const schema = buildSchema(`
  type Query {
    me: Me!
    products(limit: Int = 50): [Product!]!
    orders(limit: Int = 50): [Order!]!
    customers(limit: Int = 50): [Customer!]!
    salesSummary(from: String, to: String): SalesSummary!
  }
  type Me { email: String! role: String! tenantId: String! }
  type Product { id: ID! sku: String! name: String! priceCents: Int! stock: Int! }
  type Order { id: ID! status: String! totalCents: Int! createdAt: String! }
  type Customer { id: ID! name: String! email: String! documentNumber: String phone: String createdAt: String! }
  type SalesSummary { orders: Int! revenueCents: Int! }
`);

interface Ctx {
  auth: AuthContext;
}

const clamp = (n: number | undefined): number => Math.max(1, Math.min(n ?? 50, 200));

const rootValue = {
  me: (_args: unknown, ctx: Ctx) => ({ email: ctx.auth.email, role: ctx.auth.role, tenantId: ctx.auth.tenantId }),
  products: (args: { limit?: number }, ctx: Ctx) =>
    query('SELECT id, sku, name, price_cents AS "priceCents", stock FROM products WHERE tenant_id = $1 AND active ORDER BY name LIMIT $2', [ctx.auth.tenantId, clamp(args.limit)]),
  orders: (args: { limit?: number }, ctx: Ctx) =>
    query('SELECT id, status, total_cents AS "totalCents", created_at::text AS "createdAt" FROM orders WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2', [ctx.auth.tenantId, clamp(args.limit)]),
  customers: (args: { limit?: number }, ctx: Ctx) => {
    if (!['owner', 'manager', 'seller'].includes(ctx.auth.role)) throw new HttpError(403, 'Permissão insuficiente');
    return query(
      `SELECT id, name, email, document_number AS "documentNumber", phone, created_at::text AS "createdAt"
       FROM customers WHERE tenant_id = $1 ORDER BY name LIMIT $2`,
      [ctx.auth.tenantId, clamp(args.limit)],
    );
  },
  salesSummary: async (args: { from?: string; to?: string }, ctx: Ctx) => {
    if (!['owner', 'manager'].includes(ctx.auth.role)) throw new HttpError(403, 'Permissão insuficiente');
    const [row] = await query<{ orders: string; revenue: string }>(
      `SELECT count(*) AS orders, COALESCE(sum(total_cents), 0) AS revenue FROM orders
       WHERE tenant_id = $1 AND status = ANY($4::text[])
         AND created_at >= COALESCE($2::date, '2000-01-01') AND created_at < COALESCE($3::date, '2100-01-01')`,
      [ctx.auth.tenantId, args.from ?? null, args.to ?? null, REVENUE_STATUSES],
    );
    return { orders: Number(row!.orders), revenueCents: Number(row!.revenue) };
  },
};

const handler = createHandler<{ auth: AuthContext }>({
  schema,
  rootValue,
  context: (req) => (req.raw as unknown as { auth: AuthContext }),
});

graphqlRouter.use(wrap(async (req, _res, next) => {
  const claims = verifyBearer(req);
  req.auth = await loadUserContext(claims);
  next();
}), handler as unknown as import('express').RequestHandler);

export type { Ctx };
