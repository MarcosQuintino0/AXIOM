import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { one, query } from '../db.js';
import { enqueue } from '../redis.js';
import { HttpError, parse, wrap } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { signedDownloadPath, verifyDownload } from '../services/signing.js';

export const exportsRouter = Router();

exportsRouter.get('/:id/download', wrap(async (req, res) => {
  const id = String(req.params.id);
  if (!/^\d+$/.test(id) || !verifyDownload(id, String(req.query.exp ?? ''), String(req.query.sig ?? ''))) {
    throw new HttpError(403, 'Link de download inválido ou expirado', 'invalid_signature');
  }
  const row = await one<{ file_name: string | null; status: string; kind: string }>('SELECT file_name, status, kind FROM exports WHERE id = $1', [id]);
  if (!row || row.status !== 'ready' || !row.file_name) throw new HttpError(404, 'Exportação não encontrada');
  const content = await fs.readFile(path.join(config.exportsDir, path.basename(row.file_name)));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${row.kind}-${id}.csv"`);
  res.send(content);
}));

exportsRouter.use(requireAuth, requireRole('owner'));

exportsRouter.get('/', wrap(async (req, res) => {
  const rows = await query<{ id: string; kind: string; status: string; created_at: Date }>(
    'SELECT id, kind, status, created_at FROM exports WHERE tenant_id = $1 ORDER BY id DESC LIMIT 50',
    [req.auth!.tenantId],
  );
  res.json({ items: rows.map((r) => ({ ...r, downloadUrl: r.status === 'ready' ? signedDownloadPath(Number(r.id)) : null })) });
}));

exportsRouter.post('/', wrap(async (req, res) => {
  const { kind } = parse(z.object({ kind: z.enum(['customers', 'orders']) }), req.body);
  const [row] = await query<{ id: string }>(
    'INSERT INTO exports (tenant_id, kind, created_by) VALUES ($1,$2,$3) RETURNING id',
    [req.auth!.tenantId, kind, req.auth!.userId],
  );
  await enqueue({ type: 'export', exportId: row!.id });
  res.status(202).json({ id: row!.id });
}));
