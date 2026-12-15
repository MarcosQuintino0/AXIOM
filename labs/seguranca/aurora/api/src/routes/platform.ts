import { Router } from 'express';
import { query } from '../db.js';
import { wrap } from '../lib/errors.js';
import { requireAuth, requirePlatformAdmin, requireUserPrincipal } from '../middleware/auth.js';

export const platformRouter = Router();
platformRouter.use(requireAuth, requireUserPrincipal, requirePlatformAdmin);

platformRouter.get('/stats', wrap(async (_req, res) => {
  const [row] = await query<{ tenants: string; users: string; orders: string; revenue: string }>(
    `SELECT (SELECT count(*) FROM tenants) AS tenants, (SELECT count(*) FROM users) AS users,
            (SELECT count(*) FROM orders) AS orders, (SELECT COALESCE(sum(total_cents),0) FROM orders WHERE status <> 'cancelled') AS revenue`,
  );
  res.json({ tenants: Number(row!.tenants), users: Number(row!.users), orders: Number(row!.orders), revenueCents: Number(row!.revenue) });
}));

platformRouter.get('/tenants', wrap(async (_req, res) => {
  res.json({
    items: await query(
      `SELECT t.id, t.name, t.slug, t.created_at,
              (SELECT count(*) FROM memberships m WHERE m.tenant_id = t.id) AS members,
              (SELECT count(*) FROM orders o WHERE o.tenant_id = t.id) AS orders
       FROM tenants t ORDER BY t.id`,
    ),
  });
}));

platformRouter.get('/users', wrap(async (_req, res) => {
  res.json({ items: await query('SELECT id, name, email, mfa_enabled, created_at FROM users ORDER BY email LIMIT 200') });
}));
