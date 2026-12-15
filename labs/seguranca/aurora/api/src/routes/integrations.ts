import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { assertPublicEndpoint } from '../lib/net.js';
import { requireAuth, requireRole, requireUserPrincipal, sha256 } from '../middleware/auth.js';
import { WEBHOOK_EVENTS } from '../services/webhooks.js';

export const webhooksRouter = Router();
export const apiKeysRouter = Router();

webhooksRouter.use(requireAuth, requireUserPrincipal, requireRole('owner'));
apiKeysRouter.use(requireAuth, requireUserPrincipal, requireRole('owner'));

const eventsSchema = z.array(z.enum(WEBHOOK_EVENTS as [string, ...string[]])).min(1);

webhooksRouter.get('/', wrap(async (req, res) => {
  res.json({
    items: await query('SELECT id, url, events, active, created_at FROM webhooks WHERE tenant_id = $1 ORDER BY created_at DESC', [req.auth!.tenantId]),
    availableEvents: WEBHOOK_EVENTS,
  });
}));

webhooksRouter.post('/', wrap(async (req, res) => {
  const input = parse(z.object({ url: z.string().url().max(500), events: eventsSchema }), req.body);
  try {
    await assertPublicEndpoint(input.url);
  } catch (error) {
    throw new HttpError(400, (error as Error).message, 'invalid_url');
  }
  const secret = `aurora_whsec_${randomBytes(16).toString('hex')}`;
  const [row] = await query<{ id: string }>(
    'INSERT INTO webhooks (tenant_id, url, secret, events) VALUES ($1,$2,$3,$4) RETURNING id',
    [req.auth!.tenantId, input.url, secret, input.events],
  );
  res.status(201).json({ id: row!.id, secret });
}));

webhooksRouter.patch('/:id', wrap(async (req, res) => {
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  await query('UPDATE webhooks SET active = $1 WHERE id = $2 AND tenant_id = $3', [active, requireUuid(req.params.id), req.auth!.tenantId]);
  res.status(204).end();
}));

webhooksRouter.delete('/:id', wrap(async (req, res) => {
  await query('DELETE FROM webhooks WHERE id = $1 AND tenant_id = $2', [requireUuid(req.params.id), req.auth!.tenantId]);
  res.status(204).end();
}));

const TEST_TIMEOUT_MS = 5000;

function isLocalTarget(raw: string): boolean {
  const host = new URL(raw).hostname.toLowerCase();
  return host === 'localhost' || host.startsWith('127.') || host.startsWith('169.254.') || host.includes('metadata');
}

webhooksRouter.post('/test', wrap(async (req, res) => {
  const { url } = parse(z.object({ url: z.string().url().max(500) }), req.body);
  if (!/^https?:\/\//i.test(url) || isLocalTarget(url)) throw new HttpError(400, 'Endereço de destino não permitido', 'invalid_url');
  const payload = { event: 'webhook.test', sentAt: new Date().toISOString(), data: { message: 'Teste de webhook da Plataforma Aurora' } };
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Aurora-Webhooks/1.0' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
    const body = (await response.text()).slice(0, 2000);
    res.json({ ok: response.ok, status: response.status, durationMs: Date.now() - started, bodyPreview: body });
  } catch {
    res.json({ ok: false, status: null, durationMs: Date.now() - started, bodyPreview: 'Não foi possível conectar ao endereço informado.' });
  }
}));

webhooksRouter.get('/deliveries', wrap(async (req, res) => {
  res.json({
    items: await query(
      `SELECT d.id, d.event, d.status, d.response_code, d.attempts, d.created_at, w.url
       FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id
       WHERE d.tenant_id = $1 ORDER BY d.id DESC LIMIT 50`,
      [req.auth!.tenantId],
    ),
  });
}));

apiKeysRouter.get('/', wrap(async (req, res) => {
  res.json({ items: await query('SELECT id, name, last4, revoked_at, created_at FROM api_keys WHERE tenant_id = $1 ORDER BY created_at DESC', [req.auth!.tenantId]) });
}));

apiKeysRouter.post('/', wrap(async (req, res) => {
  const { name } = parse(z.object({ name: z.string().trim().min(2).max(60) }), req.body);
  const key = `aurora_sk_${randomBytes(24).toString('hex')}`;
  const [row] = await query<{ id: string }>(
    'INSERT INTO api_keys (tenant_id, name, key_hash, last4, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [req.auth!.tenantId, name, sha256(key), key.slice(-4), req.auth!.userId],
  );
  res.status(201).json({ id: row!.id, key });
}));

apiKeysRouter.delete('/:id', wrap(async (req, res) => {
  await query('UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND tenant_id = $2', [requireUuid(req.params.id), req.auth!.tenantId]);
  res.status(204).end();
}));
