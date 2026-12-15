import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const couponsRouter = Router();
export const giftCardsRouter = Router();

couponsRouter.use(requireAuth, requireRole('owner', 'manager'));
giftCardsRouter.use(requireAuth, requireRole('owner', 'manager'));

couponsRouter.get('/', wrap(async (req, res) => {
  res.json({ items: await query('SELECT id, code, kind, value, active FROM coupons WHERE tenant_id = $1 ORDER BY code', [req.auth!.tenantId]) });
}));

couponsRouter.post('/', wrap(async (req, res) => {
  const input = parse(z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,30}$/),
    kind: z.enum(['percent', 'fixed']),
    value: z.number().int().min(1).max(1_000_000),
  }).refine((c) => c.kind !== 'percent' || c.value <= 100, 'percentual acima de 100'), req.body);
  const rows = await query<{ id: string }>(
    'INSERT INTO coupons (tenant_id, code, kind, value) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, code) DO NOTHING RETURNING id',
    [req.auth!.tenantId, input.code.toUpperCase(), input.kind, input.value],
  );
  if (rows.length === 0) throw new HttpError(409, 'Cupom já existe', 'duplicate_code');
  res.status(201).json({ id: rows[0]!.id });
}));

couponsRouter.patch('/:id', wrap(async (req, res) => {
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  await query('UPDATE coupons SET active = $1 WHERE id = $2 AND tenant_id = $3', [active, requireUuid(req.params.id), req.auth!.tenantId]);
  res.status(204).end();
}));

giftCardsRouter.get('/', wrap(async (req, res) => {
  res.json({ items: await query('SELECT id, code, balance_cents FROM gift_cards WHERE tenant_id = $1 ORDER BY code', [req.auth!.tenantId]) });
}));

giftCardsRouter.post('/', wrap(async (req, res) => {
  const input = parse(z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{4,40}$/),
    balanceCents: z.number().int().min(100).max(5_000_000),
  }), req.body);
  const rows = await query<{ id: string }>(
    'INSERT INTO gift_cards (tenant_id, code, balance_cents) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, code) DO NOTHING RETURNING id',
    [req.auth!.tenantId, input.code.toUpperCase(), input.balanceCents],
  );
  if (rows.length === 0) throw new HttpError(409, 'Cartão-presente já existe', 'duplicate_code');
  res.status(201).json({ id: rows[0]!.id });
}));
