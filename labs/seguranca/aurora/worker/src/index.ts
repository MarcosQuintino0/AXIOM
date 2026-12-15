import http from 'node:http';
import { Redis } from 'ioredis';
import pg from 'pg';
import { deliverWebhook } from './webhook.js';
import { runExport } from './export.js';

const JOB_QUEUE = 'aurora:jobs';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://aurora:aurora@db:5432/aurora', max: 5 });
pool.on('error', (error) => console.error('[worker] idle client error', error.message));
const redis = new Redis(process.env.REDIS_URL ?? 'redis://redis:6379');
const blocking = new Redis(process.env.REDIS_URL ?? 'redis://redis:6379');

type Job = { type: 'webhook'; deliveryId: string | number } | { type: 'export'; exportId: string | number };

let lastBeat = Date.now();

http.createServer((_req, res) => {
  const healthy = Date.now() - lastBeat < 30_000;
  res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: healthy ? 'ok' : 'stalled' }));
}).listen(3100, '0.0.0.0');

async function handle(job: Job): Promise<void> {
  if (job.type === 'webhook') await deliverWebhook(pool, Number(job.deliveryId));
  else if (job.type === 'export') await runExport(pool, Number(job.exportId));
}

async function loop(): Promise<void> {
  for (;;) {
    lastBeat = Date.now();
    try {
      const item = await blocking.brpop(JOB_QUEUE, 5);
      if (!item) continue;
      const job = JSON.parse(item[1]) as Job;
      await handle(job).catch((error: unknown) => console.error('[worker] job failed', job, error));
    } catch (error) {
      console.error('[worker] queue error', error);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

process.on('SIGTERM', () => {
  void pool.end().then(() => redis.quit()).then(() => process.exit(0));
});

console.log('[worker] started');
void loop();
