import { createHmac, randomUUID } from 'node:crypto';
import {
  type AnyDB,
  findWebhooksByEvent,
  getWebhookSigningKey,
  type WebhookOutput,
} from '@t3x-dev/storage';
import { pinoLogger } from '../middleware/logger';
import { getDB } from './db';
import { fetchOutgoing } from './outgoing-request';

/** A webhook that must not send. The message tells its owner what to change. */
export class WebhookNotReadyError extends Error {}

/**
 * Send one event, signed as standardwebhooks.com describes. The signature covers the ID, the time
 * and the body, so the receiver can refuse a changed, old or repeated message.
 */
export async function sendWebhook(
  db: AnyDB,
  webhook: WebhookOutput,
  type: string,
  data: Record<string, unknown>
): Promise<Response> {
  if (!webhook.url.startsWith('https://'))
    throw new WebhookNotReadyError('The address must start with https://. Edit this webhook.');
  const key = await getWebhookSigningKey(db, webhook.webhook_id);
  if (!key) throw new WebhookNotReadyError('This webhook has no secret. Make a new one first.');

  const id = `msg_${randomUUID().replaceAll('-', '')}`;
  const now = new Date();
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const body = JSON.stringify({ type, timestamp: now.toISOString(), data });
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return fetchOutgoing(webhook.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'T3X-Webhooks',
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${signature}`,
    },
    body,
    signal: AbortSignal.timeout(10_000),
  });
}

class WebhookDispatcher {
  /** Tell every matching webhook. Nothing waits for the answers, and each one is only logged. */
  dispatch(event: string, data: Record<string, unknown>, projectId?: string): void {
    this.dispatchAsync(event, data, projectId).catch((err) => {
      pinoLogger.error({ err, event }, 'Webhook dispatch failed');
    });
  }

  private async dispatchAsync(event: string, data: Record<string, unknown>, projectId?: string) {
    const db = await getDB();
    const matching = await findWebhooksByEvent(db, event, projectId);
    await Promise.allSettled(
      matching.map(async (webhook) => {
        // The address can hold a key of the other tool, so the log names only the webhook.
        const about = { webhook_id: webhook.webhook_id, event };
        try {
          const { status } = await sendWebhook(db, webhook, event, data);
          pinoLogger.info({ ...about, status }, 'Webhook dispatched');
        } catch (err) {
          pinoLogger.warn({ ...about, err }, 'Webhook delivery failed');
        }
      })
    );
  }
}

export const webhookDispatcher = new WebhookDispatcher();
