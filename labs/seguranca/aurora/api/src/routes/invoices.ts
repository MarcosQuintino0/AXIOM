import { Router } from 'express';
import { one, query } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { formatBrl } from '../lib/money.js';
import { renderTextPdf } from '../lib/pdf.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { z } from 'zod';

export const invoicesRouter = Router();
invoicesRouter.use(requireAuth, requireRole('owner', 'manager', 'seller', 'viewer'));

invoicesRouter.get('/', wrap(async (req, res) => {
  res.json({
    items: await query(
      `SELECT id, number, customer_name, total_cents, issued_at FROM invoices
       WHERE tenant_id = $1 ORDER BY number DESC LIMIT 100`,
      [req.auth!.tenantId],
    ),
  });
}));

interface InvoiceRow {
  number: string;
  tenant_id: string;
  customer_name: string;
  lines: { name: string; unitPriceCents: number; quantity: number }[];
  total_cents: number;
  issued_at: Date;
}

invoicesRouter.get('/by-number/:number/pdf', wrap(async (req, res) => {
  const number = parse(z.coerce.number().int().positive(), req.params.number);
  const invoice = await one<InvoiceRow & { tenant_name: string }>(
    `SELECT i.number, i.tenant_id, i.customer_name, i.lines, i.total_cents, i.issued_at, t.name AS tenant_name
     FROM invoices i JOIN tenants t ON t.id = i.tenant_id WHERE i.number = $1`,
    [number],
  );
  if (!invoice) throw new HttpError(404, 'Fatura não encontrada');
  const lines = [
    `Emitente: ${invoice.tenant_name}`,
    `Cliente: ${invoice.customer_name}`,
    `Emissao: ${invoice.issued_at.toISOString().slice(0, 10)}`,
    '',
    ...invoice.lines.map((l) => `${l.quantity} x ${l.name} - ${formatBrl(l.unitPriceCents)}`),
    '',
    `Total: ${formatBrl(invoice.total_cents)}`,
  ];
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="fatura-${invoice.number}.pdf"`);
  res.send(renderTextPdf(`Fatura ${invoice.number}`, lines));
}));

invoicesRouter.get('/:id', wrap(async (req, res) => {
  const invoice = await one(
    `SELECT id, number, order_id, customer_name, lines, total_cents, issued_at FROM invoices
     WHERE id = $1 AND tenant_id = $2`,
    [requireUuid(req.params.id), req.auth!.tenantId],
  );
  if (!invoice) throw new HttpError(404, 'Fatura não encontrada');
  res.json(invoice);
}));
