import type { ZodType, ZodError } from 'zod';
import { invalidJson, payloadTooLarge, validationError, type FieldError } from '../../apperr/error';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeJsonValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = sanitizeJsonValue(v);
    }
    return out as T;
  }
  return value;
}

function mapZodIssueCode(code: string): string {
  switch (code) {
    case 'invalid_type':
      return 'REQUIRED';
    case 'invalid_string':
      return 'INVALID_FORMAT';
    case 'too_small':
    case 'too_big':
      return 'OUT_OF_RANGE';
    case 'invalid_enum_value':
    case 'invalid_literal':
      return 'INVALID_OPTION';
    default:
      return 'INVALID_VALUE';
  }
}

export function zodErrorToFields(err: ZodError): FieldError[] {
  return err.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    code: mapZodIssueCode(issue.code),
    message: issue.message
  }));
}

export async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  const limit = maxBytes > 0 ? maxBytes : 2 * 1024 * 1024;
  const contentLength = request.headers.get('content-length');
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > limit) {
      throw payloadTooLarge();
    }
  }
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw payloadTooLarge();
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export async function decodeJson<T = Record<string, unknown>>(
  request: Request,
  maxBytes: number,
  allowEmpty = false
): Promise<T> {
  const raw = await readBoundedText(request, maxBytes);
  if (!raw.trim()) {
    if (allowEmpty) return {} as T;
    throw invalidJson('Request body must not be empty.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw invalidJson('Invalid JSON request body.');
  }
  return sanitizeJsonValue(parsed) as T;
}

export async function decodeAndValidate<T>(
  request: Request,
  schema: ZodType<T>,
  maxBytes: number
): Promise<T> {
  const raw = await decodeJson<unknown>(request, maxBytes, false);
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw validationError(
      'Please correct the highlighted fields and try again.',
      zodErrorToFields(result.error)
    );
  }
  return result.data;
}
