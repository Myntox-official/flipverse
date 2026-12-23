import { describe, expect, it } from 'vitest';
import { scryptSync } from 'node:crypto';
import { createStageRecorder, formatRequestErrorSummary, redactFields } from '../src/platform/logger/logger';
import { mapPostgresError } from '../src/platform/postgres/errorMap';
import { withWorkspaceTx } from '../src/platform/postgres/tx';
import {
  hashPasscode,
  isDisallowedHost,
  normalizeOrigin,
  sha256Hex,
  validateOutboundUrl,
  verifyPasscode
} from '../src/util/crypto';
import { slugify } from '../src/util/slug';

describe('logger, crypto, postgres error mapping & tx', () => {
  it('redacts sensitive fields and records sorted stage timings', () => {
    const clean = redactFields({
      authorization: 'Bearer secret',
      nested: { passcode: '123456', ok: true }
    });
    expect(clean).toEqual({
      authorization: '[REDACTED]',
      nested: { passcode: '[REDACTED]', ok: true }
    });

    const stages = createStageRecorder();
    stages.record('z_step', 12.4);
    stages.record('a_step', 3.9);
    expect(Object.keys(stages.toAttrs())).toEqual(['stage_a_step_ms', 'stage_z_step_ms']);
    expect(formatRequestErrorSummary('ERR_CODE', 'short msg')).toBe('ERR_CODE:"short msg"');
  });

  it('hashes new passcodes with PBKDF2 and verifies legacy scrypt and SHA-256 hashes', async () => {
    const hashed = await hashPasscode('secret-pass-99');
    expect(hashed.startsWith('pbkdf2$100000$')).toBe(true);
    expect(await verifyPasscode('secret-pass-99', hashed)).toBe(true);
    expect(await verifyPasscode('wrong-pass', hashed)).toBe(false);

    const legacySalt = 'salt123456';
    const legacyScrypt = `scrypt$${legacySalt}$${scryptSync('legacy-pass', legacySalt, 64).toString('hex')}`;
    expect(await verifyPasscode('legacy-pass', legacyScrypt)).toBe(true);
    expect(await verifyPasscode('nope', legacyScrypt)).toBe(false);

    const legacySha = await sha256Hex('old-sha-pass');
    expect(await verifyPasscode('old-sha-pass', legacySha)).toBe(true);
    expect(await verifyPasscode('wrong', legacySha)).toBe(false);
  });

  it('blocks private/loopback/metadata hosts and validates origins & slugs', () => {
    expect(isDisallowedHost('127.0.0.1')).toBe(true);
    expect(isDisallowedHost('169.254.169.254')).toBe(true);
    expect(isDisallowedHost('10.0.0.5')).toBe(true);
    expect(isDisallowedHost('192.168.1.1')).toBe(true);
    expect(isDisallowedHost('metadata.google.internal')).toBe(true);
    expect(isDisallowedHost('cdn.example.com')).toBe(false);

    expect(() => validateOutboundUrl('http://127.0.0.1:8080/x', false)).toThrow();
    expect(() => validateOutboundUrl('http://example.com/hook', true)).toThrow();
    expect(() => validateOutboundUrl('https://example.com/hook', true)).not.toThrow();

    expect(normalizeOrigin('https://FlipVerse.app/')).toBe('https://flipverse.app');
    expect(normalizeOrigin('https://evil.com; frame-ancestors *')).toBeNull();
    expect(normalizeOrigin('https://evil.com/path')).toBeNull();
    expect(slugify('Hello World!', 'fallback')).toMatch(/^hello-world-[0-9a-f]{6}$/);
  });

  it('maps Postgres error codes to canonical AppErrors', () => {
    expect(mapPostgresError({ code: '23505' })).toMatchObject({ status: 409, code: 'CONFLICT_DUPLICATE' });
    expect(mapPostgresError({ code: '23503' })).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(mapPostgresError({ code: '22P02' })).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(mapPostgresError({ code: '40001' })).toMatchObject({ status: 409, code: 'CONFLICT_STALE_VERSION' });
    expect(mapPostgresError({ code: '57014' })).toMatchObject({ status: 504, code: 'UPSTREAM_TIMEOUT' });
    expect(mapPostgresError({ code: '53300' })).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('sets transaction-scoped RLS config inside withWorkspaceTx', async () => {
    const queries: Array<{ text: string; values: unknown[] }> = [];
    const fakeTx = Object.assign(
      async (strings: TemplateStringsArray, ...values: unknown[]) => {
        queries.push({ text: strings.join('$'), values });
        return [];
      },
      {}
    );
    const fakeSql = {
      async begin<T>(cb: (tx: unknown) => Promise<T>): Promise<T> {
        return cb(fakeTx);
      }
    };

    const result = await withWorkspaceTx(
      fakeSql as never,
      { userId: 'user_42', workspaceId: 'ws_99' },
      async () => 'done'
    );
    expect(result).toBe('done');
    expect(queries).toHaveLength(2);
    expect(queries[0].text).toContain("set_config('app.current_user_id'");
    expect(queries[0].values).toEqual(['user_42']);
    expect(queries[1].text).toContain("set_config('app.current_workspace_id'");
    expect(queries[1].values).toEqual(['ws_99']);
  });
});
