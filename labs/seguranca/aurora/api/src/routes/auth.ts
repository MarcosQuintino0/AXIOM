import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { one, query, withTx } from '../db.js';
import { redis } from '../redis.js';
import { HttpError, parse, wrap } from '../lib/errors.js';
import { signToken } from '../lib/jwt.js';
import { sendMail } from '../lib/mail.js';
import { generateSecret, matchTotpStep } from '../lib/totp.js';
import { requireAuth, requireUserPrincipal, sha256, verifyBearer } from '../middleware/auth.js';
import { assertNotLimited, recordFailure } from '../middleware/rateLimit.js';
import type { Role } from '../types.js';

export const authRouter = Router();

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  mfa_secret: string | null;
  mfa_enabled: boolean;
}

interface TenantAccess {
  id: string;
  name: string;
  slug: string;
  role: Role;
}

async function tenantsOf(userId: string): Promise<TenantAccess[]> {
  return query<TenantAccess>(
    `SELECT t.id, t.name, t.slug, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id
     WHERE m.user_id = $1 ORDER BY t.id`,
    [userId],
  );
}

async function startRefresh(res: Response, userId: string, tenantId: string): Promise<void> {
  const refresh = randomBytes(32).toString('hex');
  await query(
    `INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [userId, tenantId, sha256(refresh), config.refreshTtlDays],
  );
  res.cookie('aurora_refresh', refresh, {
    path: '/',
    sameSite: 'lax',
    httpOnly: false,
    maxAge: config.refreshTtlDays * 24 * 3600 * 1000,
  });
}

async function consumeTotp(userId: string, secret: string, code: string): Promise<boolean> {
  const step = matchTotpStep(secret, code);
  if (step === null) return false;
  const key = `totp:last:${userId}`;
  if (step <= (Number(await redis.get(key)) || 0)) return false;
  await redis.set(key, String(step), 'EX', 180);
  return true;
}

async function issueSession(res: Response, user: UserRow, tenantId: string): Promise<{ accessToken: string }> {
  await startRefresh(res, user.id, tenantId);
  const role = await one<{ role: Role }>('SELECT role FROM memberships WHERE user_id = $1 AND tenant_id = $2', [user.id, tenantId]);
  if (role) await redis.set(`perm:${user.id}`, role.role, 'EX', 600);
  return { accessToken: signToken({ sub: user.id, typ: 'user', tid: tenantId, mfa: 'ok' }, config.accessTokenTtlSeconds) };
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      try { return decodeURIComponent(rest.join('=')); } catch { return undefined; }
    }
  }
  return undefined;
}

const loginSchema = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

authRouter.post('/login', wrap(async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  await assertNotLimited(req, 'login');
  const user = await one<UserRow>('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  if (!user) {
    await recordFailure(req, 'login');
    throw new HttpError(401, 'E-mail ou senha incorretos', 'invalid_credentials');
  }
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    await recordFailure(req, 'login');
    throw new HttpError(401, 'E-mail ou senha incorretos', 'invalid_credentials');
  }
  const tenants = await tenantsOf(user.id);
  const first = tenants[0];
  if (!first) throw new HttpError(403, 'Usuário sem acesso a nenhuma loja', 'no_tenant');
  if (user.mfa_enabled) {
    const mfaToken = signToken({ sub: user.id, typ: 'user', tid: first.id, mfa: 'pending' }, config.mfaTokenTtlSeconds);
    res.json({ mfaRequired: true, mfaToken });
    return;
  }
  const session = await issueSession(res, user, first.id);
  res.json({ ...session, user: { id: user.id, email: user.email, name: user.name }, tenants });
}));

authRouter.post('/mfa/verify', wrap(async (req, res) => {
  const { code } = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
  const claims = verifyBearer(req);
  if (claims.mfa !== 'pending') throw new HttpError(400, 'Verificação não solicitada', 'mfa_not_pending');
  await assertNotLimited(req, 'mfa');
  const user = await one<UserRow>('SELECT * FROM users WHERE id = $1', [claims.sub]);
  if (!user?.mfa_secret || !(await consumeTotp(user.id, user.mfa_secret, code))) {
    await recordFailure(req, 'mfa');
    throw new HttpError(401, 'Código inválido', 'invalid_code');
  }
  const session = await issueSession(res, user, claims.tid);
  res.json({ ...session, user: { id: user.id, email: user.email, name: user.name }, tenants: await tenantsOf(user.id) });
}));

authRouter.post('/refresh', wrap(async (req, res) => {
  const token = readCookie(req, 'aurora_refresh');
  if (!token) throw new HttpError(401, 'Sem sessão', 'unauthenticated');
  const row = await one<{ user_id: string; tenant_id: string }>(
    'UPDATE refresh_tokens SET revoked = true WHERE token_hash = $1 AND NOT revoked AND expires_at > now() RETURNING user_id, tenant_id',
    [sha256(token)],
  );
  if (!row) throw new HttpError(401, 'Sessão expirada', 'unauthenticated');
  const user = await one<UserRow>('SELECT * FROM users WHERE id = $1', [row.user_id]);
  if (!user) throw new HttpError(401, 'Sessão expirada', 'unauthenticated');
  await startRefresh(res, user.id, row.tenant_id);
  res.json({
    accessToken: signToken({ sub: user.id, typ: 'user', tid: row.tenant_id, mfa: 'ok' }, config.accessTokenTtlSeconds),
    user: { id: user.id, email: user.email, name: user.name },
    tenants: await tenantsOf(user.id),
  });
}));

authRouter.post('/logout', wrap(async (req, res) => {
  const token = readCookie(req, 'aurora_refresh');
  if (token) await query('UPDATE refresh_tokens SET revoked = true WHERE token_hash = $1', [sha256(token)]);
  res.clearCookie('aurora_refresh', { path: '/' });
  res.status(204).end();
}));

authRouter.post('/switch-tenant', requireAuth, requireUserPrincipal, wrap(async (req, res) => {
  const { tenantId } = parse(z.object({ tenantId: z.string().min(1).max(40) }), req.body);
  const membership = await one<{ role: Role }>('SELECT role FROM memberships WHERE user_id = $1 AND tenant_id = $2', [req.auth!.userId, tenantId]);
  if (!membership) throw new HttpError(403, 'Você não tem acesso a esta loja', 'forbidden');
  await query('UPDATE refresh_tokens SET tenant_id = $1 WHERE token_hash = $2', [tenantId, sha256(readCookie(req, 'aurora_refresh') ?? '')]);
  res.json({ accessToken: signToken({ sub: req.auth!.userId!, typ: 'user', tid: tenantId, mfa: 'ok' }, config.accessTokenTtlSeconds), role: membership.role });
}));

authRouter.post('/password/forgot', wrap(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().email().max(200) }), req.body);
  const user = await one<UserRow>('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  if (!user) throw new HttpError(404, 'Não encontramos uma conta com este e-mail.', 'email_not_found');
  const token = randomBytes(32).toString('hex');
  await query(
    "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '7 days')",
    [sha256(token), user.id],
  );
  const host = req.get('x-forwarded-host') ?? req.get('host') ?? new URL(config.publicUrl).host;
  const link = `${req.protocol}://${host}/redefinir-senha?token=${token}`;
  await sendMail(user.email, 'Redefinição de senha — Plataforma Aurora', `Olá, ${user.name}.\n\nPara criar uma nova senha acesse:\n${link}\n\nO link vale por 7 dias.`);
  res.status(202).json({ ok: true });
}));

authRouter.post('/password/reset', wrap(async (req, res) => {
  const { token, password } = parse(z.object({ token: z.string().min(20).max(200), password: z.string().min(8).max(200) }), req.body);
  const row = await one<{ user_id: string }>('SELECT user_id FROM password_resets WHERE token_hash = $1 AND expires_at > now()', [sha256(token)]);
  if (!row) throw new HttpError(400, 'Link inválido ou expirado', 'invalid_token');
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(password, config.bcryptCost), row.user_id]);
  await query('UPDATE refresh_tokens SET revoked = true WHERE user_id = $1', [row.user_id]);
  res.json({ ok: true });
}));

async function revokeOtherSessions(req: Request, userId: string): Promise<void> {
  const current = sha256(readCookie(req, 'aurora_refresh') ?? '');
  await query('UPDATE refresh_tokens SET revoked = true WHERE user_id = $1 AND token_hash <> $2', [userId, current]);
}

const credentialsSchema = z.object({ password: z.string().min(1).max(200), code: z.string().regex(/^\d{6}$/).optional() });

async function confirmIdentity(req: Request): Promise<UserRow> {
  const { password, code } = parse(credentialsSchema, req.body);
  await assertNotLimited(req, 'mfa-manage');
  const user = await one<UserRow>('SELECT * FROM users WHERE id = $1', [req.auth!.userId]);
  const passwordOk = user ? await bcrypt.compare(password, user.password_hash) : false;
  const codeOk = !user?.mfa_enabled || (Boolean(code) && Boolean(user.mfa_secret) && (await consumeTotp(user.id, user.mfa_secret!, code!)));
  if (!user || !passwordOk || !codeOk) {
    await recordFailure(req, 'mfa-manage');
    throw new HttpError(401, 'Senha ou código incorretos', 'invalid_credentials');
  }
  return user;
}

authRouter.post('/mfa/setup', requireAuth, requireUserPrincipal, wrap(async (req, res) => {
  const user = await confirmIdentity(req);
  const secret = generateSecret();
  await redis.set(`mfa:pending:${user.id}`, secret, 'EX', 600);
  res.json({ secret, otpauthUrl: `otpauth://totp/Aurora:${encodeURIComponent(user.email)}?secret=${secret}&issuer=Aurora` });
}));

authRouter.post('/mfa/enable', requireAuth, requireUserPrincipal, wrap(async (req, res) => {
  const { code } = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
  const secret = await redis.get(`mfa:pending:${req.auth!.userId}`);
  const step = secret ? matchTotpStep(secret, code) : null;
  if (!secret || step === null) throw new HttpError(400, 'Código inválido', 'invalid_code');
  await query('UPDATE users SET mfa_secret = $1, mfa_enabled = true WHERE id = $2', [secret, req.auth!.userId]);
  await redis.set(`totp:last:${req.auth!.userId}`, String(step), 'EX', 180);
  await redis.del(`mfa:pending:${req.auth!.userId}`);
  await revokeOtherSessions(req, req.auth!.userId!);
  res.json({ ok: true });
}));

authRouter.post('/mfa/disable', requireAuth, requireUserPrincipal, wrap(async (req, res) => {
  const user = await confirmIdentity(req);
  await query('UPDATE users SET mfa_secret = NULL, mfa_enabled = false WHERE id = $1', [user.id]);
  await revokeOtherSessions(req, user.id);
  res.status(204).end();
}));

authRouter.post('/signup', wrap(async (req, res) => {
  const input = parse(z.object({
    storeName: z.string().trim().min(2).max(80),
    name: z.string().trim().min(2).max(120),
    email: z.string().email().max(200),
    password: z.string().min(8).max(200),
  }), req.body);
  if (await one('SELECT 1 FROM users WHERE lower(email) = lower($1)', [input.email])) {
    throw new HttpError(409, 'Já existe uma conta com este e-mail', 'email_taken');
  }
  const slug = `${input.storeName.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${randomBytes(2).toString('hex')}`;
  const tenantId = `tn-${randomBytes(4).toString('hex')}`;
  const hash = await bcrypt.hash(input.password, config.bcryptCost);
  await withTx(async (client) => {
    await client.query('INSERT INTO tenants (id, name, slug) VALUES ($1,$2,$3)', [tenantId, input.storeName, slug]);
    const user = await client.query<{ id: string }>('INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id', [input.email, input.name, hash]);
    await client.query("INSERT INTO memberships (user_id, tenant_id, role) VALUES ($1,$2,'owner')", [user.rows[0]!.id, tenantId]);
  });
  res.status(201).json({ ok: true, slug });
}));
