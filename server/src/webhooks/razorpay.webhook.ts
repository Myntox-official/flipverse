import express, { Router } from 'express';
import { verifyRazorpayWebhookSignature } from '../config/razorpay.js';
import { logger } from '../lib/logger.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { billingService } from '../services/billing.service.js';

export function createRazorpayWebhookRouter(): Router {
  const router = Router();

  router.post(
    '/api/webhooks/razorpay',
    express.raw({ type: 'application/json', limit: '2mb' }),
    asyncHandler(async (req, res) => {
      const signature = String(req.headers['x-razorpay-signature'] || '');
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');

      if (!verifyRazorpayWebhookSignature({ rawBody, signature })) {
        res.status(400).json({ error: 'Invalid Razorpay webhook signature', code: 'INVALID_SIGNATURE' });
        return;
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
      } catch {
        res.status(400).json({ error: 'Malformed JSON payload', code: 'INVALID_PAYLOAD' });
        return;
      }

      const eventType = String(payload.event || '');
      if (!eventType) {
        res.status(400).json({ error: 'Missing webhook event type', code: 'INVALID_PAYLOAD' });
        return;
      }

      const headerEventId =
        typeof req.headers['x-razorpay-event-id'] === 'string' ? req.headers['x-razorpay-event-id'] : undefined;
      const eventId = billingService.computeWebhookEventId(rawBody, headerEventId);

      const result = await billingService.handleWebhookEvent({
        eventId,
        eventType,
        payload
      });

      logger.info('razorpay_webhook', 'Processed webhook event', {
        eventId,
        eventType,
        duplicate: Boolean((result as { duplicate?: boolean }).duplicate)
      });

      res.status(200).json({ ok: true, eventId, eventType, ...result });
    })
  );

  return router;
}
