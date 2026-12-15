import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { one, query, withTx } from '../db.js';
import { redis } from '../redis.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { sendMail } from '../lib/mail.js';
import { requireAuth, requireRole, requireUserPrincipal } from '../middleware/auth.js';
import type { Role } from '../types.js';

export const teamRouter = Router();
export const inviteRouter = Router();

const ROLE_VALUES = ['owner', 'manager', 'seller', 'viewer'] as const;

teamRouter.use(requireAuth, requireUserPrincipal, requireRole('owner'));

teamRouter.get('/', wrap(async (req, res) => {
  const members = await query(
    `SELECT u.id, u.name, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = $1 ORDER BY u.name`,
    [req.auth!.tenantId],
  );
  const invites = await query(
    `SELECT id, email, role, expires_at FROM invites
     WHERE tenant_id = $1 AND accepted_at IS NULL AND expires_at > now() ORDER BY created_at DESC`,
    [req.auth!.tenantId],
  );
  res.json({ members, invites });
}));

teamRouter.post('/invites', wrap(async (req, res) => {
  const { email, role } = parse(z.object({
    email: z.string().email().max(200),
    role: z.enum(['manager', 'seller', 'viewer']),
  }), req.body);
  const token = randomBytes(24).toString('hex');
  const tenant = await one<{ name: string }>('SELECT name FROM tenants WHERE id = $1', [req.auth!.tenantId]);
  const [invite] = await query<{ id: string }>(
    `INSERT INTO invites (tenant_id, email, role, token, invited_by, expires_at)
     VALUES ($1,$2,$3,$4,$5, now() + interval '7 days') RETURNING id`,
    [req.auth!.tenantId, email.toLowerCase(), role, token, req.auth!.userId],
  );
  await sendMail(email, `Convite para ${tenant!.name} na Plataforma Aurora`,
    `Você foi convidado(a) para a equipe de ${tenant!.name} como ${role}.\n\nAceite o convite em:\n${config.publicUrl}/convite/${token}\n`);
  res.status(201).json({ id: invite!.id });
}));

teamRouter.delete('/invites/:id', wrap(async (req, res) => {
  await query('DELETE FROM invites WHERE id = $1 AND tenant_id = $2', [requireUuid(req.params.id), req.auth!.tenantId]);
  res.status(204).end();
}));

teamRouter.patch('/members/:userId', wrap(async (req, res) => {
  const { role } = parse(z.object({ role: z.enum(ROLE_VALUES) }), req.body);
  const userId = requireUuid(req.params.userId);
  if (userId === req.auth!.userId) throw new HttpError(409, 'Você não pode alterar o próprio papel');
  const rows = await query('UPDATE memberships SET role = $1 WHERE user_id = $2 AND tenant_id = $3 RETURNING user_id', [role, userId, req.auth!.tenantId]);
  if (rows.length === 0) throw new HttpError(404, 'Membro não encontrado');
  await redis.del(`perm:${userId}`);
  res.status(204).end();
}));

teamRouter.delete('/members/:userId', wrap(async (req, res) => {
  const userId = requireUuid(req.params.userId);
  if (userId === req.auth!.userId) throw new HttpError(409, 'Você não pode remover a si mesmo');
  await query('DELETE FROM memberships WHERE user_id = $1 AND tenant_id = $2', [userId, req.auth!.tenantId]);
  await redis.del(`perm:${userId}`);
  res.status(204).end();
}));

interface InviteRow {
  id: string;
  tenant_id: string;
  email: string;
  role: Role;
  tenant_name: string;
}

async function findInvite(token: string): Promise<InviteRow> {
  const invite = await one<InviteRow>(
    `SELECT i.id, i.tenant_id, i.email, i.role, t.name AS tenant_name FROM invites i JOIN tenants t ON t.id = i.tenant_id
     WHERE i.token = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
    [token],
  );
  if (!invite) throw new HttpError(404, 'Convite inválido ou expirado', 'invalid_invite');
  return invite;
}

inviteRouter.get('/:token', wrap(async (req, res) => {
  const invite = await findInvite(String(req.params.token));
  const existing = await one('SELECT 1 FROM users WHERE lower(email) = lower($1)', [invite.email]);
  res.json({ email: invite.email, role: invite.role, tenantName: invite.tenant_name, hasAccount: Boolean(existing) });
}));

inviteRouter.post('/:token/accept', wrap(async (req, res) => {
  const invite = await findInvite(String(req.params.token));
  const body = req.body as { name?: string; password?: string; role?: Role };
  const password = parse(z.string().min(8).max(200), body.password);
  const role: Role = body.role ?? invite.role;
  const existing = await one<{ id: string; password_hash: string }>('SELECT id, password_hash FROM users WHERE lower(email) = lower($1)', [invite.email]);
  const userId = await withTx(async (client) => {
    let id: string;
    if (existing) {
      if (!(await bcrypt.compare(password, existing.password_hash))) throw new HttpError(401, 'Senha incorreta', 'invalid_credentials');
      id = existing.id;
    } else {
      const name = parse(z.string().trim().min(2).max(120), body.name);
      const created = await client.query<{ id: string }>(
        'INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id',
        [invite.email, name, await bcrypt.hash(password, config.bcryptCost)],
      );
      id = created.rows[0]!.id;
    }
    await client.query(
      `INSERT INTO memberships (user_id, tenant_id, role) VALUES ($1,$2,$3)
       ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = EXCLUDED.role`,
      [id, invite.tenant_id, role],
    );
    await client.query('UPDATE invites SET accepted_at = now() WHERE id = $1', [invite.id]);
    return id;
  });
  await redis.del(`perm:${userId}`);
  res.status(201).json({ ok: true, tenantName: invite.tenant_name });
}));
