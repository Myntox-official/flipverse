import './config/loadEnv.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { getServerEnv } from './config/env.js';
import { validateRazorpayEnvOrWarn } from './config/razorpay.js';
import { UPLOADS_DIR, isSupabaseConfigured } from './db/client.js';
import { NotFoundError } from './errors/AppError.js';
import { logger } from './lib/logger.js';
import { createUploadsGuardMiddleware } from './middleware/assetGuard.js';
import { errorHandler } from './middleware/errorHandler.js';
import { securityHeadersMiddleware } from './middleware/securityHeaders.js';
import { createAuthRouter, createClerkWebhookRouter } from './routes/auth/authRoutes.js';
import { createBillingRouter } from './routes/billing.routes.js';
import { createDeveloperRouter } from './routes/developer/developerRoutes.js';
import { createV1Router } from './routes/developer/v1Routes.js';
import { createCustomDomainRouter } from './routes/domains/customDomainRoutes.js';
import { createAssetRouter } from './routes/flipbooks/assetRoutes.js';
import { createFlipbookRouter } from './routes/flipbooks/flipbookRoutes.js';
import { createShareRouter } from './routes/flipbooks/shareRoutes.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createOrgRouter } from './routes/organizations/orgRoutes.js';
import { createUploadRouter } from './routes/uploads/uploadRoutes.js';
import { plansService } from './services/plans.service.js';
import { createRazorpayWebhookRouter } from './webhooks/razorpay.webhook.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp3', '.wav', '.ogg', '.m4a', '.mp4', '.webm'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error(`Invalid file type. Allowed: ${allowed.join(', ')}`));
  }
});

const app = express();
const env = getServerEnv();

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://localhost:3001'
];
const envAllowedOrigins = (env.corsAllowedOrigins || env.appOrigin || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const allowedOriginSet = new Set([...DEFAULT_ALLOWED_ORIGINS, ...envAllowedOrigins]);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOriginSet.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true
  })
);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://checkout.razorpay.com', 'https://*.clerk.accounts.dev', 'https://challenges.cloudflare.com'],
        connectSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com', 'https://*.clerk.accounts.dev', 'https://*.supabase.co'],
        frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com', 'https://challenges.cloudflare.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:']
      }
    },
    crossOriginEmbedderPolicy: false
  })
);
app.use(securityHeadersMiddleware);
app.use(createClerkWebhookRouter());
app.use(createRazorpayWebhookRouter());
app.use(
  '/api/shared/:token/unlock',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false
  })
);
app.use(
  express.json({
    limit: '50mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    }
  })
);
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.use('/uploads', createUploadsGuardMiddleware(UPLOADS_DIR));
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (filePath.endsWith('.pdf')) res.setHeader('Content-Disposition', 'inline');
    }
  })
);

app.use(createHealthRouter());
app.use(createAuthRouter());
app.use(createBillingRouter());
app.use(createShareRouter());
app.use(createAssetRouter());
app.use(createFlipbookRouter(upload));
app.use(createOrgRouter());
app.use(createDeveloperRouter());
app.use(createV1Router());
app.use(createCustomDomainRouter());
app.use(createUploadRouter(upload));

const FRONTEND_DIST = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
  });
}

app.use('/api', (_req: Request, _res: Response, next: NextFunction) => {
  next(new NotFoundError('API route not found'));
});

app.use(errorHandler);

validateRazorpayEnvOrWarn();
if (!isSupabaseConfigured() && env.nodeEnv !== 'test') {
  logger.warn('supabase', 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY; using local JSON store fallback');
}
void plansService.bootstrapSyncPlanIds();

if (!env.noListen) {
  app.listen(env.port, () => {
    logger.info('server', 'Flipbook SaaS Backend listening', { port: env.port });
  });
}

export { app };
