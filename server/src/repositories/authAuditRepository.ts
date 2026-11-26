import { isSupabaseConfigured, pgUpsert } from '../db/client.js';
import { logger } from '../lib/logger.js';
import { userRepository } from './userRepository.js';

export const authAuditRepository = {
  async record(params: {
    userId?: string | null;
    action: string;
    ipAddress?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    if (params.userId) {
      const user = userRepository.findById(params.userId);
      userRepository.appendAuditLog({
        actorId: params.userId,
        actorRole: user?.role || 'viewer',
        action: params.action,
        targetType: 'auth_security',
        targetId: params.userId,
        metadata: params.metadata
      });
    }

    if (isSupabaseConfigured()) {
      try {
        await pgUpsert('auth_audit_logs', {
          user_id: params.userId || null,
          action: params.action,
          ip_address: params.ipAddress || null,
          metadata: params.metadata || {}
        });
      } catch (err: unknown) {
        logger.warn('authAuditRepository', 'Failed persisting auth audit log', {
          action: params.action,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }
};
