import { Router } from 'express';
import { PLANS } from '../config/plans.js';
import { getServerEnv } from '../config/env.js';
import { isSupabaseConfigured } from '../db/client.js';
import { isCloudflareR2Configured } from '../integrations/r2Storage.js';
import { isTurnstileConfigured, verifyTurnstileToken } from '../integrations/turnstile.js';
import { requirePermission } from '../middleware/accessControl.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function createHealthRouter(): Router {
  const router = Router();

  router.get('/api/health', (_req, res) => {
    const env = getServerEnv();
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      services: {
        supabase: isSupabaseConfigured() ? 'configured' : 'local-fallback',
        r2Storage: isCloudflareR2Configured() ? 'configured' : 'local-fallback',
        turnstile: isTurnstileConfigured() ? 'configured' : 'dev-bypass',
        cloudflareAI: env.cloudflareApiToken && env.cloudflareAccountId ? 'configured' : 'heuristic-fallback',
        cloudflareDomains: env.cloudflareZoneId && env.cloudflareApiToken ? 'configured' : 'local-dev'
      }
    });
  });

  router.get('/api/storage/status', requirePermission('ebook:generate'), (_req, res) => {
    const env = getServerEnv();
    res.json({
      provider: isCloudflareR2Configured() ? 'cloudflare-r2' : 'local-disk',
      configured: isCloudflareR2Configured(),
      publicUrl: env.r2PublicUrl || null,
      bucket: env.r2BucketName || null
    });
  });

  router.get('/api/plans', (_req, res) => {
    res.json(PLANS);
  });

  router.post(
    '/api/security/verify-turnstile',
    asyncHandler(async (req, res) => {
      const { token } = (req.body || {}) as { token?: string };
      const result = await verifyTurnstileToken(String(token || ''), req.ip);
      res.json(result);
    })
  );

  return router;
}
