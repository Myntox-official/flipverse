import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOADS_DIR } from '../src/db/client.js';
import {
  isCloudflareR2Configured,
  getR2Config,
  uploadFile,
  uploadBase64Image,
  getFile,
  deleteFile
} from '../src/integrations/r2Storage.js';
import { getSignatureKey, signS3Request } from '../src/lib/sigV4.js';

console.log('🧪 Starting Cloudflare R2 & S3 SigV4 Storage Test Suite...\n');

// Save original process.env and global.fetch to restore cleanly
const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

// Helper to clean mock R2 env
function clearR2Env() {
  delete process.env.R2_ACCOUNT_ID;
  delete process.env.R2_ACCESS_KEY_ID;
  delete process.env.R2_SECRET_ACCESS_KEY;
  delete process.env.R2_BUCKET_NAME;
  delete process.env.R2_PUBLIC_URL;
  delete process.env.R2_REGION;
}

try {
  // =========================================================================
  // 1. SigV4 Signature Derivation & AWS RFC / Spec Compliance
  // =========================================================================
  console.log('--- Phase 1: SigV4 Key Derivation & Request Signing ---');

  // Official AWS Test Vector:
  // Secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY'
  // Date: '20130524', Region: 'us-east-1', Service: 's3'
  // Expected signing key hex: 'f117494eff5d09da21cbf7f0339559ea04fc9582d31299cb992be70a6b27c97a'
  const awsKey = 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY';
  const awsSigningKey = getSignatureKey(awsKey, '20130524', 'us-east-1', 's3');
  assert.strictEqual(
    awsSigningKey.toString('hex'),
    'f117494eff5d09da21cbf7f0339559ea04fc9582d31299cb992be70a6b27c97a',
    'getSignatureKey must strictly match AWS standard SigV4 test vector'
  );
  console.log('✔ AWS RFC SigV4 key derivation matches official test vector');

  // Cloudflare R2 derivation (region 'auto', service 's3')
  const r2SigningKey = getSignatureKey('test-secret-key-12345', '20261124', 'auto', 's3');
  assert.strictEqual(r2SigningKey.length, 32, 'Derived signing key must be a 256-bit buffer (32 bytes)');
  console.log('✔ Cloudflare R2 key derivation succeeds with region: auto');

  // SigV4 GET signing test
  const fixedDate = new Date('2026-11-24T12:00:00.000Z');
  const getSignResult = signS3Request({
    method: 'GET',
    path: '/my-bucket/test-file.pdf',
    host: 'my-acc.r2.cloudflarestorage.com',
    region: 'auto',
    service: 's3',
    accessKeyId: 'R2_KEY_123',
    secretAccessKey: 'R2_SECRET_456',
    date: fixedDate
  });

  // Empty payload hash for GET/DELETE without body
  const emptyHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  assert.strictEqual(getSignResult.payloadHash, emptyHash, 'GET with no payload should hash to empty string sha256');
  assert.strictEqual(getSignResult.amzDate, '20261124T120000Z', 'amzDate format must match YYYYMMDDTHHMMSSZ');
  assert.strictEqual(getSignResult.dateStamp, '20261124', 'dateStamp must be YYYYMMDD');
  assert.ok(
    getSignResult.authorization.startsWith('AWS4-HMAC-SHA256 Credential=R2_KEY_123/20261124/auto/s3/aws4_request'),
    'Authorization header credential scope must be valid'
  );
  assert.ok(getSignResult.authorization.includes('SignedHeaders=host;x-amz-content-sha256;x-amz-date'), 'SignedHeaders must be included');
  assert.ok(getSignResult.authorization.includes('Signature='), 'Signature hex must be included');
  console.log('✔ SigV4 GET request signing and Authorization header formatted correctly');

  // SigV4 PUT signing test with binary payload and Content-Type
  const putPayload = Buffer.from('Testing Cloudflare R2 SigV4 PUT Payload', 'utf-8');
  const putSignResult = signS3Request({
    method: 'PUT',
    path: '/my-bucket/flipbooks/test.png',
    host: 'my-acc.r2.cloudflarestorage.com',
    region: 'auto',
    service: 's3',
    accessKeyId: 'R2_KEY_123',
    secretAccessKey: 'R2_SECRET_456',
    payload: putPayload,
    extraHeaders: {
      'content-type': 'image/png'
    },
    date: fixedDate
  });

  assert.notStrictEqual(putSignResult.payloadHash, emptyHash, 'PUT payload hash must not be empty');
  assert.ok(putSignResult.canonicalRequest.startsWith('PUT\n/my-bucket/flipbooks/test.png\n'), 'Canonical request method & URI correct');
  assert.ok(putSignResult.signedHeaders === 'content-type;host;x-amz-content-sha256;x-amz-date', 'Signed headers must include content-type sorted');
  console.log('✔ SigV4 PUT request signing with extra headers and binary payload verified');

  // SigV4 DELETE signing test
  const deleteSignResult = signS3Request({
    method: 'DELETE',
    path: '/my-bucket/flipbooks/old-doc.pdf',
    host: 'my-acc.r2.cloudflarestorage.com',
    region: 'auto',
    service: 's3',
    accessKeyId: 'R2_KEY_123',
    secretAccessKey: 'R2_SECRET_456',
    date: fixedDate
  });

  assert.ok(deleteSignResult.canonicalRequest.startsWith('DELETE\n/my-bucket/flipbooks/old-doc.pdf\n'), 'Canonical request method is DELETE');
  console.log('✔ SigV4 DELETE request signing verified');

  // Tamper detection: different payload results in different signature
  const tamperedSignResult = signS3Request({
    method: 'PUT',
    path: '/my-bucket/flipbooks/test.png',
    host: 'my-acc.r2.cloudflarestorage.com',
    region: 'auto',
    service: 's3',
    accessKeyId: 'R2_KEY_123',
    secretAccessKey: 'R2_SECRET_456',
    payload: Buffer.from('Tampered content!', 'utf-8'),
    extraHeaders: { 'content-type': 'image/png' },
    date: fixedDate
  });
  assert.notStrictEqual(putSignResult.signature, tamperedSignResult.signature, 'Signature must change when payload changes');
  console.log('✔ Tamper resistance verified: altered payload produces distinct signature\n');

  // =========================================================================
  // 2. Local Fallback Behavior (Without R2 Environment Variables)
  // =========================================================================
  console.log('--- Phase 2: Local Storage Graceful Fallback ---');
  clearR2Env();

  assert.strictEqual(isCloudflareR2Configured(), false, 'isCloudflareR2Configured must be false when env is clean');
  assert.strictEqual(getR2Config(), null, 'getR2Config must return null when unconfigured');

  // Upload buffer to local fallback
  const testBuffer = Buffer.from('Sample Flipbook PDF buffer content for local storage fallback test');
  const uploadedLocal = await uploadFile(testBuffer, 'sample-catalog.pdf', 'application/pdf', 'catalogs');

  assert.strictEqual(uploadedLocal.storageProvider, 'local', 'Storage provider must be local');
  assert.ok(uploadedLocal.url.startsWith('/uploads/catalogs/'), `Local URL should be under /uploads/catalogs/, got: ${uploadedLocal.url}`);
  assert.ok(uploadedLocal.key.startsWith('catalogs/'), `Key should include folder prefix, got: ${uploadedLocal.key}`);
  assert.strictEqual(uploadedLocal.size, testBuffer.length, 'Size must match input buffer length');

  const onDiskPath = path.join(UPLOADS_DIR, uploadedLocal.key);
  assert.ok(fs.existsSync(onDiskPath), `File must physically exist at ${onDiskPath}`);
  const diskContent = fs.readFileSync(onDiskPath);
  assert.strictEqual(diskContent.toString(), testBuffer.toString(), 'On-disk file content must match original buffer');
  console.log('✔ uploadFile writes to local uploads dir and returns local provider');

  // Retrieve file using getFile
  const retrievedBuffer = await getFile(uploadedLocal.key);
  assert.ok(retrievedBuffer !== null, 'getFile should find the local file');
  assert.strictEqual(retrievedBuffer!.toString(), testBuffer.toString(), 'getFile retrieved buffer must match');

  // Retrieve using URL path format
  const retrievedViaUrl = await getFile(uploadedLocal.url);
  assert.ok(retrievedViaUrl !== null, 'getFile should handle /uploads/ prefixed keys');
  assert.strictEqual(retrievedViaUrl!.toString(), testBuffer.toString());
  console.log('✔ getFile retrieves file buffer using key and URL formats');

  // getFile on non-existent file
  const nonExistent = await getFile('does-not-exist-' + Date.now() + '.png');
  assert.strictEqual(nonExistent, null, 'getFile on non-existent file must return null');
  console.log('✔ getFile returns null for non-existent files');

  // Delete file using deleteFile
  const deleteResult = await deleteFile(uploadedLocal.key);
  assert.strictEqual(deleteResult, true, 'deleteFile should return true');
  assert.strictEqual(fs.existsSync(onDiskPath), false, 'File must be removed from disk after deleteFile');

  // Subsequent getFile returns null
  const afterDelete = await getFile(uploadedLocal.key);
  assert.strictEqual(afterDelete, null, 'getFile must return null after file deletion');

  // Idempotent delete on non-existent file
  const idempotentDelete = await deleteFile(uploadedLocal.key);
  assert.strictEqual(idempotentDelete, true, 'deleteFile on already deleted file must succeed idempotently');
  console.log('✔ deleteFile removes local file, subsequent getFile returns null, deletion is idempotent\n');

  // =========================================================================
  // 3. Base64 Image Uploads (Canvas client-side conversion)
  // =========================================================================
  console.log('--- Phase 3: Base64 Canvas Image Uploads ---');

  // 1x1 transparent PNG data URL
  const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const expectedPngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

  const pngUpload = await uploadBase64Image(pngDataUrl, 'canvas-render.png', 'covers');
  assert.strictEqual(pngUpload.storageProvider, 'local');
  assert.ok(pngUpload.key.endsWith('.png'), 'Key must have .png extension');
  assert.ok(pngUpload.key.startsWith('covers/'), 'Key must be in covers folder');
  assert.strictEqual(pngUpload.size, expectedPngBytes.length, 'Size must match decoded PNG bytes');

  const fetchedPng = await getFile(pngUpload.key);
  assert.ok(fetchedPng !== null);
  assert.deepStrictEqual(fetchedPng, expectedPngBytes, 'Decoded PNG buffer must match expected bytes');
  await deleteFile(pngUpload.key);
  console.log('✔ uploadBase64Image successfully processes standard PNG data URL');

  // JPEG data URL
  const jpegDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  const jpegUpload = await uploadBase64Image(jpegDataUrl, 'page-snapshot.jpg', 'pages');
  assert.ok(jpegUpload.key.endsWith('.jpg') || jpegUpload.key.endsWith('.jpeg'), 'Key must have jpeg extension');
  assert.ok(jpegUpload.key.startsWith('pages/'), 'Key must be in pages folder');
  await deleteFile(jpegUpload.key);
  console.log('✔ uploadBase64Image successfully processes JPEG data URL');

  // Raw Base64 string without data: header
  const rawBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const rawUpload = await uploadBase64Image(rawBase64, 'raw-canvas.png');
  assert.ok(rawUpload.key.startsWith('flipbooks/'), 'Default folder is flipbooks');
  const fetchedRaw = await getFile(rawUpload.key);
  assert.ok(fetchedRaw !== null);
  assert.deepStrictEqual(fetchedRaw, expectedPngBytes, 'Raw base64 without header decodes identically');
  await deleteFile(rawUpload.key);
  console.log('✔ uploadBase64Image handles raw base64 string without data URI prefix\n');

  // =========================================================================
  // 4. Cloudflare R2 S3 Compatibility (Simulated Cloudflare R2 API)
  // =========================================================================
  console.log('--- Phase 4: Cloudflare R2 S3 Compatibility & Network Error Fallback ---');

  process.env.R2_ACCOUNT_ID = 'cf-acc-deadbeef1234';
  process.env.R2_ACCESS_KEY_ID = 'cf-key-abcdef5678';
  process.env.R2_SECRET_ACCESS_KEY = 'cf-secret-xyz987654321';
  process.env.R2_BUCKET_NAME = 'flipbook-production';
  process.env.R2_PUBLIC_URL = 'https://cdn.flipbooks.com';

  assert.strictEqual(isCloudflareR2Configured(), true, 'isCloudflareR2Configured must be true when env is configured');
  const r2Config = getR2Config();
  assert.ok(r2Config !== null, 'getR2Config must return config object');
  assert.strictEqual(r2Config!.host, 'cf-acc-deadbeef1234.r2.cloudflarestorage.com');
  assert.strictEqual(r2Config!.publicBaseUrl, 'https://cdn.flipbooks.com');

  // Intercept fetch calls to validate R2 SigV4 requests
  let lastCapturedRequest: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: any;
  } | null = null;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input.toString();
    const method = init?.method || 'GET';
    const rawHeaders = init?.headers || {};
    const headers: Record<string, string> = {};
    if (rawHeaders instanceof Headers) {
      rawHeaders.forEach((val, key) => { headers[key.toLowerCase()] = val; });
    } else if (Array.isArray(rawHeaders)) {
      rawHeaders.forEach(([k, v]) => { headers[k.toLowerCase()] = v; });
    } else {
      Object.entries(rawHeaders).forEach(([k, v]) => { headers[k.toLowerCase()] = String(v); });
    }

    lastCapturedRequest = {
      url,
      method,
      headers,
      body: init?.body
    };

    if (method === 'PUT') {
      return new Response(null, { status: 200, statusText: 'OK' });
    } else if (method === 'GET') {
      return new Response(Buffer.from('R2 Mocked Storage File Content'), { status: 200, statusText: 'OK' });
    } else if (method === 'DELETE') {
      return new Response(null, { status: 204, statusText: 'No Content' });
    }

    return new Response('Not Found', { status: 404 });
  };

  // Test R2 Upload
  const r2TestBuffer = Buffer.from('Cloudflare R2 Test Buffer Content');
  const r2UploadResult = await uploadFile(r2TestBuffer, 'presentation.pdf', 'application/pdf', 'flipbooks');

  assert.strictEqual(r2UploadResult.storageProvider, 'cloudflare-r2', 'Provider should be cloudflare-r2');
  assert.ok(r2UploadResult.url.startsWith('/api/assets/r2/'), `Private R2 gateway URL expected, got: ${r2UploadResult.url}`);
  assert.ok(lastCapturedRequest !== null, 'Request must be captured');
  assert.strictEqual(lastCapturedRequest!.method, 'PUT');
  assert.ok(
    lastCapturedRequest!.url.startsWith('https://cf-acc-deadbeef1234.r2.cloudflarestorage.com/flipbook-production/flipbooks/'),
    `R2 S3 endpoint URL matched, got: ${lastCapturedRequest!.url}`
  );
  assert.ok(lastCapturedRequest!.headers['authorization'].includes('AWS4-HMAC-SHA256 Credential=cf-key-abcdef5678/'), 'Authorization matches access key');
  assert.ok(lastCapturedRequest!.headers['x-amz-date'], 'x-amz-date header present');
  assert.ok(lastCapturedRequest!.headers['x-amz-content-sha256'], 'x-amz-content-sha256 header present');
  assert.strictEqual(lastCapturedRequest!.headers['content-type'], 'application/pdf', 'content-type header forwarded');
  console.log('✔ Cloudflare R2 PUT upload uses valid SigV4 S3 REST protocol');

  // Test R2 Base64 Image Upload
  const r2CanvasResult = await uploadBase64Image(pngDataUrl, 'preview-thumb.png', 'thumbnails');
  assert.strictEqual(r2CanvasResult.storageProvider, 'cloudflare-r2');
  assert.ok(r2CanvasResult.url.startsWith('/api/assets/r2/'));
  assert.strictEqual(lastCapturedRequest!.headers['content-type'], 'image/png');
  console.log('✔ uploadBase64Image directly outputs Cloudflare R2 CDN URL');

  // Test R2 getFile
  const r2Fetched = await getFile(r2UploadResult.key);
  assert.ok(r2Fetched !== null);
  assert.strictEqual(r2Fetched!.toString(), 'R2 Mocked Storage File Content');
  assert.strictEqual(lastCapturedRequest!.method, 'GET');
  assert.ok(lastCapturedRequest!.headers['authorization'].includes('Credential=cf-key-abcdef5678/'));
  console.log('✔ getFile dispatches signed SigV4 GET to Cloudflare R2');

  // Test R2 deleteFile
  const r2DeleteResult = await deleteFile(r2UploadResult.key);
  assert.strictEqual(r2DeleteResult, true);
  assert.strictEqual(lastCapturedRequest!.method, 'DELETE');
  assert.ok(lastCapturedRequest!.headers['authorization'].includes('Credential=cf-key-abcdef5678/'));
  console.log('✔ deleteFile dispatches signed SigV4 DELETE to Cloudflare R2');

  // Test R2 Network Error -> Graceful Local Fallback
  globalThis.fetch = async (): Promise<Response> => {
    throw new Error('Connection reset by peer (simulated network outage)');
  };

  const fallbackUpload = await uploadFile(r2TestBuffer, 'network-failover.pdf', 'application/pdf', 'failovers');
  assert.strictEqual(
    fallbackUpload.storageProvider,
    'local',
    'When R2 network request fails, it must gracefully fallback to local disk storage without throwing'
  );
  assert.ok(fallbackUpload.url.startsWith('/uploads/failovers/'), 'Fallback URL must point to local uploads');
  assert.ok(fs.existsSync(path.join(UPLOADS_DIR, fallbackUpload.key)), 'File must be saved to local disk during fallback');
  await deleteFile(fallbackUpload.key);
  console.log('✔ Network/R2 failure gracefully falls back to local storage without throwing error\n');

  console.log('=================================================================');
  console.log('🎉 ALL CLOUDFLARE R2 S3 SIGV4 & STORAGE TESTS PASSED (100%)!');
  console.log('=================================================================');
} finally {
  // Clean up environment and restore fetch
  process.env = originalEnv;
  globalThis.fetch = originalFetch;
}
