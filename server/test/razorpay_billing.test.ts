import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.FLIPBOOK_NO_LISTEN = '1';
process.env.RAZORPAY_KEY_ID = 'rzp_test_flipverse_key';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_flipverse_secret_123456';
process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_flipverse_webhook_secret';
process.env.RAZORPAY_PLAN_STANDARD_MONTHLY = 'plan_std_m_test';
process.env.RAZORPAY_PLAN_STANDARD_ANNUAL = 'plan_std_y_test';
process.env.RAZORPAY_PLAN_ENTERPRISE_MONTHLY = 'plan_ent_m_test';
process.env.RAZORPAY_PLAN_ENTERPRISE_ANNUAL = 'plan_ent_y_test';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'rzp-suite-kid',
  use: 'sig',
  alg: 'RS256'
};
const jwksServer = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ keys: [publicJwk] }));
});

function signWebhookBody(rawBody: string): string {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
    .update(rawBody)
    .digest('hex');
}

function makeDevJwt(sub: string, email: string, name: string): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'rzp-suite-kid' }),
    'utf8'
  ).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      email,
      name,
      email_verified: true,
      iat: now - 10,
      exp: now + 3600
    }),
    'utf8'
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');
  return `${signingInput}.${signature}`;
}

async function reqJson(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {}
) {
  const raw = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(raw !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: raw
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function run() {
  console.log('Running Razorpay Subscriptions & RBAC Integration Suite...');

  await new Promise<void>((resolve) => jwksServer.listen(0, '127.0.0.1', () => resolve()));
  const jwksAddr = jwksServer.address();
  assert.ok(jwksAddr && typeof jwksAddr === 'object');
  process.env.CLERK_JWKS_URL = `http://127.0.0.1:${jwksAddr.port}/jwks.json`;

  const [{ app }, { verifyRazorpayCheckoutSignature }, { resolveRazorpayPlanId, resolveTierFromRazorpayPlanId }, { billingRepository }, { userRepository }, { orgRepository }, { billingService }] =
    await Promise.all([
      import('../src/server.js'),
      import('../src/config/razorpay.js'),
      import('../src/config/plans.js'),
      import('../src/repositories/billingRepository.js'),
      import('../src/repositories/userRepository.js'),
      import('../src/repositories/orgRepository.js'),
      import('../src/services/billing.service.js')
    ]);

  billingRepository.resetForTest();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const userId = `user_rzp_${Date.now()}`;
  const token = makeDevJwt(userId, 'rzp-test@flipverse.app', 'Razorpay Tester');

  try {
    const plansRes = await reqJson(baseUrl, 'GET', '/api/billing/plans');
    assert.equal(plansRes.status, 200);
    const catalog = plansRes.json.plans as Array<Record<string, unknown>>;
    assert.equal(catalog.length, 3);
    const freePlan = catalog.find((p) => p.slug === 'free')!;
    const stdPlan = catalog.find((p) => p.slug === 'standard')!;
    const entPlan = catalog.find((p) => p.slug === 'enterprise')!;
    assert.equal(freePlan.maxEbooksLifetime, 3);
    assert.equal(freePlan.canShareLinks, false);
    assert.equal(freePlan.dailyShareLimit, 0);
    assert.equal(stdPlan.maxEbooksLifetime, null);
    assert.equal(stdPlan.dailyShareLimit, 200);
    assert.equal(entPlan.maxEbooksLifetime, null);
    assert.equal(entPlan.dailyShareLimit, null);

    assert.equal(resolveRazorpayPlanId('standard', 'month'), 'plan_std_m_test');
    assert.equal(resolveRazorpayPlanId('enterprise', 'year'), 'plan_ent_y_test');
    assert.deepEqual(resolveTierFromRazorpayPlanId('plan_std_y_test'), { plan: 'standard', interval: 'year' });
    assert.throws(() => resolveTierFromRazorpayPlanId('plan_unknown_id'));

    const validCheckoutSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
      .update('pay_test_1|sub_test_1')
      .digest('hex');
    assert.equal(
      verifyRazorpayCheckoutSignature({
        razorpayPaymentId: 'pay_test_1',
        razorpaySubscriptionId: 'sub_test_1',
        razorpaySignature: validCheckoutSig
      }),
      true
    );
    assert.equal(
      verifyRazorpayCheckoutSignature({
        razorpayPaymentId: 'pay_test_1',
        razorpaySubscriptionId: 'sub_test_1',
        razorpaySignature: 'tampered_signature'
      }),
      false
    );

    const meInit = await reqJson(baseUrl, 'GET', '/api/auth/me/access', undefined, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(meInit.status, 200);
    assert.equal((meInit.json.user as { plan: string }).plan, 'free');
    assert.equal((meInit.json.user as { role: string }).role, 'viewer');

    const badWebhook = await reqJson(
      baseUrl,
      'POST',
      '/api/webhooks/razorpay',
      JSON.stringify({ event: 'subscription.activated', payload: {} }),
      { 'x-razorpay-signature': 'invalid_sig' }
    );
    assert.equal(badWebhook.status, 400);
    assert.equal(badWebhook.json.code, 'INVALID_SIGNATURE');

    const activateStdPayload = JSON.stringify({
      event: 'subscription.activated',
      payload: {
        subscription: {
          entity: {
            id: 'sub_std_001',
            plan_id: 'plan_std_m_test',
            customer_id: 'cust_001',
            status: 'active',
            short_url: 'https://rzp.io/i/std001',
            current_start: Math.floor(Date.now() / 1000),
            current_end: Math.floor(Date.now() / 1000) + 86400 * 30,
            notes: { userId }
          }
        }
      }
    });
    const activateStdRes = await reqJson(baseUrl, 'POST', '/api/webhooks/razorpay', activateStdPayload, {
      'x-razorpay-signature': signWebhookBody(activateStdPayload),
      'x-razorpay-event-id': 'evt_std_activate_1'
    });
    assert.equal(activateStdRes.status, 200);
    assert.equal(activateStdRes.json.duplicate, false);
    assert.equal(activateStdRes.json.plan, 'standard');
    assert.equal(activateStdRes.json.role, 'editor');

    const replayRes = await reqJson(baseUrl, 'POST', '/api/webhooks/razorpay', activateStdPayload, {
      'x-razorpay-signature': signWebhookBody(activateStdPayload),
      'x-razorpay-event-id': 'evt_std_activate_1'
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.json.duplicate, true);

    const chargedPayload = JSON.stringify({
      event: 'subscription.charged',
      payload: {
        subscription: {
          entity: {
            id: 'sub_std_001',
            plan_id: 'plan_std_m_test',
            customer_id: 'cust_001',
            status: 'active',
            notes: { userId }
          }
        },
        payment: {
          entity: {
            id: 'pay_charged_001',
            invoice_id: 'inv_001',
            subscription_id: 'sub_std_001',
            amount: 99900,
            currency: 'INR',
            method: 'upi',
            status: 'captured',
            created_at: Math.floor(Date.now() / 1000)
          }
        }
      }
    });
    const chargedRes = await reqJson(baseUrl, 'POST', '/api/webhooks/razorpay', chargedPayload, {
      'x-razorpay-signature': signWebhookBody(chargedPayload),
      'x-razorpay-event-id': 'evt_std_charged_1'
    });
    assert.equal(chargedRes.status, 200);

    const overviewAfterStd = await reqJson(baseUrl, 'GET', '/api/billing/overview', undefined, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(overviewAfterStd.status, 200);
    assert.equal(overviewAfterStd.json.plan, 'standard');
    assert.equal(overviewAfterStd.json.role, 'editor');
    assert.equal((overviewAfterStd.json.payments as unknown[]).length, 1);

    const upgradeEntPayload = JSON.stringify({
      event: 'subscription.updated',
      payload: {
        subscription: {
          entity: {
            id: 'sub_std_001',
            plan_id: 'plan_ent_y_test',
            customer_id: 'cust_001',
            status: 'active',
            notes: { userId }
          }
        }
      }
    });
    const upgradeEntRes = await reqJson(baseUrl, 'POST', '/api/webhooks/razorpay', upgradeEntPayload, {
      'x-razorpay-signature': signWebhookBody(upgradeEntPayload),
      'x-razorpay-event-id': 'evt_ent_upgrade_1'
    });
    assert.equal(upgradeEntRes.status, 200);
    assert.equal(upgradeEntRes.json.plan, 'enterprise');
    assert.equal(upgradeEntRes.json.role, 'admin');

    const createOrgRes = await reqJson(
      baseUrl,
      'POST',
      '/api/orgs',
      { name: 'Razorpay Enterprise Org' },
      { Authorization: `Bearer ${token}` }
    );
    assert.equal(createOrgRes.status, 201);
    const orgId = (createOrgRes.json.organization as { id: string }).id;
    assert.ok(orgId);

    const downgradeStdPayload = JSON.stringify({
      event: 'subscription.updated',
      payload: {
        subscription: {
          entity: {
            id: 'sub_std_001',
            plan_id: 'plan_std_m_test',
            customer_id: 'cust_001',
            status: 'active',
            notes: { userId }
          }
        }
      }
    });
    const downgradeStdRes = await reqJson(baseUrl, 'POST', '/api/webhooks/razorpay', downgradeStdPayload, {
      'x-razorpay-signature': signWebhookBody(downgradeStdPayload),
      'x-razorpay-event-id': 'evt_std_downgrade_1'
    });
    assert.equal(downgradeStdRes.status, 200);
    assert.equal(downgradeStdRes.json.plan, 'standard');
    assert.equal(downgradeStdRes.json.role, 'editor');

    const frozenOrg = await orgRepository.findOrganization(orgId);
    assert.equal(frozenOrg?.billingStatus, 'frozen');

    const frozenOrgView = await reqJson(baseUrl, 'GET', '/api/ebooks', undefined, {
      Authorization: `Bearer ${token}`,
      'x-org-id': orgId
    });
    assert.equal(frozenOrgView.status, 200);

    const frozenOrgWrite = await reqJson(
      baseUrl,
      'POST',
      `/api/orgs/${orgId}/members`,
      { email: 'blocked@flipverse.app', role: 'editor' },
      { Authorization: `Bearer ${token}`, 'x-org-id': orgId }
    );
    assert.equal(frozenOrgWrite.status, 403);
    assert.equal(frozenOrgWrite.json.code, 'ORG_BILLING_FROZEN');

    const haltedPayload = JSON.stringify({
      event: 'subscription.halted',
      payload: {
        subscription: {
          entity: {
            id: 'sub_std_001',
            plan_id: 'plan_std_m_test',
            customer_id: 'cust_001',
            status: 'halted',
            notes: { userId }
          }
        }
      }
    });
    const haltedRes = await reqJson(baseUrl, 'POST', '/api/webhooks/razorpay', haltedPayload, {
      'x-razorpay-signature': signWebhookBody(haltedPayload),
      'x-razorpay-event-id': 'evt_std_halted_1'
    });
    assert.equal(haltedRes.status, 200);
    assert.equal(haltedRes.json.plan, 'free');
    assert.equal(haltedRes.json.role, 'viewer');

    const meAfterHalt = await reqJson(baseUrl, 'GET', '/api/auth/me/access', undefined, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(meAfterHalt.status, 200);
    assert.equal((meAfterHalt.json.user as { plan: string }).plan, 'free');
    assert.equal((meAfterHalt.json.user as { role: string }).role, 'viewer');
    assert.equal((meAfterHalt.json.permissions as string[]).includes('ebook:edit'), false);
    assert.equal((meAfterHalt.json.permissions as string[]).includes('ebook:share'), false);

    assert.ok((await billingService.getPlansCatalog()).length === 3);
    console.log('ALL RAZORPAY SUBSCRIPTIONS & RBAC INTEGRATION CHECKS PASSED!');
  } finally {
    userRepository.removeUserForTest(userId);
    billingRepository.resetForTest();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
