interface ParityCheck {
  name: string;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
  expectedStatus?: number;
  checkErrorCode?: boolean;
}

interface ParityResult {
  name: string;
  goStatus: number;
  workerStatus: number;
  passed: boolean;
  reason: string;
}

function stripTrailingSlash(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function topLevelKeys(value: unknown): string {
  if (Array.isArray(value)) return '[]';
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .join(',');
  }
  return typeof value;
}

function extractErrorCode(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const obj = value as Record<string, unknown>;
  if (typeof obj.code === 'string') return obj.code;
  const err = obj.error;
  if (err && typeof err === 'object' && typeof (err as Record<string, unknown>).code === 'string') {
    return String((err as Record<string, unknown>).code);
  }
  return '';
}

async function runCheck(
  goBase: string,
  workerBase: string,
  check: ParityCheck
): Promise<ParityResult> {
  const init: RequestInit = {
    method: check.method,
    headers: {
      Accept: 'application/json',
      ...(check.body ? { 'Content-Type': 'application/json' } : {}),
      ...(check.headers ?? {})
    },
    ...(check.body ? { body: check.body } : {})
  };

  const [goRes, workerRes] = await Promise.all([
    fetch(`${goBase}${check.path}`, init),
    fetch(`${workerBase}${check.path}`, init)
  ]);

  const [goText, workerText] = await Promise.all([goRes.text(), workerRes.text()]);
  let goJson: unknown = null;
  let workerJson: unknown = null;
  try {
    goJson = JSON.parse(goText);
  } catch {
    goJson = goText;
  }
  try {
    workerJson = JSON.parse(workerText);
  } catch {
    workerJson = workerText;
  }

  const reasons: string[] = [];
  if (goRes.status !== workerRes.status) {
    reasons.push(`status ${goRes.status} vs ${workerRes.status}`);
  }
  if (check.expectedStatus && workerRes.status !== check.expectedStatus) {
    reasons.push(`expected ${check.expectedStatus}, got ${workerRes.status}`);
  }

  if (check.checkErrorCode) {
    const goCode = extractErrorCode(goJson);
    const workerCode = extractErrorCode(workerJson);
    if (goCode && workerCode && goCode !== workerCode) {
      reasons.push(`code ${goCode} vs ${workerCode}`);
    }
  } else if (goRes.ok && workerRes.ok) {
    const goKeys = topLevelKeys(goJson);
    const workerKeys = topLevelKeys(workerJson);
    if (goKeys !== workerKeys) {
      reasons.push(`keys [${goKeys}] vs [${workerKeys}]`);
    }
  }

  return {
    name: check.name,
    goStatus: goRes.status,
    workerStatus: workerRes.status,
    passed: reasons.length === 0,
    reason: reasons.length === 0 ? 'ok' : reasons.join('; ')
  };
}

async function main(): Promise<void> {
  const goBase = stripTrailingSlash(process.env.GO_API_BASE_URL || '');
  const workerBase = stripTrailingSlash(process.env.WORKER_API_BASE_URL || '');
  const bearer = (process.env.AUTH_BEARER_TOKEN || '').trim();
  const testFlipbookId = (process.env.TEST_FLIPBOOK_ID || '').trim();
  const testShareToken = (process.env.TEST_SHARE_TOKEN || '').trim();

  if (!goBase || !workerBase) {
    console.error('GO_API_BASE_URL and WORKER_API_BASE_URL are required.');
    process.exit(1);
  }

  const checks: ParityCheck[] = [
    { name: 'GET /healthz', method: 'GET', path: '/healthz', expectedStatus: 200 },
    { name: 'GET /readyz', method: 'GET', path: '/readyz', expectedStatus: 200 },
    { name: 'GET /api/health', method: 'GET', path: '/api/health', expectedStatus: 200 },
    { name: 'GET /api/plans', method: 'GET', path: '/api/plans', expectedStatus: 200 },
    { name: 'GET /api/billing/plans', method: 'GET', path: '/api/billing/plans', expectedStatus: 200 },
    {
      name: 'Unauth GET /api/auth/me',
      method: 'GET',
      path: '/api/auth/me',
      expectedStatus: 401,
      checkErrorCode: true
    },
    {
      name: 'Unauth GET /api/workspaces',
      method: 'GET',
      path: '/api/workspaces',
      expectedStatus: 401,
      checkErrorCode: true
    },
    {
      name: 'Unauth POST /api/categories',
      method: 'POST',
      path: '/api/categories',
      body: JSON.stringify({ name: 'test' }),
      expectedStatus: 401,
      checkErrorCode: true
    },
    {
      name: 'Invalid Clerk webhook sig',
      method: 'POST',
      path: '/webhooks/clerk',
      headers: {
        'svix-id': 'msg_test',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,invalid'
      },
      body: JSON.stringify({ type: 'user.created', data: { id: 'u1' } }),
      expectedStatus: 401,
      checkErrorCode: true
    },
    {
      name: 'Invalid Razorpay webhook sig',
      method: 'POST',
      path: '/webhooks/razorpay',
      headers: { 'x-razorpay-signature': 'invalid' },
      body: JSON.stringify({ event: 'subscription.activated', payload: {} }),
      expectedStatus: 401,
      checkErrorCode: true
    }
  ];

  if (bearer) {
    const authHeaders = { Authorization: `Bearer ${bearer}` };
    const authPaths = [
      '/api/auth/me',
      '/api/auth/me/access',
      '/api/workspaces',
      '/api/categories',
      '/api/collections',
      '/api/media',
      '/api/flipbooks',
      '/api/shares',
      '/api/billing/overview',
      '/api/privacy/exports'
    ];
    for (const p of authPaths) {
      checks.push({
        name: `Auth GET ${p}`,
        method: 'GET',
        path: p,
        headers: authHeaders,
        expectedStatus: 200
      });
    }
    checks.push({
      name: 'Invalid UUID GET /api/flipbooks/not-a-book',
      method: 'GET',
      path: '/api/flipbooks/00000000-0000-0000-0000-000000000000',
      headers: authHeaders,
      expectedStatus: 404,
      checkErrorCode: true
    });
    if (testFlipbookId) {
      checks.push({
        name: `Auth GET /api/flipbooks/${testFlipbookId}`,
        method: 'GET',
        path: `/api/flipbooks/${encodeURIComponent(testFlipbookId)}`,
        headers: authHeaders,
        expectedStatus: 200
      });
    }
  }

  if (testShareToken) {
    checks.push({
      name: 'Public share resolve',
      method: 'GET',
      path: `/api/shares/resolve/${encodeURIComponent(testShareToken)}`
    });
    checks.push({
      name: 'Invalid share passcode',
      method: 'POST',
      path: `/api/shares/resolve/${encodeURIComponent(testShareToken)}/unlock`,
      body: JSON.stringify({ passcode: 'wrong-passcode-123' }),
      checkErrorCode: true
    });
  }

  const results: ParityResult[] = [];
  for (const check of checks) {
    results.push(await runCheck(goBase, workerBase, check));
  }

  console.table(results);
  const failed = results.filter((r) => !r.passed);
  if (failed.length > 0) {
    console.error(`Parity verification failed: ${failed.length}/${results.length} checks mismatched.`);
    process.exit(1);
  }
  console.log(`Parity verification passed: ${results.length}/${results.length} checks matched.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
