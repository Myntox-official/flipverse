export interface ServiceBinding {
  fetch: (request: Request | string, init?: RequestInit) => Promise<Response>;
}

export interface Env {
  FLIPBOOK_BUCKET?: {
    get: (key: string) => Promise<unknown>;
    put: (key: string, value: unknown) => Promise<unknown>;
  };
  ASSETS?: {
    fetch: (request: Request | string) => Promise<Response>;
  };
  API_WORKER?: ServiceBinding;
  CACHE_KV?: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
  };
  WORKER_API_PREFIXES?: string;
  ENVIRONMENT?: string;
  API_BACKEND_URL?: string;
  SPA_ORIGIN?: string;
  R2_PUBLIC_URL?: string;
  DEFAULT_OG_IMAGE?: string;
  SITE_NAME?: string;
}

export interface ExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void;
  passThroughOnException: () => void;
}

export interface FlipbookMetadata {
  id: string;
  slug?: string;
  title: string;
  description?: string;
  thumbnailUrl?: string;
  allowedEmbedOrigins?: string[];
  pages?: Array<{
    pageNumber?: number;
    imageUrl?: string;
  }>;
  settings?: {
    branding?: {
      customTitle?: string;
      logoUrl?: string;
    };
  };
}

const DEFAULT_WORKER_API_PREFIXES = [
  '/api/categories',
  '/api/collections',
  '/api/media',
  '/api/v1/media',
  '/api/auth',
  '/api/v1/auth',
  '/api/workspaces',
  '/api/invitations',
  '/api/shares',
  '/api/public/shares',
  '/api/shared',
  '/api/read',
  '/api/share-links',
  '/api/security/verify-turnstile',
  '/api/flipbooks',
  '/api/ebooks',
  '/api/upload',
  '/api/uploads',
  '/api/assets/r2',
  '/api/jobs',
  '/api/analytics',
  '/api/plans',
  '/api/billing',
  '/api/developer',
  '/api/custom-domains',
  '/api/orgs',
  '/webhooks/clerk',
  '/api/webhooks/clerk',
  '/webhooks/razorpay',
  '/api/webhooks/razorpay',
  '/api/webhooks/dead-letters',
  '/api/privacy'
];

const FORWARDED_REQUEST_HEADERS = [
  'authorization',
  'cookie',
  'x-request-id',
  'origin',
  'if-match',
  'x-org-id',
  'cf-connecting-ip',
  'x-forwarded-for',
  'idempotency-key',
  'content-type',
  'accept',
  'user-agent',
  'range'
];

const SOCIAL_BOT_PATTERNS: RegExp[] = [
  /WhatsApp/i,
  /facebookexternalhit/i,
  /Facebot/i,
  /facebookcatalog/i,
  /Twitterbot/i,
  /LinkedInBot/i,
  /TelegramBot/i,
  /Applebot/i,
  /iMessage/i,
  /Slackbot/i,
  /Discordbot/i,
  /Pinterest/i,
  /SkypeUriPreview/i,
  /redditbot/i
];

export function parseWorkerApiPrefixes(raw?: string): string[] {
  if (raw === undefined) return DEFAULT_WORKER_API_PREFIXES;
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed === '*') return ['*'];
  return trimmed
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter((entry) => entry === '*' || entry.startsWith('/'));
}

export function shouldRouteToWorkerApi(pathname: string, prefixes: string[]): boolean {
  if (prefixes.includes('*')) {
    return (
      pathname.startsWith('/api/') ||
      pathname === '/api' ||
      pathname.startsWith('/v1/') ||
      pathname.startsWith('/uploads/') ||
      pathname.startsWith('/webhooks/') ||
      pathname === '/healthz' ||
      pathname === '/readyz'
    );
  }
  for (const prefix of prefixes) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

export function buildProxyRequest(request: Request, targetUrl: string): Request {
  const headers = new Headers(request.headers);
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const val = request.headers.get(name);
    if (val !== null) {
      headers.set(name, val);
    }
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  return new Request(targetUrl, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual'
  });
}

export function isSocialBot(userAgent: string | null): boolean {
  if (!userAgent) return false;
  return SOCIAL_BOT_PATTERNS.some((pattern) => pattern.test(userAgent));
}

export function extractFlipbookId(pathname: string): string | null {
  const match = pathname.match(/^\/view\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : null;
}

export function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateOpenGraphHtml(params: {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  canonicalUrl: string;
  siteName: string;
}): string {
  const { title, description, coverUrl, canonicalUrl, siteName } = params;
  const safeTitle = escapeHtml(title);
  const safeDesc = escapeHtml(description);
  const safeCover = escapeHtml(coverUrl);
  const safeUrl = escapeHtml(canonicalUrl);
  const safeSite = escapeHtml(siteName);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <meta name="title" content="${safeTitle}" />
  <meta name="description" content="${safeDesc}" />
  <meta property="og:type" content="article" />
  <meta property="og:url" content="${safeUrl}" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeDesc}" />
  <meta property="og:image" content="${safeCover}" />
  <meta property="og:image:secure_url" content="${safeCover}" />
  <meta property="og:image:alt" content="${safeTitle}" />
  <meta property="og:site_name" content="${safeSite}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:url" content="${safeUrl}" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="${safeDesc}" />
  <meta name="twitter:image" content="${safeCover}" />
  <meta name="twitter:image:alt" content="${safeTitle}" />
  <link rel="canonical" href="${safeUrl}" />
</head>
<body>
  <div style="font-family: system-ui, -apple-system, sans-serif; text-align: center; padding: 48px; max-width: 600px; margin: 0 auto;">
    <h1 style="font-size: 24px; color: #0f172a; margin-bottom: 12px;">${safeTitle}</h1>
    <p style="color: #64748b; line-height: 1.5; margin-bottom: 24px;">${safeDesc}</p>
    <a href="${safeUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 500;">
      Open Flipbook
    </a>
  </div>
  <script>
    window.location.replace(${JSON.stringify(canonicalUrl).replace(/</g, '\\u003c')});
  </script>
</body>
</html>`;
}

export async function fetchFlipbookMetadata(
  id: string,
  env: Env,
  requestOrigin: string
): Promise<FlipbookMetadata | null> {
  const cacheKey = `edge_fb_meta:v1:${id}`;
  if (env.CACHE_KV) {
    try {
      const hit = await env.CACHE_KV.get(cacheKey);
      if (hit) return JSON.parse(hit) as FlipbookMetadata;
    } catch {
      void 0;
    }
  }

  const endpointPath = `/api/flipbooks/${encodeURIComponent(id)}`;
  const workerPrefixes = parseWorkerApiPrefixes(env.WORKER_API_PREFIXES);
  const useWorker = Boolean(env.API_WORKER && shouldRouteToWorkerApi(endpointPath, workerPrefixes));

  try {
    const res = useWorker
      ? await env.API_WORKER!.fetch(
          new Request(`${requestOrigin}${endpointPath}`, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'Cloudflare-Edge-Worker/1.0'
            }
          })
        )
      : await fetch(`${(env.API_BACKEND_URL || requestOrigin).replace(/\/$/, '')}${endpointPath}`, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Cloudflare-Edge-Worker/1.0'
          },
          signal: AbortSignal.timeout(5000)
        });

    if (res.ok) {
      const meta = (await res.json()) as FlipbookMetadata;
      if (env.CACHE_KV) {
        await env.CACHE_KV.put(cacheKey, JSON.stringify(meta), { expirationTtl: 60 }).catch(() => undefined);
      }
      return meta;
    }
  } catch (err) {
    console.warn(`[Edge-Router] Metadata fetch failed for id "${id}":`, err);
  }

  return null;
}

export async function handleRequest(
  request: Request,
  env: Env,
  _ctx?: ExecutionContext
): Promise<Response> {
  const url = new URL(request.url);
  const flipbookId = extractFlipbookId(url.pathname);
  const userAgent = request.headers.get('User-Agent');

  if (flipbookId && isSocialBot(userAgent)) {
    const metadata = await fetchFlipbookMetadata(flipbookId, env, url.origin);

    const title =
      metadata?.title ||
      metadata?.settings?.branding?.customTitle ||
      `Interactive Flipbook (${flipbookId})`;

    const description =
      metadata?.description ||
      'Explore this interactive digital flipbook with realistic 3D page-flip animations, acoustics, and rich multimedia.';

    let coverUrl =
      metadata?.thumbnailUrl ||
      (metadata?.pages && metadata.pages[0]?.imageUrl) ||
      env.DEFAULT_OG_IMAGE ||
      `${url.origin}/cover-preview.png`;

    if (coverUrl.startsWith('/')) {
      coverUrl = `${url.origin}${coverUrl}`;
    }

    const canonicalUrl = `${url.origin}/view/${encodeURIComponent(flipbookId)}`;
    const siteName = env.SITE_NAME || 'Flipverse';

    const ogHtml = generateOpenGraphHtml({
      id: flipbookId,
      title,
      description,
      coverUrl,
      canonicalUrl,
      siteName
    });

    return new Response(ogHtml, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=UTF-8',
        'Cache-Control': 'public, max-age=60, s-maxage=300',
        'X-Robots-Tag': 'all'
      }
    });
  }

  const workerPrefixes = parseWorkerApiPrefixes(env.WORKER_API_PREFIXES);
  if (env.API_WORKER && shouldRouteToWorkerApi(url.pathname, workerPrefixes)) {
    return env.API_WORKER.fetch(buildProxyRequest(request, request.url));
  }

  if (
    (url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/v1/') ||
      url.pathname.startsWith('/uploads/') ||
      url.pathname.startsWith('/webhooks/')) &&
    env.API_BACKEND_URL
  ) {
    const targetUrl = new URL(url.pathname + url.search, env.API_BACKEND_URL);
    return fetch(buildProxyRequest(request, targetUrl.toString()));
  }

  if (env.ASSETS) {
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status === 404 && !url.pathname.includes('.')) {
      const indexRequest = new Request(new URL('/index.html', request.url).toString(), request);
      return env.ASSETS.fetch(indexRequest);
    }
    return assetResponse;
  }

  if (env.SPA_ORIGIN && url.origin !== env.SPA_ORIGIN) {
    const spaUrl = new URL(url.pathname + url.search, env.SPA_ORIGIN);
    return fetch(new Request(spaUrl.toString(), request));
  }

  return fetch(request);
}

export function applySecurityHeaders(
  response: Response,
  pathname: string,
  allowedEmbedOrigins?: string[],
  apiBackendUrl?: string
): Response {
  const headers = new Headers(response.headers);
  const isEmbed = pathname.startsWith('/embed/');
  const validOrigins = (allowedEmbedOrigins || [])
    .map((raw) => {
      const s = (raw || '').trim();
      if (!s || /[;\s]/.test(s)) return null;
      try {
        const u = new URL(s);
        if (
          (u.protocol !== 'https:' && u.protocol !== 'http:') ||
          u.username ||
          u.password ||
          (u.pathname && u.pathname !== '/') ||
          u.search ||
          u.hash
        ) {
          return null;
        }
        return u.origin;
      } catch {
        return null;
      }
    })
    .filter((o): o is string => Boolean(o));
  const frameAncestors = isEmbed
    ? validOrigins.length > 0
      ? `frame-ancestors 'self' ${validOrigins.join(' ')};`
      : 'frame-ancestors *;'
    : "frame-ancestors 'self';";

  let apiConnectOrigin = '';
  if (apiBackendUrl) {
    try {
      apiConnectOrigin = new URL(apiBackendUrl).origin;
    } catch {
      apiConnectOrigin = '';
    }
  }

  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' blob: https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com https://cdnjs.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https: https://img.clerk.com",
      "worker-src 'self' blob:",
      "frame-src 'self' https://*.clerk.accounts.dev https://challenges.cloudflare.com https://www.youtube.com https://player.vimeo.com",
      `connect-src 'self' ${apiConnectOrigin} https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com`.replace(/\s+/g, ' '),
      frameAncestors
    ].join('; ')
  );

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export function extractEmbedFlipbookId(pathname: string): string | null {
  const match = pathname.match(/^\/embed\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : null;
}

export async function resolveCustomDomainFlipbookId(
  hostname: string,
  env: Env,
  requestOrigin: string
): Promise<string | null> {
  const normalized = hostname.trim().toLowerCase();
  const cacheKey = `edge_cdom:v1:${normalized}`;
  if (env.CACHE_KV) {
    try {
      const hit = await env.CACHE_KV.get(cacheKey);
      if (hit) return hit;
    } catch {
      void 0;
    }
  }

  const endpointPath = `/api/custom-domains/resolve?domain=${encodeURIComponent(normalized)}`;
  const workerPrefixes = parseWorkerApiPrefixes(env.WORKER_API_PREFIXES);
  const useWorker = Boolean(env.API_WORKER && shouldRouteToWorkerApi('/api/custom-domains/resolve', workerPrefixes));

  try {
    const res = useWorker
      ? await env.API_WORKER!.fetch(
          new Request(`${requestOrigin}${endpointPath}`, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'Cloudflare-Edge-Worker/1.0'
            }
          })
        )
      : await fetch(`${(env.API_BACKEND_URL || requestOrigin).replace(/\/$/, '')}${endpointPath}`, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Cloudflare-Edge-Worker/1.0'
          },
          signal: AbortSignal.timeout(5000)
        });
    if (!res.ok) return null;
    const data = (await res.json()) as { flipbookId?: string };
    if (data.flipbookId && env.CACHE_KV) {
      await env.CACHE_KV.put(cacheKey, data.flipbookId, { expirationTtl: 60 }).catch(() => undefined);
    }
    return data.flipbookId || null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const res = await handleRequest(request, env, ctx);
    let allowedEmbedOrigins: string[] | undefined;

    const embedId = extractEmbedFlipbookId(url.pathname);
    if (embedId) {
      const meta = await fetchFlipbookMetadata(embedId, env, url.origin);
      allowedEmbedOrigins = meta?.allowedEmbedOrigins;
    }

    return applySecurityHeaders(res, url.pathname, allowedEmbedOrigins, env.API_BACKEND_URL);
  }
};
