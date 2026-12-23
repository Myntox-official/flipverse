import type { Context } from 'hono';
import type { AppConfig, Env } from '../config/env';
import type { AuthIdentity } from '../domain/user';
import type { VerifyTokenResult } from '../platform/clerk/verifier';
import { logStructured, type StageRecorder } from '../platform/logger/logger';
import type { PgClient } from '../platform/postgres/client';
import type { R2Client } from '../platform/r2/client';

import type { VerifiedApiKeyContext } from '../http/middleware/apiKeyAuth';

export interface AppVariables {
  requestId: string;
  config: AppConfig;
  stages: StageRecorder;
  identity?: AuthIdentity;
  authResult?: VerifyTokenResult;
  apiKey?: VerifiedApiKeyContext;
  activeWorkspaceId?: string;
  errorSummary?: string;
  r2: R2Client;
  getSql: () => PgClient;
}

export interface AppEnv {
  Bindings: Env;
  Variables: AppVariables;
}

export function scheduleBackground(
  c: Context<AppEnv>,
  promise: Promise<unknown>,
  label = 'background_task'
): void {
  const safe = promise.catch((err) => {
    logStructured('warn', 'background_task_failed', {
      task: label,
      error: err instanceof Error ? err.message : String(err)
    });
  });
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    void safe;
  }
}
