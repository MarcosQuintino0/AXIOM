import { query } from '../db.js';
import { enqueue } from '../redis.js';

export type WebhookEvent = 'order.created' | 'order.paid' | 'order.fulfilled' | 'order.delivered' | 'order.cancelled' | 'order.refunded';

export const WEBHOOK_EVENTS: WebhookEvent[] = ['order.created', 'order.paid', 'order.fulfilled', 'order.delivered', 'order.cancelled', 'order.refunded'];

export async function emitEvent(tenantId: string, event: WebhookEvent, data: Record<string, unknown>): Promise<void> {
  const hooks = await query<{ id: string }>(
    'SELECT id FROM webhooks WHERE tenant_id = $1 AND active AND $2 = ANY(events)',
    [tenantId, event],
  );
  for (const hook of hooks) {
    const [delivery] = await query<{ id: string }>(
      `INSERT INTO webhook_deliveries (webhook_id, tenant_id, event, payload)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [hook.id, tenantId, event, JSON.stringify({ event, tenantId, data, sentAt: new Date().toISOString() })],
    );
    await enqueue({ type: 'webhook', deliveryId: delivery!.id });
  }
}
