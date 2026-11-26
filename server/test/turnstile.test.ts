import assert from 'node:assert';
import { verifyTurnstileToken, isTurnstileConfigured } from '../src/integrations/turnstile.js';

console.log('Testing Cloudflare Turnstile verification module...');

async function runTests() {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  try {
    // -------------------------------------------------------------
    // 1. Development Bypass (No secret key set)
    // -------------------------------------------------------------
    delete process.env.TURNSTILE_SECRET_KEY;
    assert.strictEqual(isTurnstileConfigured(), false, 'isTurnstileConfigured should return false when unset');

    let warningLogged = false;
    const originalWarn = console.warn;
    console.warn = (...args: any[]) => {
      if (args[0]?.includes('[Turnstile]')) {
        warningLogged = true;
      }
      originalWarn(...args);
    };

    const bypassResult = await verifyTurnstileToken('some-client-token');
    console.warn = originalWarn;

    assert.strictEqual(bypassResult.success, true, 'Verification should succeed when secret key is unset (dev bypass)');
    assert.strictEqual(warningLogged, true, 'Warning should be logged when bypassing Turnstile without secret key');
    console.log('✔ Case 1: Unset secret key gracefully bypasses in local dev');

    // -------------------------------------------------------------
    // 2. Secret Key Configured: Missing or Empty Token
    // -------------------------------------------------------------
    process.env.TURNSTILE_SECRET_KEY = '0x4AAAAAAABbbbbbbbbbbbbbbbbbbbbbbbb';
    assert.strictEqual(isTurnstileConfigured(), true, 'isTurnstileConfigured should return true when secret is set');

    const emptyResult = await verifyTurnstileToken('');
    assert.strictEqual(emptyResult.success, false, 'Empty token should fail verification');
    assert(emptyResult.error?.includes('missing or empty'), 'Error should explain missing token');
    console.log('✔ Case 2: Empty token rejected when secret key is configured');

    // -------------------------------------------------------------
    // 3. Secret Key Configured: Dev / Test bypass token in non-production
    // -------------------------------------------------------------
    process.env.NODE_ENV = 'development';
    const devTokenResult = await verifyTurnstileToken('dummy-dev-turnstile-token');
    assert.strictEqual(devTokenResult.success, true, 'Dev bypass token should pass in non-production');
    console.log('✔ Case 3: Dev bypass token accepted in development mode');

    // -------------------------------------------------------------
    // 4. Secret Key Configured: Successful Cloudflare API Verification
    // -------------------------------------------------------------
    let fetchCalledWithBody: URLSearchParams | null = null;
    let fetchHeaders: any = null;

    globalThis.fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      assert.strictEqual(url.toString(), 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
      fetchCalledWithBody = init?.body as URLSearchParams;
      fetchHeaders = init?.headers;

      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          challenge_ts: '2026-11-24T18:00:00.000Z',
          hostname: 'example.com'
        })
      } as unknown as Response;
    };

    const successResult = await verifyTurnstileToken('valid-token-from-cf', '203.0.113.195');
    assert.strictEqual(successResult.success, true, 'Valid token should return success: true');
    assert.strictEqual(successResult.error, undefined, 'NoError should be returned on success');
    assert.strictEqual(fetchCalledWithBody?.get('secret'), '0x4AAAAAAABbbbbbbbbbbbbbbbbbbbbbbbb');
    assert.strictEqual(fetchCalledWithBody?.get('response'), 'valid-token-from-cf');
    assert.strictEqual(fetchCalledWithBody?.get('remoteip'), '203.0.113.195');
    console.log('✔ Case 4: Cloudflare siteverify called with correct parameters and returns success');

    // -------------------------------------------------------------
    // 5. Secret Key Configured: Failed Cloudflare API Verification (bot detected)
    // -------------------------------------------------------------
    globalThis.fetch = async (): Promise<Response> => {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: false,
          'error-codes': ['invalid-input-response']
        })
      } as unknown as Response;
    };

    const failedResult = await verifyTurnstileToken('invalid-bot-token');
    assert.strictEqual(failedResult.success, false, 'Invalid token should return success: false');
    assert.strictEqual(failedResult.error, 'invalid-input-response', 'Error code should match Cloudflare error');
    console.log('✔ Case 5: Cloudflare bot rejection returns error codes');

    // -------------------------------------------------------------
    // 6. Network or API HTTP Failure
    // -------------------------------------------------------------
    globalThis.fetch = async (): Promise<Response> => {
      return {
        ok: false,
        status: 503,
        json: async () => ({})
      } as unknown as Response;
    };

    const httpErrorResult = await verifyTurnstileToken('any-token');
    assert.strictEqual(httpErrorResult.success, false, 'HTTP error from Cloudflare should return success: false');
    assert(httpErrorResult.error?.includes('503'), 'Error should mention HTTP 503');

    // Network exception thrown
    globalThis.fetch = async (): Promise<Response> => {
      throw new Error('ECONNRESET');
    };
    const networkErrorResult = await verifyTurnstileToken('any-token');
    assert.strictEqual(networkErrorResult.success, false, 'Network error should return success: false');
    assert(networkErrorResult.error?.includes('ECONNRESET'), 'Error should mention network error');
    console.log('✔ Case 6: HTTP error and network exception handled gracefully');

    console.log('\n🎉 All Cloudflare Turnstile verification tests passed!');
  } finally {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
  }
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
