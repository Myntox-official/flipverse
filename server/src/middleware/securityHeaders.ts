import type { NextFunction, Request, Response } from 'express';

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  const isEmbedRoute = req.path.startsWith('/embed/');
  const frameAncestors = isEmbedRoute ? 'frame-ancestors *;' : "frame-ancestors 'self';";

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' blob: https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com https://cdnjs.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https: https://img.clerk.com",
      "worker-src 'self' blob:",
      "frame-src 'self' https://*.clerk.accounts.dev https://challenges.cloudflare.com https://www.youtube.com https://player.vimeo.com",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.clerk.accounts.dev https://*.clerk.com https://*.clerk.com:* https://challenges.cloudflare.com",
      frameAncestors
    ].join('; ')
  );

  next();
}
