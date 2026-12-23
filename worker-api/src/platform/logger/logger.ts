export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface StageRecorder {
  record(name: string, durationMs: number): void;
  toAttrs(): Record<string, number>;
}

export function createStageRecorder(): StageRecorder {
  const stages = new Map<string, number>();
  return {
    record(name: string, durationMs: number) {
      if (!name) return;
      stages.set(name, Math.round(durationMs));
    },
    toAttrs() {
      const out: Record<string, number> = {};
      const keys = Array.from(stages.keys()).sort();
      for (const k of keys) {
        out[`stage_${k}_ms`] = stages.get(k) ?? 0;
      }
      return out;
    }
  };
}

const SENSITIVE_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-razorpay-signature',
  'svix-signature',
  'passcode',
  'password',
  'secret',
  'token'
]);

export function redactFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactFields(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function logStructured(level: LogLevel, msg: string, fields: Record<string, unknown> = {}): void {
  const entry = JSON.stringify({
    level,
    msg,
    ts: new Date().toISOString(),
    ...redactFields(fields)
  });
  if (level === 'error') {
    console.error(entry);
  } else if (level === 'warn') {
    console.warn(entry);
  } else {
    console.log(entry);
  }
}

export function formatRequestErrorSummary(code: string, message: string): string {
  const trimmed = message.length > 80 ? `${message.slice(0, 77)}...` : message;
  return code ? `${code}:${JSON.stringify(trimmed)}` : JSON.stringify(trimmed);
}
