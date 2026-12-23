import type { Sql, TransactionSql } from 'postgres';
import type { AuthIdentity } from '../../domain/user';
import { mapPostgresError } from './errorMap';

export type PgExecutor = Sql<Record<string, unknown>> | TransactionSql<Record<string, unknown>>;

export interface WorkspaceTxContext {
  userId?: string;
  workspaceId?: string;
}

export async function withTx<T>(
  sql: Sql<Record<string, unknown>>,
  fn: (tx: TransactionSql<Record<string, unknown>>) => Promise<T>,
  identity?: Pick<AuthIdentity, 'clerkUserId'> | null
): Promise<T> {
  try {
    return (await sql.begin(async (tx) => {
      if (identity?.clerkUserId) {
        await tx`SELECT set_config('app.current_user_id', ${identity.clerkUserId}, true)`;
      }
      return await fn(tx);
    })) as T;
  } catch (err) {
    throw mapPostgresError(err);
  }
}

export async function withWorkspaceTx<T>(
  sql: Sql<Record<string, unknown>>,
  scope: WorkspaceTxContext,
  fn: (tx: TransactionSql<Record<string, unknown>>) => Promise<T>
): Promise<T> {
  try {
    return (await sql.begin(async (tx) => {
      if (scope.userId) {
        await tx`SELECT set_config('app.current_user_id', ${scope.userId}, true)`;
      }
      if (scope.workspaceId) {
        await tx`SELECT set_config('app.current_workspace_id', ${scope.workspaceId}, true)`;
      }
      return await fn(tx);
    })) as T;
  } catch (err) {
    throw mapPostgresError(err);
  }
}

export async function acquireAdvisoryXactLock(
  tx: TransactionSql<Record<string, unknown>>,
  lockKey: string
): Promise<void> {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
}

export function toPgTextArray(values?: readonly string[] | null): string {
  if (!values || values.length === 0) return '{}';
  const escaped = values.map((v) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
  return `{${escaped.join(',')}}`;
}

export function toPgUuidArray(values?: readonly string[] | null): string {
  if (!values || values.length === 0) return '{}';
  return `{${values.join(',')}}`;
}

export function toPgIntArray(values?: readonly number[] | null): string {
  if (!values || values.length === 0) return '{}';
  const safe = values.map((v) => Math.trunc(v)).filter((v) => Number.isFinite(v));
  return `{${safe.join(',')}}`;
}
