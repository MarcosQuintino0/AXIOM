import { Redis } from 'ioredis';
import { config } from './config.js';

export const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 3 });

export const JOB_QUEUE = 'aurora:jobs';

export async function enqueue(job: Record<string, unknown>): Promise<void> {
  await redis.lpush(JOB_QUEUE, JSON.stringify(job));
}
