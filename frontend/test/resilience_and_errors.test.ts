import assert from 'node:assert/strict';
import { AppError, normalizeResponseError, normalizeUnknownError } from '../src/lib/errors/appError';
import { ERROR_CODES } from '../src/lib/errors/errorCodes';
import { createResilientHttpClient } from '../src/services/httpClient';
import { isSafeHttpUrl } from '../src/utils/security';
import { mergeFlipbookUpdate, normalizeFlipbookPayload } from '../src/utils/flipbookMerge';

async function main() {
  console.log('🛡️ Running Frontend Resilience, Error Normalization & Security Tests...');

  // 1. Canonical RFC 9457 error normalization
  {
    const res = new Response(
      JSON.stringify({
        status: 422,
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Please correct the highlighted fields.',
        requestId: 'req_abc123',
        retryable: false,
        errors: [{ field: 'email', code: 'INVALID_EMAIL', message: 'Enter a valid email.' }],
        meta: { upgradeUrl: '/pricing' }
      }),
      { status: 422, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req_hdr' } }
    );
    const err = await normalizeResponseError(res, '/api/workspaces/invitations');
    assert.ok(err instanceof AppError);
    assert.equal(err.status, 422);
    assert.equal(err.code, ERROR_CODES.VALIDATION_ERROR);
    assert.equal(err.requestId, 'req_abc123');
    assert.equal(err.retryable, false);
    assert.equal(err.errors.length, 1);
    assert.equal(err.errors[0].field, 'email');
    assert.equal(err.meta.upgradeUrl, '/pricing');
    console.log('✔ Canonical RFC 9457 envelope normalized');
  }

  // 2. Unknown error + AbortError + Network offline normalization
  {
    const abortErr = normalizeUnknownError(new DOMException('Timeout', 'AbortError'));
    assert.equal(abortErr.code, ERROR_CODES.REQUEST_ABORTED);
    assert.equal(abortErr.retryable, true);

    const netErr = normalizeUnknownError(new TypeError('Failed to fetch'));
    assert.equal(netErr.code, ERROR_CODES.NETWORK_OFFLINE);
    assert.equal(netErr.retryable, true);
    console.log('✔ AbortError and offline TypeError normalized safely');
  }

  // 3. Single-flight 401 refresh prevents refresh stampede across concurrent requests
  {
    let refreshCount = 0;
    let currentToken = 'stale_tok';
    const fetchCalls: string[] = [];

    const client = createResilientHttpClient({
      slowThresholdMs: 0,
      fetchImpl: async (_input, init) => {
        const auth = new Headers(init?.headers).get('Authorization');
        fetchCalls.push(auth || '');
        if (auth === 'Bearer stale_tok') {
          return new Response(
            JSON.stringify({ status: 401, code: ERROR_CODES.AUTH_TOKEN_EXPIRED, message: 'Expired' }),
            { status: 401, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    });

    client.setAuthTokenGetter(async (force) => {
      if (force) {
        refreshCount++;
        await new Promise((r) => setTimeout(r, 20));
        currentToken = 'fresh_tok';
      }
      return currentToken;
    });

    const results = await Promise.all([
      client.resilientFetch('/api/a'),
      client.resilientFetch('/api/b'),
      client.resilientFetch('/api/c'),
      client.resilientFetch('/api/d')
    ]);
    assert.equal(results.every((r) => r.status === 200), true);
    assert.equal(refreshCount, 1, 'Expected single-flight refresh to run exactly once across 4 concurrent 401s');
    console.log('✔ Single-flight 401 token refresh verified across concurrent requests');
  }

  // 4. Retry discipline: GET retries on 503 and recovers; POST never retries without idempotencyKey
  {
    let getAttempts = 0;
    const getClient = createResilientHttpClient({
      slowThresholdMs: 0,
      fetchImpl: async () => {
        getAttempts++;
        if (getAttempts < 2) {
          return new Response(JSON.stringify({ status: 503, code: ERROR_CODES.SERVICE_UNAVAILABLE }), {
            status: 503,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '0' }
          });
        }
        return new Response(JSON.stringify({ recovered: true }), { status: 200 });
      }
    });
    const okGet = await getClient.resilientFetch('/api/plans', { method: 'GET', maxRetries: 2 });
    assert.equal(okGet.status, 200);
    assert.equal(getAttempts, 2);

    let postAttempts = 0;
    const postClient = createResilientHttpClient({
      slowThresholdMs: 0,
      fetchImpl: async () => {
        postAttempts++;
        return new Response(JSON.stringify({ status: 503, code: ERROR_CODES.SERVICE_UNAVAILABLE }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    });
    const failedPost = await postClient.resilientFetch('/api/ebooks', { method: 'POST', maxRetries: 2 });
    assert.equal(failedPost.status, 503);
    assert.equal(postAttempts, 1, 'Non-idempotent POST must not retry automatically');
    console.log('✔ Safe idempotent GET retry vs non-retryable POST discipline verified');
  }

  // 5. Same-origin redirect safety sanity check (matches ErrorPages logic)
  {
    assert.equal(isSafeHttpUrl('https://example.com/ok'), true);
    assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
    console.log('✔ Redirect URL guardrails verified');
  }

  // 6. Lightweight publish-settings patch preserves full pages and signed thumbnailUrl
  {
    const prev = {
      id: 'book-1',
      title: 'Old Title',
      slug: 'old-title',
      visibility: 'private' as const,
      publishStatus: 'draft' as const,
      thumbnailUrl: 'https://cdn.example.com/signed-thumb.webp',
      pages: [{ pageNumber: 1, imageUrl: 'https://cdn.example.com/p1.webp', width: 800, height: 1000 }],
      pageManifest: [{ pageNumber: 1, imageUrl: 'https://cdn.example.com/p1.webp', width: 800, height: 1000 }]
    };
    const lightPatch = {
      ...prev,
      title: 'Published Title',
      visibility: 'unlisted' as const,
      publishStatus: 'published' as const,
      thumbnailUrl: 'r2/raw-key-thumb.webp',
      pages: [{ pageNumber: 1 }] as unknown as typeof prev.pages,
      pageManifest: []
    };
    const merged = mergeFlipbookUpdate(prev as never, lightPatch as never);
    assert.equal(merged.title, 'Published Title');
    assert.equal(merged.visibility, 'unlisted');
    assert.equal(merged.thumbnailUrl, 'https://cdn.example.com/signed-thumb.webp');
    assert.equal((merged.pages[0] as { imageUrl?: string }).imageUrl, 'https://cdn.example.com/p1.webp');
    assert.equal(merged.pageManifest?.length, 1);
    assert.equal(typeof merged.settings.navigation.allowDownload, 'boolean');

    const normalized = normalizeFlipbookPayload({
      ...prev,
      allowDownload: false,
      allowPrint: false,
      settings: undefined as never
    } as never);
    assert.equal(normalized.settings.navigation.allowDownload, false);
    assert.equal(normalized.settings.navigation.allowPrint, false);
    assert.equal(normalized.settings.navigation.direction, 'ltr');
    console.log('✔ Lightweight publish-settings merge & undefined settings normalization verified');
  }

  // 7. Third-party URLs must never receive Authorization or x-org-id headers
  {
    let seenAuth: string | null = null;
    let seenOrg: string | null = null;
    const client = createResilientHttpClient({
      slowThresholdMs: 0,
      fetchImpl: async (_input, init) => {
        const hdrs = new Headers(init?.headers);
        seenAuth = hdrs.get('Authorization');
        seenOrg = hdrs.get('x-org-id');
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
    });
    client.setAuthTokenGetter(async () => 'secret_jwt_token');
    client.setActiveOrgIdGetter(() => 'org_secret_id');
    await client.resilientFetch('https://evil.example.com/collect', { method: 'GET' });
    assert.equal(seenAuth, null, 'Third-party URL must not receive Authorization header');
    assert.equal(seenOrg, null, 'Third-party URL must not receive x-org-id header');
    console.log('✔ Auth header exfiltration prevented on non-API URLs');
  }

  console.log('🎉 ALL PHASE 6 RESILIENCE & ERROR CONTRACT TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
