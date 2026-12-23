import type { Sql } from 'postgres';
import { Roles, type Role } from '../domain/user';
import type { ClerkWebhookEvent } from '../platform/clerk/webhook';
import { logStructured } from '../platform/logger/logger';
import { withTx } from '../platform/postgres/tx';
import { PlatformRepo } from '../repository/platformRepo';
import { UserRepo } from '../repository/userRepo';
import { WebhookEventRepo, type WebhookDeadLetter } from '../repository/webhookEventRepo';
import { WorkspaceRepo } from '../repository/workspaceRepo';
import { sha256Hex } from '../util/crypto';
import { invalidateUserAuthCache } from './authService';

function extractPrimaryEmail(data: Record<string, unknown>): string {
  const arr = data.email_addresses;
  if (!Array.isArray(arr) || arr.length === 0) return '';
  const first = arr[0];
  if (first && typeof first === 'object' && 'email_address' in first) {
    const addr = (first as Record<string, unknown>).email_address;
    return typeof addr === 'string' ? addr : '';
  }
  return '';
}

function extractFullName(data: Record<string, unknown>): string {
  const first = typeof data.first_name === 'string' ? data.first_name.trim() : '';
  const last = typeof data.last_name === 'string' ? data.last_name.trim() : '';
  if (first && last) return `${first} ${last}`;
  return first || last;
}

function extractEmailVerified(data: Record<string, unknown>): boolean {
  const arr = data.email_addresses;
  if (!Array.isArray(arr) || arr.length === 0) return false;
  const first = arr[0];
  if (!first || typeof first !== 'object') return false;
  const verification = (first as Record<string, unknown>).verification;
  if (!verification || typeof verification !== 'object') return false;
  return (verification as Record<string, unknown>).status === 'verified';
}

export function mapClerkOrgRole(raw: string): Role {
  const norm = raw.trim().toLowerCase();
  if (norm === 'org:admin' || norm === 'admin') return Roles.Admin;
  if (norm === 'org:editor' || norm === 'editor' || norm === 'basic_member' || norm === 'org:member') {
    return Roles.Editor;
  }
  return Roles.Viewer;
}

export interface RazorpayWebhookPayload {
  event?: string;
  payload?: {
    subscription?: {
      entity?: {
        id?: string;
        status?: string;
        plan_id?: string;
        notes?: Record<string, unknown>;
      };
    };
  };
}

export class WebhookService {
  private readonly ledger = new WebhookEventRepo();
  private readonly users = new UserRepo();
  private readonly workspaces = new WorkspaceRepo();
  private readonly platform = new PlatformRepo();

  async processClerkEvent(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    evt: ClerkWebhookEvent
  ): Promise<boolean> {
    const started = Date.now();
    const entityId = typeof evt.data.id === 'string' ? evt.data.id : '';
    let processed = false;
    let outcome = 'processed';

    try {
      await withTx(sql, async (tx) => {
        const acquired = await this.ledger.tryAcquire(
          tx,
          evt.svixId,
          evt.type,
          evt.timestamp ?? 0
        );
        if (!acquired) {
          outcome = 'duplicate_ignored';
          return;
        }

        const eventTime =
          evt.timestamp && evt.timestamp > 0
            ? new Date(evt.timestamp)
            : typeof evt.data.updated_at === 'number' && evt.data.updated_at > 0
              ? new Date(evt.data.updated_at)
              : new Date();

        switch (evt.type) {
          case 'user.created':
          case 'user.updated': {
            if (entityId) {
              const email = extractPrimaryEmail(evt.data);
              const name = extractFullName(evt.data);
              const avatarUrl = typeof evt.data.image_url === 'string' ? evt.data.image_url : '';
              const emailVerified = extractEmailVerified(evt.data);
              const applied = await this.users.upsertClerkIdentity(tx, {
                userId: entityId,
                email,
                name,
                avatarUrl,
                emailVerified,
                clerkUpdatedAt: eventTime
              });
              if (!applied) outcome = 'ignored_stale';
              await this.workspaces.ensurePersonal(tx, entityId, email, name);
            }
            break;
          }
          case 'user.deleted': {
            if (entityId) {
              await this.users.softDeleteUser(tx, entityId);
            }
            break;
          }
          case 'organization.created':
          case 'organization.updated': {
            if (entityId) {
              const orgName =
                typeof evt.data.name === 'string' && evt.data.name.trim()
                  ? evt.data.name.trim()
                  : 'Enterprise Workspace';
              const orgSlug =
                typeof evt.data.slug === 'string' && evt.data.slug.trim()
                  ? evt.data.slug.trim()
                  : `org-${entityId.toLowerCase()}`;
              const createdBy = typeof evt.data.created_by === 'string' ? evt.data.created_by : '';
              if (createdBy) {
                await this.workspaces.ensureEnterpriseForOrg(
                  tx,
                  entityId,
                  orgName,
                  orgSlug,
                  createdBy
                );
              }
            }
            break;
          }
          case 'organization.deleted': {
            if (entityId) {
              await this.workspaces.softDeleteByClerkOrgId(tx, entityId);
            }
            break;
          }
          case 'organizationMembership.created':
          case 'organizationMembership.updated': {
            const orgMap = evt.data.organization as Record<string, unknown> | undefined;
            const pubUser = evt.data.public_user_data as Record<string, unknown> | undefined;
            const clerkOrgId = typeof orgMap?.id === 'string' ? orgMap.id : '';
            const memberUserId = typeof pubUser?.user_id === 'string' ? pubUser.user_id : '';
            const memberEmail = typeof pubUser?.identifier === 'string' ? pubUser.identifier : '';
            const roleRaw = typeof evt.data.role === 'string' ? evt.data.role : '';
            if (clerkOrgId && memberUserId) {
              await this.workspaces.syncClerkMembership(
                tx,
                clerkOrgId,
                memberUserId,
                memberEmail,
                mapClerkOrgRole(roleRaw)
              );
            }
            break;
          }
          case 'organizationMembership.deleted': {
            const orgMap = evt.data.organization as Record<string, unknown> | undefined;
            const pubUser = evt.data.public_user_data as Record<string, unknown> | undefined;
            const clerkOrgId = typeof orgMap?.id === 'string' ? orgMap.id : '';
            const memberUserId = typeof pubUser?.user_id === 'string' ? pubUser.user_id : '';
            if (clerkOrgId && memberUserId) {
              await this.workspaces.revokeClerkMembership(tx, clerkOrgId, memberUserId);
            }
            break;
          }
          case 'session.revoked':
          case 'session.removed':
          case 'session.ended': {
            if (entityId && kv) {
              await kv.put(`revoked_sid:${entityId}`, '1', { expirationTtl: 300 }).catch(() => undefined);
            }
            outcome = 'session_revoked';
            break;
          }
          default:
            break;
        }

        const ledgerStatus = outcome === 'ignored_stale' ? 'ignored_stale' : 'processed';
        await this.ledger.markStatus(tx, evt.svixId, entityId, evt.payloadHash, ledgerStatus, '');
        processed = outcome !== 'duplicate_ignored';
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'webhook processing failed';
      await this.ledger
        .recordDeadLetter(sql, 'clerk', evt.svixId, evt.type, evt.data, errMsg)
        .catch(() => undefined);
      logStructured('error', 'clerk_webhook_sync', {
        svix_id: evt.svixId,
        event_type: evt.type,
        clerk_entity_id: entityId,
        sync_source: 'webhook',
        outcome: 'failed',
        duration_ms: Date.now() - started
      });
      throw err;
    }

    if (processed) {
      if (evt.type.startsWith('user.') && entityId) {
        await invalidateUserAuthCache(kv, entityId);
      } else if (evt.type.startsWith('organizationMembership.')) {
        const pubUser = evt.data.public_user_data as Record<string, unknown> | undefined;
        const uid = typeof pubUser?.user_id === 'string' ? pubUser.user_id : '';
        if (uid) await invalidateUserAuthCache(kv, uid);
      }
    }

    logStructured('info', 'clerk_webhook_sync', {
      svix_id: evt.svixId,
      event_type: evt.type,
      clerk_entity_id: entityId,
      sync_source: 'webhook',
      outcome,
      duration_ms: Date.now() - started
    });
    return processed;
  }

  async processRazorpayEvent(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    eventId: string,
    rawBody: string,
    payload: RazorpayWebhookPayload
  ): Promise<boolean> {
    const eventType = payload.event ?? 'unknown';
    const namespacedId = eventId ? `razorpay:${eventId}` : '';
    const sub = payload.payload?.subscription?.entity;
    const subId = typeof sub?.id === 'string' ? sub.id : '';
    const status = typeof sub?.status === 'string' ? sub.status : '';
    const notes = sub?.notes ?? {};
    const userId = typeof notes.userId === 'string' ? notes.userId : '';
    const plan =
      notes.plan === 'enterprise' ? 'enterprise' : notes.plan === 'standard' ? 'standard' : 'free';
    const payloadHash = await sha256Hex(rawBody);
    let processed = false;

    try {
      await withTx(sql, async (tx) => {
        const acquired = await this.ledger.tryAcquire(tx, namespacedId, eventType, Date.now());
        if (!acquired) return;

        if (userId && subId && status) {
          const isDowngrade =
            status === 'cancelled' || status === 'halted' || status === 'expired' || status === 'completed';
          const effectivePlan = isDowngrade ? 'free' : plan;
          const effectiveRole =
            effectivePlan === 'enterprise' ? 'admin' : effectivePlan === 'standard' ? 'editor' : 'viewer';
          await this.platform.updatePlanFromSubscription(
            tx,
            userId,
            subId,
            effectivePlan,
            effectiveRole,
            status
          );
        }

        await this.ledger.markStatus(tx, namespacedId, userId || subId, payloadHash, 'processed', '');
        processed = true;
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'razorpay webhook processing failed';
      await this.ledger
        .recordDeadLetter(
          sql,
          'razorpay',
          eventId,
          eventType,
          payload as unknown as Record<string, unknown>,
          errMsg
        )
        .catch(() => undefined);
      throw err;
    }

    if (processed && userId && kv) {
      await invalidateUserAuthCache(kv, userId);
    }
    return processed;
  }

  async listDeadLetters(
    sql: Sql<Record<string, unknown>>,
    limit = 50
  ): Promise<WebhookDeadLetter[]> {
    return this.ledger.listDeadLetters(sql, limit);
  }
}
