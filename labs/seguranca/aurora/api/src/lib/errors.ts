import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

export function wrap(handler: AsyncHandler): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}

export function parse<S extends ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new HttpError(400, `Dados inválidos: ${first?.path.join('.') || 'corpo'} — ${first?.message ?? 'inválido'}`, 'validation');
  }
  return result.data;
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: 'Dados inválidos', code: 'validation' });
    return;
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'Arquivo grande demais', code: 'file_too_large' });
    return;
  }
  if (typeof code === 'string' && code.startsWith('LIMIT_')) {
    res.status(400).json({ error: 'Envio inválido', code: 'upload_invalid' });
    return;
  }
  if (code === '23505') {
    res.status(409).json({ error: 'Registro duplicado', code: 'duplicate' });
    return;
  }
  const status = typeof (error as { status?: unknown })?.status === 'number' ? (error as { status: number }).status : 500;
  if (status >= 500) console.error('[api] unhandled error', error);
  res.status(status).json({ error: status >= 500 ? 'Erro interno' : 'Requisição inválida' });
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function requireUuid(value: string | undefined): string {
  if (!value || !isUuid(value)) throw new HttpError(404, 'Não encontrado');
  return value;
}
