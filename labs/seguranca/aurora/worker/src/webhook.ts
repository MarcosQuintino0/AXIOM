import { createHmac } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type pg from 'pg';
import { guardedLookup } from './net.js';

interface Delivery {
  id: string;
  payload: unknown;
  attempts: number;
  url: string;
  secret: string;
  active: boolean;
}

interface SendResult {
  status: number;
}

function send(rawUrl: string, body: string, headers: Record<string, string>): Promise<SendResult> {
  return new Promise((resolve, reject) => {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return reject(new Error('unsupported protocol'));
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) }, lookup: guardedLookup as never, timeout: 8000 }, (response) => {
      response.resume();
      response.on('end', () => resolve({ status: response.statusCode ?? 0 }));
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
    request.end(body);
  });
}

export async function deliverWebhook(pool: pg.Pool, deliveryId: number): Promise<void> {
  const { rows } = await pool.query<Delivery>(
    `SELECT d.id, d.payload, d.attempts, w.url, w.secret, w.active FROM webhook_deliveries d
     JOIN webhooks w ON w.id = d.webhook_id WHERE d.id = $1`,
    [deliveryId],
  );
  const delivery = rows[0];
  if (!delivery) return;
  if (!delivery.active) {
    await pool.query("UPDATE webhook_deliveries SET status = 'skipped' WHERE id = $1", [deliveryId]);
    return;
  }
  const body = JSON.stringify(delivery.payload);
  const signature = createHmac('sha256', delivery.secret).update(body).digest('hex');
  try {
    const result = await send(delivery.url, body, {
      'Content-Type': 'application/json',
      'User-Agent': 'Aurora-Webhooks/1.0',
      'X-Aurora-Signature': `sha256=${signature}`,
      'X-Aurora-Delivery': String(delivery.id),
    });
    const ok = result.status >= 200 && result.status < 300;
    await pool.query(
      'UPDATE webhook_deliveries SET status = $2, response_code = $3, attempts = attempts + 1, delivered_at = now() WHERE id = $1',
      [deliveryId, ok ? 'delivered' : 'failed', result.status],
    );
  } catch {
    await pool.query("UPDATE webhook_deliveries SET status = 'failed', attempts = attempts + 1 WHERE id = $1", [deliveryId]);
  }
}
