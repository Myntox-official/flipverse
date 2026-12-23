import type { AppConfig, Env } from '../config/env';
import type { AuthIdentity } from '../domain/user';
import type { StageRecorder } from '../platform/logger/logger';
import type { PgClient } from '../platform/postgres/client';
import type { R2Client } from '../platform/r2/client';

export interface AppVariables {
  requestId: string;
  config: AppConfig;
  stages: StageRecorder;
  identity?: AuthIdentity;
  errorSummary?: string;
  r2: R2Client;
  getSql: () => PgClient;
}

export interface AppEnv {
  Bindings: Env;
  Variables: AppVariables;
}
