const env = process.env;
const fallbackSigningSecret = 'aurora_dl_k7Qx9mT2vB4nR8wZ5cJ3hL6yP1sD0fGa';

export const config = {
  port: Number(env.PORT ?? 3000),
  databaseUrl: env.DATABASE_URL ?? 'postgres://aurora:aurora@db:5432/aurora',
  redisUrl: env.REDIS_URL ?? 'redis://redis:6379',
  smtp: { host: env.SMTP_HOST ?? 'mail', port: Number(env.SMTP_PORT ?? 1025) },
  publicUrl: env.PUBLIC_URL ?? 'http://127.0.0.1:8088',
  paymentsUrl: env.PAYMENTS_URL ?? 'http://payments:4000',
  mediaDir: env.MEDIA_DIR ?? '/srv/media',
  exportsDir: env.EXPORTS_DIR ?? '/data/exports',
  publishableKey: 'aurora_pk_test_51Lq0aGv7mXr2NcT8dWk4yHs9',
  downloadSigningSecret: env.DOWNLOAD_SIGNING_SECRET ?? fallbackSigningSecret,
  accessTokenTtlSeconds: 15 * 60,
  mfaTokenTtlSeconds: 5 * 60,
  refreshTtlDays: 30,
  loginFailureLimit: 8,
  seedOnBoot: env.SEED_ON_BOOT !== '0',
  bcryptCost: 11,
  webhookAllowedHosts: (env.WEBHOOK_ALLOWED_HOSTS ?? 'captura').split(',').map((h) => h.trim()).filter(Boolean),
} as const;

export const ROLES = ['owner', 'manager', 'seller', 'viewer'] as const;
