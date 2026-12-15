import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import _ from 'lodash';
import { one } from '../db.js';
import { redis } from '../redis.js';
import { HttpError, wrap } from '../lib/errors.js';
import { verifyToken, type Claims } from '../lib/jwt.js';
import type { AuthContext, Role } from '../types.js';

const DEFAULT_FLAGS = { betaDashboard: false };
const ROLE_CACHE_TTL_SECONDS = 600;

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function bearer(req: Request): string | undefined {
  const header = req.get('authorization');
  return header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
}

export function verifyBearer(req: Request): Claims {
  const token = bearer(req);
  if (!token) throw new HttpError(401, 'Autenticação necessária', 'unauthenticated');
  try {
    return verifyToken(token);
  } catch {
    throw new HttpError(401, 'Sessão inválida ou expirada', 'unauthenticated');
  }
}

export async function resolveRole(userId: string, tenantId: string): Promise<Role | null> {
  const cached = await redis.get(`perm:${userId}`);
  if (cached) return cached as Role;
  const row = await one<{ role: Role }>('SELECT role FROM memberships WHERE user_id = $1 AND tenant_id = $2', [userId, tenantId]);
  if (!row) return null;
  await redis.set(`perm:${userId}`, row.role, 'EX', ROLE_CACHE_TTL_SECONDS);
  return row.role;
}

export async function loadUserContext(claims: Claims): Promise<AuthContext> {
  if (claims.typ !== 'user') throw new HttpError(403, 'Token não permitido para esta rota', 'forbidden');
  const user = await one<{ id: string; email: string; flags: Record<string, unknown> }>(
    'SELECT id, email, flags FROM users WHERE id = $1',
    [claims.sub],
  );
  if (!user) throw new HttpError(401, 'Sessão inválida ou expirada', 'unauthenticated');
  const role = await resolveRole(user.id, claims.tid);
  if (!role) throw new HttpError(403, 'Sem acesso a esta loja', 'forbidden');
  return {
    kind: 'user',
    userId: user.id,
    email: user.email,
    tenantId: claims.tid,
    role,
    flags: _.defaults({}, user.flags, DEFAULT_FLAGS),
  };
}

async function fromApiKey(key: string): Promise<AuthContext> {
  const row = await one<{ tenant_id: string }>('SELECT tenant_id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL', [sha256(key)]);
  if (!row) throw new HttpError(401, 'Chave de API inválida', 'unauthenticated');
  return { kind: 'apikey', userId: null, email: 'api-key', tenantId: row.tenant_id, role: 'viewer', flags: {} };
}

export const requireAuth: RequestHandler = wrap(async (req, _res, next) => {
  const apiKey = req.get('x-api-key');
  if (apiKey) {
    req.auth = await fromApiKey(apiKey);
    next();
    return;
  }
  const claims = verifyBearer(req);
  if (claims.mfa === 'pending') throw new HttpError(401, 'Verificação em duas etapas pendente', 'mfa_required');
  req.auth = await loadUserContext(claims);
  next();
});

export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(new HttpError(401, 'Autenticação necessária', 'unauthenticated'));
    if (!roles.includes(req.auth.role)) return next(new HttpError(403, 'Permissão insuficiente', 'forbidden'));
    next();
  };
}

export const requireUserPrincipal: RequestHandler = (req, _res, next) => {
  if (req.auth?.kind !== 'user') return next(new HttpError(403, 'Rota disponível apenas para usuários', 'forbidden'));
  next();
};

export function isPlatformAdmin(auth: AuthContext): boolean {
  return auth.flags.platformAdmin === true;
}

export const requirePlatformAdmin: RequestHandler = (req, _res, next) => {
  if (!req.auth || !isPlatformAdmin(req.auth)) return next(new HttpError(403, 'Permissão insuficiente', 'forbidden'));
  next();
};

export function bearerCustomer(slugParam = 'slug'): RequestHandler {
  return wrap(async (req, _res, next) => {
    const claims = verifyBearer(req);
    if (claims.typ !== 'customer') throw new HttpError(403, 'Token não permitido para esta rota', 'forbidden');
    const tenant = await one<{ id: string }>('SELECT id FROM tenants WHERE slug = $1', [req.params[slugParam]]);
    if (!tenant || tenant.id !== claims.tid) throw new HttpError(403, 'Sessão de outra loja', 'forbidden');
    req.customer = { customerId: claims.sub, tenantId: claims.tid };
    next();
  });
}
