import { Router } from 'express';
import multer from 'multer';
import _ from 'lodash';
import { z } from 'zod';
import { one, query } from '../db.js';
import { HttpError, parse, wrap } from '../lib/errors.js';
import { requireAuth, requireUserPrincipal, isPlatformAdmin } from '../middleware/auth.js';
import { sanitizeSvg } from '../lib/svg.js';

export const meRouter = Router();
meRouter.use(requireAuth, requireUserPrincipal);

const DEFAULT_PREFERENCES = {
  theme: 'light',
  language: 'pt-BR',
  notifications: { email: true, orderPaid: true, lowStock: false },
  layout: { dashboard: ['sales', 'orders', 'stock'], density: 'comfortable' },
};

meRouter.get('/', wrap(async (req, res) => {
  const user = await one<{ id: string; email: string; name: string; preferences: Record<string, unknown>; mfa_enabled: boolean; avatar_mime: string | null }>(
    'SELECT id, email, name, preferences, mfa_enabled, avatar_mime FROM users WHERE id = $1',
    [req.auth!.userId],
  );
  const tenants = await query<{ id: string; name: string; slug: string; role: string }>(
    `SELECT t.id, t.name, t.slug, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id
     WHERE m.user_id = $1 ORDER BY t.id`,
    [req.auth!.userId],
  );
  const current = tenants.find((t) => t.id === req.auth!.tenantId);
  res.json({
    user: { id: user!.id, email: user!.email, name: user!.name, mfaEnabled: user!.mfa_enabled, hasAvatar: Boolean(user!.avatar_mime) },
    tenant: current ?? null,
    role: current?.role ?? req.auth!.role,
    tenants,
    preferences: _.defaultsDeep({}, user!.preferences, DEFAULT_PREFERENCES),
    platformAdmin: isPlatformAdmin(req.auth!),
  });
}));

const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark']).optional(),
  language: z.enum(['pt-BR', 'en-US']).optional(),
  notifications: z.record(z.string(), z.unknown()).optional(),
  layout: z.record(z.string(), z.unknown()).optional(),
}).loose();

meRouter.patch('/preferences', wrap(async (req, res) => {
  const patch = parse(preferencesSchema, req.body);
  const current = await one<{ preferences: Record<string, unknown> }>('SELECT preferences FROM users WHERE id = $1', [req.auth!.userId]);
  const merged = _.defaultsDeep({}, patch, current!.preferences, DEFAULT_PREFERENCES);
  await query('UPDATE users SET preferences = $1 WHERE id = $2', [JSON.stringify(merged), req.auth!.userId]);
  res.json({ preferences: merged });
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 512 * 1024, files: 1 } });

meRouter.post('/avatar', upload.single('file'), wrap(async (req, res) => {
  const file = req.file;
  if (!file) throw new HttpError(400, 'Envie um arquivo no campo "file"');
  let content: Buffer;
  const mime = file.mimetype;
  if (mime === 'image/svg+xml') {
    content = Buffer.from(sanitizeSvg(file.buffer.toString('utf8')), 'utf8');
  } else if (mime === 'image/png' || mime === 'image/jpeg') {
    content = file.buffer;
  } else {
    throw new HttpError(415, 'Formato não suportado');
  }
  await query('UPDATE users SET avatar_mime = $1, avatar_data = $2 WHERE id = $3', [mime, content, req.auth!.userId]);
  res.status(204).end();
}));

meRouter.get('/avatar', wrap(async (req, res) => {
  const row = await one<{ avatar_mime: string | null; avatar_data: Buffer | null }>('SELECT avatar_mime, avatar_data FROM users WHERE id = $1', [req.auth!.userId]);
  if (!row?.avatar_data || !row.avatar_mime) throw new HttpError(404, 'Sem avatar');
  res.setHeader('Content-Type', row.avatar_mime);
  res.setHeader('Content-Disposition', 'attachment; filename="avatar"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox; default-src \'none\'; style-src \'unsafe-inline\'');
  res.send(row.avatar_data);
}));
