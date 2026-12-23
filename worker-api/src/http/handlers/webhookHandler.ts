import type { Context } from 'hono';
import { ErrorCodes } from '../../apperr/codes';
import { AppError, badRequest, forbidden, webhookSignatureInvalid } from '../../apperr/error';
import { verifyClerkWebhook } from '../../platform/clerk/webhook';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { logStructured } from '../../platform/logger/logger';
import { WebhookService, type RazorpayWebhookPayload } from '../../service/webhookService';
import { constantTimeEqual, hmacSignHex } from '../../util/crypto';
import type { AppEnv } from '../context';
import { writeJson } from '../httpx/respond';

const webhookSvc = new WebhookService();
const MAX_WEBHOOK_BYTES = 1024 * 1024;

export async function handleClerkWebhook(c: Context<AppEnv>): Promise<Response> {
  const rawBody = await c.req.text();
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    throw badRequest('Webhook payload exceeds 1 MB limit.');
  }
  const cfg = c.get('config');

  let evt;
  try {
    evt = await verifyClerkWebhook(rawBody, c.req.raw.headers, cfg.clerkWebhookSigningSecret);
  } catch (err) {
    logStructured('warn', 'clerk_webhook_rejected', {
      request_id: c.get('requestId'),
      svix_id: c.req.header('svix-id') ?? '',
      outcome: 'rejected'
    });
    throw err;
  }

  const processed = await webhookSvc.processClerkEvent(
    c.get('getSql')(),
    c.env.CACHE_KV,
    evt
  );
  return writeJson(c, 200, {
    received: true,
    processed,
    type: evt.type
  });
}

export async function handleRazorpayWebhook(c: Context<AppEnv>): Promise<Response> {
  const cfg = c.get('config');
  if (!cfg.razorpayWebhookSecret.trim()) {
    throw new AppError({
      status: 503,
      code: ErrorCodes.WebhookNotConfigured,
      message: 'Razorpay webhook secret is not configured.'
    });
  }

  const rawBody = await c.req.text();
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    throw badRequest('Webhook payload exceeds 1 MB limit.');
  }

  const providedSig = (c.req.header('x-razorpay-signature') ?? '').trim();
  const expectedSig = await hmacSignHex(rawBody, cfg.razorpayWebhookSecret);
  if (!providedSig || !constantTimeEqual(expectedSig, providedSig)) {
    throw webhookSignatureInvalid('Invalid Razorpay webhook signature.');
  }

  let payload: RazorpayWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as RazorpayWebhookPayload;
  } catch {
    throw badRequest('Invalid Razorpay webhook payload.');
  }

  const eventId = (c.req.header('x-razorpay-event-id') ?? '').trim();
  const processed = await webhookSvc.processRazorpayEvent(
    c.get('getSql')(),
    c.env.CACHE_KV,
    eventId,
    rawBody,
    payload
  );
  return writeJson(c, 200, {
    received: true,
    processed,
    event: payload.event ?? 'unknown'
  });
}

export async function handleListWebhookDeadLetters(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  if (!c.get('config').adminUserIds.includes(identity.clerkUserId)) {
    throw forbidden(
      ErrorCodes.Forbidden,
      'Admin privileges required to inspect webhook dead letters.'
    );
  }
  const deadLetters = await webhookSvc.listDeadLetters(c.get('getSql')(), 50);
  return writeJson(c, 200, { deadLetters });
}
