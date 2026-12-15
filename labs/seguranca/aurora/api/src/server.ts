import fs from 'node:fs';
import express from 'express';
import { config } from './config.js';
import { one, pool } from './db.js';
import { redis } from './redis.js';
import { errorHandler, wrap } from './lib/errors.js';
import { jwks, loadKeys } from './lib/jwt.js';
import { cors } from './middleware/cors.js';
import { authRouter } from './routes/auth.js';
import { customersRouter } from './routes/customers.js';
import { exportsRouter } from './routes/exports.js';
import { graphqlRouter } from './routes/graphql.js';
import { invoicesRouter } from './routes/invoices.js';
import { meRouter } from './routes/me.js';
import { ordersRouter } from './routes/orders.js';
import { pagesRouter } from './routes/pages.js';
import { platformRouter } from './routes/platform.js';
import { productsRouter } from './routes/products.js';
import { couponsRouter, giftCardsRouter } from './routes/commerce.js';
import { apiKeysRouter, webhooksRouter } from './routes/integrations.js';
import { labelsRouter, reportsRouter } from './routes/reports.js';
import { storeRouter } from './routes/store.js';
import { inviteRouter, teamRouter } from './routes/team.js';
import { seedIfNeeded } from './seed.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

app.get('/api/health', wrap(async (_req, res) => {
  await one('SELECT 1');
  await redis.ping();
  const build = JSON.parse(fs.readFileSync(new URL('./build.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  res.json({ status: 'ok', ...build });
}));

app.get('/.well-known/jwks.json', (_req, res) => {
  res.json(jwks());
});

app.use(pagesRouter);

const api = express.Router();
api.use(cors);
api.use('/auth', authRouter);
api.use('/me', meRouter);
api.use('/team', teamRouter);
api.use('/invites', inviteRouter);
api.use('/products', productsRouter);
api.use('/labels', labelsRouter);
api.use('/reports', reportsRouter);
api.use('/orders', ordersRouter);
api.use('/invoices', invoicesRouter);
api.use('/customers', customersRouter);
api.use('/exports', exportsRouter);
api.use('/coupons', couponsRouter);
api.use('/gift-cards', giftCardsRouter);
api.use('/webhooks', webhooksRouter);
api.use('/api-keys', apiKeysRouter);
api.use('/platform', platformRouter);
api.use('/store', storeRouter);
api.use('/graphql', graphqlRouter);
api.use((_req, res) => {
  res.status(404).json({ error: 'Rota não encontrada' });
});
app.use('/api', api);
app.use(errorHandler);

async function main(): Promise<void> {
  await loadKeys();
  if (config.seedOnBoot) await seedIfNeeded();
  const server = app.listen(config.port, () => console.log(`[api] listening on ${config.port}`));
  const shutdown = (): void => {
    server.close(() => {
      void pool.end().then(() => redis.quit()).then(() => process.exit(0));
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error) => {
  console.error('[api] failed to start', error);
  process.exit(1);
});
