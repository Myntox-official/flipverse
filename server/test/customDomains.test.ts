import assert from 'node:assert/strict';
import {
  addCustomDomain,
  verifyCustomDomain,
  removeCustomDomain,
  listCustomDomains,
  getCustomDomain,
  findFlipbookIdByDomain,
  normalizeDomain,
  isValidDomain,
  _resetStoreForTesting
} from '../src/services/domains/customDomainService.js';

async function runTests() {
  console.log('--- Starting Custom Domains Test Suite ---');

  // Test 1: Domain normalization and validation
  console.log('Test 1: Domain normalization & validation');
  assert.equal(normalizeDomain('https://Catalog.MyBrand.com/'), 'catalog.mybrand.com');
  assert.equal(normalizeDomain('  HTTP://BOOKS.EXAMPLE.ORG:8080/path  '), 'books.example.org');
  assert.equal(normalizeDomain('brochure.company.co.uk'), 'brochure.company.co.uk');

  assert.equal(isValidDomain('catalog.mybrand.com'), true);
  assert.equal(isValidDomain('sub.domain.co'), true);
  assert.equal(isValidDomain('invalid_domain'), false);
  assert.equal(isValidDomain('domain'), false);
  assert.equal(isValidDomain('.com'), false);

  // Reset store for fresh test
  _resetStoreForTesting();

  // Test 2: Local / Mock Fallback - addCustomDomain
  console.log('Test 2: Mock mode - addCustomDomain');
  const record1 = await addCustomDomain('catalog.mybrand.com', 'fb-123');
  assert.ok(record1.id, 'Record should have generated UUID');
  assert.equal(record1.domain, 'catalog.mybrand.com');
  assert.equal(record1.flipbookId, 'fb-123');
  assert.equal(record1.status, 'pending');
  assert.equal(record1.sslStatus, 'pending_validation');
  assert.equal(record1.verificationDns.type, 'CNAME');
  assert.equal(record1.verificationDns.name, 'catalog.mybrand.com');
  assert.equal(record1.verificationDns.value, 'cname.flipbook.app');

  // Test 3: List custom domains
  console.log('Test 3: listCustomDomains');
  await addCustomDomain('magazine.otherbrand.com', 'fb-456');
  await addCustomDomain('brochure.mybrand.com', 'fb-123');

  const all = listCustomDomains();
  assert.equal(all.length, 3, 'Should list 3 domains in total');

  const fb123Domains = listCustomDomains('fb-123');
  assert.equal(fb123Domains.length, 2, 'Should list 2 domains for fb-123');
  assert.ok(fb123Domains.some(d => d.domain === 'catalog.mybrand.com'));
  assert.ok(fb123Domains.some(d => d.domain === 'brochure.mybrand.com'));

  // Test 4: Lookups
  console.log('Test 4: Lookups (getCustomDomain & findFlipbookIdByDomain)');
  const fetched = getCustomDomain('CATALOG.mybrand.com');
  assert.ok(fetched);
  assert.equal(fetched.flipbookId, 'fb-123');

  const flipbookId = findFlipbookIdByDomain('magazine.otherbrand.com');
  assert.equal(flipbookId, 'fb-456');

  // Test 5: verifyCustomDomain in mock mode
  console.log('Test 5: verifyCustomDomain in mock mode');
  const verifyRes = await verifyCustomDomain('catalog.mybrand.com');
  assert.equal(verifyRes.sslStatus, 'active');
  assert.equal(verifyRes.verificationDns.type, 'CNAME');
  assert.equal(verifyRes.verificationDns.value, 'cname.flipbook.app');

  const verifiedRecord = getCustomDomain('catalog.mybrand.com');
  assert.equal(verifiedRecord?.status, 'active');
  assert.equal(verifiedRecord?.sslStatus, 'active');

  // Test 6: removeCustomDomain
  console.log('Test 6: removeCustomDomain');
  const removed = await removeCustomDomain('magazine.otherbrand.com');
  assert.equal(removed, true, 'Should return true when domain is removed');
  assert.equal(getCustomDomain('magazine.otherbrand.com'), undefined);

  const removedAgain = await removeCustomDomain('magazine.otherbrand.com');
  assert.equal(removedAgain, false, 'Should return false when domain does not exist');

  // Test 7: Input validation errors
  console.log('Test 7: Input validation errors');
  await assert.rejects(
    async () => addCustomDomain('', 'fb-1'),
    /Custom domain is required/
  );
  await assert.rejects(
    async () => addCustomDomain('not-a-domain', 'fb-1'),
    /Invalid domain format/
  );
  await assert.rejects(
    async () => verifyCustomDomain('nonexistent.domain.com'),
    /Custom domain "nonexistent.domain.com" not found/
  );

  // Test 8: Cloudflare API mock integration test
  console.log('Test 8: Cloudflare API integration with mocked fetch');
  _resetStoreForTesting();

  process.env.CLOUDFLARE_ZONE_ID = 'test-zone-id-123';
  process.env.CLOUDFLARE_API_TOKEN = 'test-api-token-xyz';

  const originalFetch = globalThis.fetch;
  let postCalled = false;
  let getCalled = false;
  let deleteCalled = false;

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const urlStr = url.toString();

    // Check auth header
    const headers = init?.headers as Record<string, string>;
    assert.equal(headers['Authorization'], 'Bearer test-api-token-xyz');

    if (init?.method === 'POST') {
      postCalled = true;
      const body = JSON.parse(init.body as string);
      assert.equal(body.hostname, 'cf-custom.example.com');
      return new Response(JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: {
          id: 'cf-host-id-999',
          hostname: 'cf-custom.example.com',
          status: 'pending',
          ssl: {
            id: 'ssl-123',
            status: 'pending_validation',
            validation_records: [{
              txt_name: '_cf-custom-hostname.cf-custom.example.com',
              txt_value: 'cf-verify-token-abc'
            }]
          },
          ownership_verification: {
            type: 'txt',
            name: '_cf-custom-hostname.cf-custom.example.com',
            value: 'cf-verify-token-abc'
          }
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (init?.method === 'DELETE') {
      deleteCalled = true;
      assert.ok(urlStr.includes('/cf-host-id-999'));
      return new Response(JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: { id: 'cf-host-id-999' }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    // Default GET
    getCalled = true;
    assert.ok(urlStr.includes('/cf-host-id-999'));
    return new Response(JSON.stringify({
      success: true,
      errors: [],
      messages: [],
      result: {
        id: 'cf-host-id-999',
        hostname: 'cf-custom.example.com',
        status: 'active',
        ssl: {
          id: 'ssl-123',
          status: 'active',
          validation_records: []
        }
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    // Add custom domain via Cloudflare
    const cfRecord = await addCustomDomain('cf-custom.example.com', 'fb-cf-1');
    assert.ok(postCalled, 'Cloudflare POST should have been called');
    assert.equal(cfRecord.cloudflareCustomHostnameId, 'cf-host-id-999');
    assert.equal(cfRecord.sslStatus, 'pending_validation');
    assert.equal(cfRecord.verificationDns.type, 'TXT');
    assert.equal(cfRecord.verificationDns.name, '_cf-custom-hostname.cf-custom.example.com');
    assert.equal(cfRecord.verificationDns.value, 'cf-verify-token-abc');

    // Verify custom domain via Cloudflare
    const cfVerify = await verifyCustomDomain('cf-custom.example.com');
    assert.ok(getCalled, 'Cloudflare GET should have been called');
    assert.equal(cfVerify.sslStatus, 'active');

    // Remove custom domain via Cloudflare
    const cfDelete = await removeCustomDomain('cf-custom.example.com');
    assert.ok(deleteCalled, 'Cloudflare DELETE should have been called');
    assert.equal(cfDelete, true);
    assert.equal(getCustomDomain('cf-custom.example.com'), undefined);

  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.CLOUDFLARE_ZONE_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    _resetStoreForTesting();
  }

  console.log('✅ ALL CUSTOM DOMAIN TESTS PASSED!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
