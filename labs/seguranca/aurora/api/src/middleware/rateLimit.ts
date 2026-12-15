import type { Request } from 'express';
import { redis } from '../redis.js';
import { HttpError } from '../lib/errors.js';
import { config } from '../config.js';

const WINDOW_SECONDS = 15 * 60;

export function clientIp(req: Request): string {
  const forwarded = req.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]!.trim();
  return req.socket.remoteAddress ?? 'unknown';
}

/** Throws when the client address already used up its failed attempts for the bucket. */
export async function assertNotLimited(req: Request, bucket: string): Promise<void> {
  const count = Number(await redis.get(`rl:${bucket}:${clientIp(req)}`)) || 0;
  if (count >= config.loginFailureLimit) {
    throw new HttpError(429, 'Muitas tentativas. Tente novamente em alguns minutos.', 'rate_limited');
  }
}

export async function recordFailure(req: Request, bucket: string): Promise<void> {
  const key = `rl:${bucket}:${clientIp(req)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, WINDOW_SECONDS);
}
