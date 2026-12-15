import { Router } from 'express';
import { z } from 'zod';
import { one, query } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { maskDocument, maskPhone } from '../lib/money.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const customersRouter = Router();
customersRouter.use(requireAuth, requireRole('owner', 'manager', 'seller'));

interface CustomerRow {
  id: string;
  name: string;
  email: string;
  document_number: string | null;
  phone: string | null;
  notes: string | null;
  created_at: Date;
}

function present(row: CustomerRow, role: string): Record<string, unknown> {
  const full = role === 'owner' || role === 'manager';
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    documentNumber: full ? row.document_number : maskDocument(row.document_number),
    phone: full ? row.phone : maskPhone(row.phone),
    notes: full ? row.notes : null,
    createdAt: row.created_at,
  };
}

customersRouter.get('/', wrap(async (req, res) => {
  const rows = await query<CustomerRow>(
    'SELECT id, name, email, document_number, phone, notes, created_at FROM customers WHERE tenant_id = $1 ORDER BY name LIMIT 200',
    [req.auth!.tenantId],
  );
  res.json({ items: rows.map((r) => present(r, req.auth!.role)) });
}));

customersRouter.get('/:id', wrap(async (req, res) => {
  const row = await one<CustomerRow>(
    'SELECT id, name, email, document_number, phone, notes, created_at FROM customers WHERE id = $1 AND tenant_id = $2',
    [requireUuid(req.params.id), req.auth!.tenantId],
  );
  if (!row) throw new HttpError(404, 'Cliente não encontrado');
  const orders = await query('SELECT id, status, total_cents, created_at FROM orders WHERE customer_id = $1 AND tenant_id = $2 ORDER BY created_at DESC LIMIT 20', [row.id, req.auth!.tenantId]);
  res.json({ ...present(row, req.auth!.role), orders });
}));

const customerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().email().max(200),
  documentNumber: z.string().trim().max(30).nullish(),
  phone: z.string().trim().max(30).nullish(),
  notes: z.string().max(2000).nullish(),
});

customersRouter.post('/', requireRole('owner', 'manager', 'seller'), wrap(async (req, res) => {
  const input = parse(customerSchema, req.body);
  const [row] = await query<{ id: string }>(
    `INSERT INTO customers (tenant_id, name, email, document_number, phone, notes)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tenant_id, email) DO NOTHING RETURNING id`,
    [req.auth!.tenantId, input.name, input.email.toLowerCase(), input.documentNumber ?? null, input.phone ?? null, input.notes ?? null],
  );
  if (!row) throw new HttpError(409, 'Já existe um cliente com este e-mail', 'duplicate_email');
  res.status(201).json({ id: row.id });
}));

customersRouter.patch('/:id', requireRole('owner', 'manager'), wrap(async (req, res) => {
  const input = parse(customerSchema.partial(), req.body);
  const rows = await query(
    `UPDATE customers SET name = COALESCE($3, name), phone = COALESCE($4, phone), notes = COALESCE($5, notes),
       document_number = COALESCE($6, document_number)
     WHERE id = $1 AND tenant_id = $2 RETURNING id`,
    [requireUuid(req.params.id), req.auth!.tenantId, input.name ?? null, input.phone ?? null, input.notes ?? null, input.documentNumber ?? null],
  );
  if (rows.length === 0) throw new HttpError(404, 'Cliente não encontrado');
  res.status(204).end();
}));
