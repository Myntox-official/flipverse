import { getServerEnv } from '../config/env.js';

type LogLevel = 'info' | 'warn' | 'error';

function emit(level: LogLevel, scope: string, message: string, meta?: Record<string, unknown>): void {
  if (getServerEnv().nodeEnv === 'test' && level === 'info') return;
  const entry = {
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    ...(meta ? { meta } : {})
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export const logger = {
  info: (scope: string, message: string, meta?: Record<string, unknown>) => emit('info', scope, message, meta),
  warn: (scope: string, message: string, meta?: Record<string, unknown>) => emit('warn', scope, message, meta),
  error: (scope: string, message: string, meta?: Record<string, unknown>) => emit('error', scope, message, meta)
};
