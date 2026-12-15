import fs from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';

const EXPORTS_DIR = process.env.EXPORTS_DIR ?? '/data/exports';

function cell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function safeCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return cell(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);
}

async function customersCsv(pool: pg.Pool, tenantId: string): Promise<string> {
  const { rows } = await pool.query<{ name: string; email: string; document_number: string | null; phone: string | null; notes: string | null }>(
    'SELECT name, email, document_number, phone, notes FROM customers WHERE tenant_id = $1 ORDER BY name',
    [tenantId],
  );
  const lines = ['name,email,document_number,phone,notes'];
  for (const r of rows) lines.push([r.name, r.email, r.document_number, r.phone, r.notes].map(cell).join(','));
  return `${lines.join('\n')}\n`;
}

async function ordersCsv(pool: pg.Pool, tenantId: string): Promise<string> {
  const { rows } = await pool.query<{ id: string; status: string; total_cents: number; label: string | null; created_at: Date; customer: string | null }>(
    `SELECT o.id, o.status, o.total_cents, o.label, o.created_at, c.name AS customer
     FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.tenant_id = $1 ORDER BY o.created_at`,
    [tenantId],
  );
  const lines = ['id,created_at,status,customer,label,total'];
  for (const r of rows) {
    lines.push([r.id, r.created_at.toISOString(), r.status, r.customer, r.label, (r.total_cents / 100).toFixed(2)].map(safeCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export async function runExport(pool: pg.Pool, exportId: number): Promise<void> {
  const { rows } = await pool.query<{ tenant_id: string; kind: 'customers' | 'orders' }>('SELECT tenant_id, kind FROM exports WHERE id = $1', [exportId]);
  const job = rows[0];
  if (!job) return;
  await pool.query("UPDATE exports SET status = 'running' WHERE id = $1", [exportId]);
  try {
    const content = job.kind === 'customers' ? await customersCsv(pool, job.tenant_id) : await ordersCsv(pool, job.tenant_id);
    const fileName = `export-${exportId}.csv`;
    await fs.mkdir(EXPORTS_DIR, { recursive: true });
    await fs.writeFile(path.join(EXPORTS_DIR, fileName), content, 'utf8');
    await pool.query("UPDATE exports SET status = 'ready', file_name = $2 WHERE id = $1", [exportId, fileName]);
  } catch (error) {
    console.error('[worker] export failed', error);
    await pool.query("UPDATE exports SET status = 'failed' WHERE id = $1", [exportId]);
  }
}
