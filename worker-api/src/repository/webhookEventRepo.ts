import { mapPostgresError } from '../platform/postgres/errorMap';
import type { PgExecutor } from '../platform/postgres/tx';
import { newUUIDv4 } from '../util/crypto';

export interface WebhookDeadLetter {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  errorMessage: string;
  attempts: number;
  status: string;
  nextRetryAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface DeadLetterRow {
  id: string;
  provider: string;
  event_id: string;
  event_type: string;
  payload: unknown;
  error_message: string;
  attempts: number;
  status: string;
  next_retry_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function parsePayload(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

export class WebhookEventRepo {
  async tryAcquire(
    db: PgExecutor,
    eventId: string,
    eventType: string,
    eventTimestamp = 0
  ): Promise<boolean> {
    if (!eventId) return true;
    try {
      const rows = (await db`
        INSERT INTO public.processed_webhook_events (svix_id, event_type, event_timestamp)
        VALUES (${eventId}, ${eventType}, ${eventTimestamp})
        ON CONFLICT (svix_id) DO NOTHING
        RETURNING svix_id
      `) as unknown as Array<{ svix_id: string }>;
      return Boolean(rows[0]?.svix_id);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async markStatus(
    db: PgExecutor,
    eventId: string,
    entityId: string,
    payloadHash: string,
    status: string,
    errorMessage = ''
  ): Promise<void> {
    if (!eventId) return;
    try {
      await db`
        UPDATE public.processed_webhook_events
        SET clerk_entity_id = NULLIF(${entityId}, ''),
            payload_hash = NULLIF(${payloadHash}, ''),
            status = ${status},
            error_message = NULLIF(${errorMessage}, '')
        WHERE svix_id = ${eventId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async recordDeadLetter(
    db: PgExecutor,
    provider: string,
    eventId: string,
    eventType: string,
    payload: Record<string, unknown>,
    errorMessage: string
  ): Promise<void> {
    const id = eventId || newUUIDv4();
    const nextRetry = new Date(Date.now() + 30_000).toISOString();
    try {
      await db`
        INSERT INTO public.webhook_dead_letters (
          provider, event_id, event_type, payload, error_message, attempts, status, next_retry_at, last_error_at, updated_at
        )
        VALUES (
          ${provider}, ${id}, ${eventType}, ${JSON.stringify(payload)}::jsonb,
          ${errorMessage}, 1, 'pending', ${nextRetry}::timestamptz, now(), now()
        )
        ON CONFLICT (provider, event_id) DO UPDATE SET
          attempts = public.webhook_dead_letters.attempts + 1,
          error_message = EXCLUDED.error_message,
          status = CASE WHEN public.webhook_dead_letters.attempts + 1 >= 5 THEN 'exhausted' ELSE 'pending' END,
          next_retry_at = now() + (interval '30 seconds' * power(2, least(public.webhook_dead_letters.attempts, 6))),
          last_error_at = now(),
          updated_at = now()
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listDeadLetters(db: PgExecutor, limit = 50): Promise<WebhookDeadLetter[]> {
    const safeLimit = limit > 0 && limit <= 100 ? limit : 50;
    try {
      const rows = (await db`
        SELECT id::text AS id, provider, event_id, event_type, payload, error_message,
               attempts, status, next_retry_at, created_at, updated_at
        FROM public.webhook_dead_letters
        ORDER BY created_at DESC
        LIMIT ${safeLimit}
      `) as unknown as DeadLetterRow[];
      return rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        eventId: row.event_id,
        eventType: row.event_type,
        payload: parsePayload(row.payload),
        errorMessage: row.error_message,
        attempts: Number(row.attempts ?? 1),
        status: row.status,
        nextRetryAt: row.next_retry_at ? toIso(row.next_retry_at) : null,
        createdAt: toIso(row.created_at),
        updatedAt: toIso(row.updated_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
