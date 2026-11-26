import { z } from 'zod';
import { VALID_ACCESS_MODES, VALID_VISIBILITIES } from '../config/rbac.js';
import { ValidationError } from '../errors/AppError.js';
import type {
  AccessMode,
  LeadFormConfig,
  PageManifestItem,
  PublishStatus,
  ReaderInputConfig,
  StyleConfig,
  VisibilityMode
} from '../types/index.js';
import { isValidEmailFormat, isValidIdFormat, isValidIsoTimestamp, isValidTokenFormat } from '../utils/validators.js';

function stripHtmlTags(raw: string, maxLen = 500): string {
  return raw.replace(/<[^>]*>?/gm, '').trim().slice(0, maxLen);
}

export function sanitizeLinkUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) {
    throw new ValidationError('Unsafe URL protocol is not allowed');
  }
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) return trimmed;
  if (/^tel:[+0-9()\-\s]{4,30}$/i.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    throw new ValidationError('Invalid URL format');
  }
  throw new ValidationError('Unsupported URL protocol');
}

export function sanitizeAssetOrHttpsUrl(raw: unknown, requireHttpsOnly = false): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) {
    throw new ValidationError('Unsafe URL protocol is not allowed');
  }
  if (!requireHttpsOnly && (trimmed.startsWith('/uploads/') || trimmed.startsWith('/api/assets/'))) {
    if (trimmed.includes('..')) throw new ValidationError('Invalid asset path');
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (requireHttpsOnly) {
      if (parsed.protocol !== 'https:') {
        throw new ValidationError('Only https:// URLs are allowed for embedded web frames');
      }
      return parsed.toString();
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('Invalid media URL format');
  }
  throw new ValidationError('Unsupported media URL protocol');
}

function parseWithZod<T>(schema: z.ZodType<T>, raw: unknown): T {
  const res = schema.safeParse(raw);
  if (!res.success) {
    const first = res.error.issues[0];
    const field = first?.path?.length ? `${first.path.join('.')}: ` : '';
    throw new ValidationError(`${field}${first?.message || 'Invalid request payload'}`);
  }
  return res.data;
}

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'Invalid hex color');

const styleConfigSchema = z.object({
  titleCard: z
    .object({
      visible: z.boolean().optional(),
      title: z.string().max(200).optional(),
      subtitle: z.string().max(300).optional(),
      position: z.enum(['top-left', 'top-center']).optional(),
      showCardBackground: z.boolean().optional()
    })
    .optional(),
  pageEffect: z
    .object({
      mode: z.enum(['magazine', 'book', 'album', 'slider', 'coverflow', 'cards', 'onepage']).optional(),
      flipSpeedMs: z.number().int().min(150).max(2000).optional(),
      pageSoundEnabled: z.boolean().optional(),
      hardCover: z.boolean().optional()
    })
    .optional(),
  background: z
    .object({
      type: z.enum(['solid', 'gradient', 'image']).optional(),
      color: hexColorSchema.optional(),
      gradientFrom: hexColorSchema.optional(),
      gradientTo: hexColorSchema.optional(),
      gradientAngle: z.number().min(0).max(360).optional(),
      imageUrl: z.string().max(2000).optional().nullable(),
      imagePath: z.string().max(500).optional().nullable(),
      blurPx: z.number().min(0).max(40).optional(),
      opacity: z.number().min(0.1).max(1).optional()
    })
    .optional(),
  logo: z
    .object({
      enabled: z.boolean().optional(),
      imageUrl: z.string().max(2000).optional().nullable(),
      imagePath: z.string().max(500).optional().nullable(),
      linkUrl: z.string().max(2000).optional().nullable(),
      position: z.enum(['bottom-left', 'top-left', 'bottom-right', 'top-right']).optional(),
      widthPx: z.number().int().min(40).max(360).optional()
    })
    .optional(),
  controls: z
    .object({
      showThumbnails: z.boolean().optional(),
      showZoom: z.boolean().optional(),
      showFullscreen: z.boolean().optional(),
      showSound: z.boolean().optional(),
      showShare: z.boolean().optional(),
      showDownload: z.boolean().optional(),
      showPrint: z.boolean().optional(),
      showSearch: z.boolean().optional(),
      showPageCounter: z.boolean().optional(),
      showScrubber: z.boolean().optional(),
      showPrevNext: z.boolean().optional()
    })
    .optional(),
  toc: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        title: z.string().min(1).max(160),
        pageNumber: z.number().int().min(1).max(5000),
        level: z.number().int().min(0).max(3)
      })
    )
    .max(300)
    .optional(),
  backgroundAudio: z
    .object({
      enabled: z.boolean().optional(),
      audioUrl: z.string().max(2000).optional().nullable(),
      audioPath: z.string().max(500).optional().nullable(),
      volume: z.number().min(0).max(1).optional(),
      loop: z.boolean().optional(),
      autoplay: z.boolean().optional()
    })
    .optional()
});

const publishSettingsSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  subtitle: z.string().max(300).optional(),
  description: z.string().max(2000).optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/, 'slug may contain lowercase letters, digits, and hyphens only')
    .optional(),
  publishStatus: z.enum(['draft', 'published', 'unlisted']).optional(),
  publish_status: z.enum(['draft', 'published', 'unlisted']).optional(),
  visibility: z.enum(['private', 'unlisted', 'public', 'restricted']).optional(),
  allowDownload: z.boolean().optional(),
  allowPrint: z.boolean().optional(),
  allowAiAssistant: z.boolean().optional()
});

const pageManifestItemSchema = z.object({
  pageId: z.string().min(1).max(80),
  sourcePageIndex: z.number().int().min(-1).max(10000),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  isHidden: z.boolean(),
  isBlank: z.boolean(),
  label: z.string().max(120),
  assetPath: z.string().max(2000).optional(),
  imageUrl: z.string().max(2000000).optional(),
  lowResUrl: z.string().max(2000000).optional(),
  highResUrl: z.string().max(2000000).optional(),
  width: z.number().int().min(50).max(10000).optional(),
  height: z.number().int().min(50).max(10000).optional(),
  text: z.string().max(50000).optional()
});

const pagesManifestSchema = z.object({
  pages: z.array(pageManifestItemSchema).min(1).max(1000)
});

const passwordConfigSchema = z.object({
  enabled: z.boolean(),
  password: z.string().max(128).optional()
});

const leadFormConfigSchema = z.object({
  enabled: z.boolean(),
  triggerPage: z.number().int().min(1).max(5000),
  title: z.string().max(160),
  description: z.string().max(500),
  fields: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        label: z.string().min(1).max(100),
        type: z.enum(['email', 'text', 'tel']),
        required: z.boolean()
      })
    )
    .max(15),
  allowSkip: z.boolean(),
  submitButtonLabel: z.string().min(1).max(80)
});

const readerInputConfigSchema = z.object({
  enabled: z.boolean(),
  allowNotes: z.boolean(),
  allowHighlights: z.boolean(),
  allowFeedback: z.boolean(),
  requireEmail: z.boolean()
});

const interactionTypeSchema = z.enum(['link', 'image', 'text', 'video', 'audio', 'web']);

const interactionCreateSchema = z.object({
  pageId: z.string().min(1).max(80),
  type: interactionTypeSchema,
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  wPct: z.number().gt(0).max(100),
  hPct: z.number().gt(0).max(100),
  zIndex: z.number().int().min(1).max(1000).optional().default(1),
  payload: z.record(z.string(), z.unknown()).default({})
});

const interactionUpdateSchema = z.object({
  pageId: z.string().min(1).max(80).optional(),
  xPct: z.number().min(0).max(100).optional(),
  yPct: z.number().min(0).max(100).optional(),
  wPct: z.number().gt(0).max(100).optional(),
  hPct: z.number().gt(0).max(100).optional(),
  zIndex: z.number().int().min(1).max(1000).optional(),
  payload: z.record(z.string(), z.unknown()).optional()
});

const publicLeadSubmitSchema = z.object({
  email: z.string().trim().email().max(254).optional(),
  fullName: z.string().trim().max(120).optional(),
  name: z.string().trim().max(120).optional(),
  pageNumber: z.number().int().min(1).max(5000).optional().default(1),
  customFields: z.record(z.string(), z.union([z.string().max(1000), z.number(), z.boolean()])).optional().default({})
});

const publicReaderInputSubmitSchema = z.object({
  pageId: z.string().min(1).max(80),
  readerIdentifier: z.string().trim().max(254).optional(),
  inputType: z.enum(['note', 'feedback', 'form_response']),
  content: z.record(z.string(), z.unknown())
});

const bulkDeleteSchema = z.object({
  ebookIds: z.array(z.string().min(1).max(128)).min(1).max(100)
});

function sanitizeInteractionPayload(
  type: 'link' | 'image' | 'text' | 'video' | 'audio' | 'web',
  rawPayload: Record<string, unknown>
): Record<string, unknown> {
  const payload = rawPayload || {};
  if (type === 'link') {
    const pageNumber = payload.pageNumber !== undefined && payload.pageNumber !== null ? Number(payload.pageNumber) : undefined;
    const url = payload.url ? sanitizeLinkUrl(payload.url) : undefined;
    if (!url && (!pageNumber || !Number.isInteger(pageNumber) || pageNumber < 1)) {
      throw new ValidationError('Link interaction requires a valid URL or target pageNumber');
    }
    return {
      label: typeof payload.label === 'string' ? stripHtmlTags(payload.label, 160) : 'Open Link',
      url,
      pageNumber: pageNumber && Number.isInteger(pageNumber) && pageNumber >= 1 ? pageNumber : undefined,
      openInNewTab: payload.openInNewTab !== false,
      accentColor: typeof payload.accentColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(payload.accentColor) ? payload.accentColor : '#0145F2'
    };
  }
  if (type === 'image') {
    const imageUrl = payload.imageUrl ? sanitizeAssetOrHttpsUrl(payload.imageUrl, false) : undefined;
    return {
      imageUrl,
      imagePath: typeof payload.imagePath === 'string' ? payload.imagePath.slice(0, 500) : undefined,
      alt: typeof payload.alt === 'string' ? stripHtmlTags(payload.alt, 200) : 'Interactive image',
      displayMode: payload.displayMode === 'lightbox' ? 'lightbox' : 'inline'
    };
  }
  if (type === 'text') {
    return {
      text: typeof payload.text === 'string' ? stripHtmlTags(payload.text, 2000) : 'Interactive note',
      fontSize: typeof payload.fontSize === 'number' ? Math.max(10, Math.min(48, payload.fontSize)) : 14,
      color: typeof payload.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(payload.color) ? payload.color : '#0A1128',
      backgroundColor:
        typeof payload.backgroundColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(payload.backgroundColor)
          ? payload.backgroundColor
          : '#FFFFFF',
      borderRadius: typeof payload.borderRadius === 'number' ? Math.max(0, Math.min(24, payload.borderRadius)) : 8,
      displayMode: payload.displayMode === 'tooltip' ? 'tooltip' : 'inline'
    };
  }
  if (type === 'video') {
    const videoUrl = payload.videoUrl ? sanitizeAssetOrHttpsUrl(payload.videoUrl, false) : undefined;
    return {
      title: typeof payload.title === 'string' ? stripHtmlTags(payload.title, 160) : 'Video',
      videoUrl,
      videoPath: typeof payload.videoPath === 'string' ? payload.videoPath.slice(0, 500) : undefined,
      autoplay: Boolean(payload.autoplay),
      controls: payload.controls !== false,
      displayMode: payload.displayMode === 'inline' ? 'inline' : 'modal'
    };
  }
  if (type === 'audio') {
    const audioUrl = payload.audioUrl ? sanitizeAssetOrHttpsUrl(payload.audioUrl, false) : undefined;
    return {
      title: typeof payload.title === 'string' ? stripHtmlTags(payload.audioUrl ? payload.title : payload.title || 'Audio', 160) : 'Audio Track',
      audioUrl,
      audioPath: typeof payload.audioPath === 'string' ? payload.audioPath.slice(0, 500) : undefined,
      iconStyle: payload.iconStyle === 'pill' ? 'pill' : 'circle',
      loop: Boolean(payload.loop)
    };
  }
  const webUrl = payload.url ? sanitizeAssetOrHttpsUrl(payload.url, true) : undefined;
  return {
    title: typeof payload.title === 'string' ? stripHtmlTags(payload.title, 160) : 'Embedded Web View',
    url: webUrl,
    displayMode: payload.displayMode === 'inline' ? 'inline' : 'modal'
  };
}

export function assertValidFlipbookId(rawId: unknown): string {
  const id = String(rawId || '');
  if (!isValidIdFormat(id)) {
    throw new ValidationError('Invalid flipbook identifier');
  }
  return id;
}

export function assertValidShareToken(rawToken: unknown): string {
  const token = String(rawToken || '');
  if (!isValidTokenFormat(token)) {
    throw new ValidationError('Invalid share token format');
  }
  return token;
}

export function validateFlipbookWriteBody(rawBody: unknown, isUpdate = false): Record<string, unknown> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  if (body.title !== undefined && (typeof body.title !== 'string' || body.title.trim().length === 0 || body.title.length > 200)) {
    throw new ValidationError('title must be a non-empty string up to 200 characters');
  }
  if (body.visibility !== undefined && (typeof body.visibility !== 'string' || !VALID_VISIBILITIES.has(body.visibility as VisibilityMode))) {
    throw new ValidationError('Invalid visibility value');
  }
  if (body.accessMode !== undefined && (typeof body.accessMode !== 'string' || !VALID_ACCESS_MODES.has(body.accessMode as AccessMode))) {
    throw new ValidationError('Invalid accessMode value');
  }
  if (!isUpdate && body.password !== undefined && body.password !== null && typeof body.password !== 'string') {
    throw new ValidationError('password must be a string');
  }
  return body;
}

export function validateStyleConfigPatch(rawBody: unknown, current: StyleConfig): StyleConfig {
  const parsed = parseWithZod(styleConfigSchema, rawBody);
  return {
    titleCard: {
      ...current.titleCard,
      ...(parsed.titleCard || {}),
      title: parsed.titleCard?.title !== undefined ? stripHtmlTags(parsed.titleCard.title, 200) : current.titleCard.title,
      subtitle:
        parsed.titleCard?.subtitle !== undefined ? stripHtmlTags(parsed.titleCard.subtitle, 300) : current.titleCard.subtitle
    },
    pageEffect: {
      ...current.pageEffect,
      ...(parsed.pageEffect || {})
    },
    background: {
      ...current.background,
      ...(parsed.background || {}),
      imageUrl:
        parsed.background?.imageUrl !== undefined
          ? parsed.background.imageUrl
            ? sanitizeAssetOrHttpsUrl(parsed.background.imageUrl, false)
            : undefined
          : current.background.imageUrl,
      imagePath:
        parsed.background?.imagePath !== undefined
          ? parsed.background.imagePath || undefined
          : current.background.imagePath
    },
    logo: {
      ...current.logo,
      ...(parsed.logo || {}),
      imageUrl:
        parsed.logo?.imageUrl !== undefined
          ? parsed.logo.imageUrl
            ? sanitizeAssetOrHttpsUrl(parsed.logo.imageUrl, false)
            : undefined
          : current.logo.imageUrl,
      imagePath: parsed.logo?.imagePath !== undefined ? parsed.logo.imagePath || undefined : current.logo.imagePath,
      linkUrl:
        parsed.logo?.linkUrl !== undefined
          ? parsed.logo.linkUrl
            ? sanitizeLinkUrl(parsed.logo.linkUrl)
            : undefined
          : current.logo.linkUrl
    },
    controls: {
      ...current.controls,
      ...(parsed.controls || {})
    },
    toc:
      parsed.toc !== undefined
        ? parsed.toc.map((entry) => ({
            ...entry,
            title: stripHtmlTags(entry.title, 160)
          }))
        : current.toc,
    backgroundAudio: {
      ...current.backgroundAudio,
      ...(parsed.backgroundAudio || {}),
      audioUrl:
        parsed.backgroundAudio?.audioUrl !== undefined
          ? parsed.backgroundAudio.audioUrl
            ? sanitizeAssetOrHttpsUrl(parsed.backgroundAudio.audioUrl, false)
            : undefined
          : current.backgroundAudio.audioUrl,
      audioPath:
        parsed.backgroundAudio?.audioPath !== undefined
          ? parsed.backgroundAudio.audioPath || undefined
          : current.backgroundAudio.audioPath
    }
  };
}

export function validatePublishSettingsPatch(rawBody: unknown): {
  title?: string;
  subtitle?: string;
  description?: string;
  slug?: string;
  publishStatus?: PublishStatus;
  visibility?: VisibilityMode;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowAiAssistant?: boolean;
} {
  const parsed = parseWithZod(publishSettingsSchema, rawBody);
  return {
    title: parsed.title !== undefined ? stripHtmlTags(parsed.title, 200) : undefined,
    subtitle: parsed.subtitle !== undefined ? stripHtmlTags(parsed.subtitle, 300) : undefined,
    description: parsed.description !== undefined ? stripHtmlTags(parsed.description, 2000) : undefined,
    slug: parsed.slug,
    publishStatus: parsed.publishStatus || parsed.publish_status,
    visibility: parsed.visibility,
    allowDownload: parsed.allowDownload,
    allowPrint: parsed.allowPrint,
    allowAiAssistant: parsed.allowAiAssistant
  };
}

export function validatePagesManifestPatch(rawBody: unknown): PageManifestItem[] {
  const parsed = parseWithZod(pagesManifestSchema, rawBody);
  const visibleCount = parsed.pages.filter((p) => !p.isHidden).length;
  if (visibleCount === 0) {
    throw new ValidationError('At least one page must remain visible');
  }
  return parsed.pages.map((p) => ({
    ...p,
    label: stripHtmlTags(p.label, 120) || 'Page'
  }));
}

export function validatePasswordConfigPatch(rawBody: unknown): { enabled: boolean; password?: string } {
  const parsed = parseWithZod(passwordConfigSchema, rawBody);
  if (parsed.enabled && (!parsed.password || parsed.password.trim().length < 4)) {
    throw new ValidationError('Password must be at least 4 characters when enabling password protection');
  }
  return {
    enabled: parsed.enabled,
    password: parsed.password?.trim()
  };
}

export function validateLeadFormPatch(rawBody: unknown): LeadFormConfig {
  const parsed = parseWithZod(leadFormConfigSchema, rawBody);
  return {
    ...parsed,
    title: stripHtmlTags(parsed.title, 160),
    description: stripHtmlTags(parsed.description, 500),
    submitButtonLabel: stripHtmlTags(parsed.submitButtonLabel, 80) || 'Submit',
    fields: parsed.fields.map((f) => ({
      ...f,
      label: stripHtmlTags(f.label, 100) || 'Field'
    }))
  };
}

export function validateReaderInputPatch(rawBody: unknown): ReaderInputConfig {
  return parseWithZod(readerInputConfigSchema, rawBody);
}

export function validateCreateInteractionBody(rawBody: unknown) {
  const parsed = parseWithZod(interactionCreateSchema, rawBody);
  return {
    ...parsed,
    payload: sanitizeInteractionPayload(parsed.type, parsed.payload)
  };
}

export function validateUpdateInteractionBody(
  rawBody: unknown,
  interactionType: 'link' | 'image' | 'text' | 'video' | 'audio' | 'web'
) {
  const parsed = parseWithZod(interactionUpdateSchema, rawBody);
  return {
    ...parsed,
    payload: parsed.payload !== undefined ? sanitizeInteractionPayload(interactionType, parsed.payload) : undefined
  };
}

export function validatePublicLeadBody(rawBody: unknown) {
  const parsed = parseWithZod(publicLeadSubmitSchema, rawBody);
  const cleanCustom: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(parsed.customFields || {})) {
    cleanCustom[stripHtmlTags(k, 80)] = typeof v === 'string' ? stripHtmlTags(v, 500) : v;
  }
  const email = parsed.email || '';
  const fullName = stripHtmlTags(parsed.fullName || parsed.name || '', 120);
  if (!email && Object.keys(cleanCustom).length === 0) {
    throw new ValidationError('Email or lead form response is required');
  }
  return {
    email,
    fullName,
    pageNumber: parsed.pageNumber,
    customFields: cleanCustom
  };
}

export function validatePublicReaderInputBody(rawBody: unknown) {
  const parsed = parseWithZod(publicReaderInputSubmitSchema, rawBody);
  const cleanContent: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(parsed.content || {})) {
    cleanContent[stripHtmlTags(k, 80)] = typeof v === 'string' ? stripHtmlTags(v, 2000) : v;
  }
  return {
    pageId: parsed.pageId,
    readerIdentifier: parsed.readerIdentifier ? stripHtmlTags(parsed.readerIdentifier, 254) : undefined,
    inputType: parsed.inputType,
    content: cleanContent
  };
}

export function validateBulkDeleteBody(rawBody: unknown): string[] {
  const parsed = parseWithZod(bulkDeleteSchema, rawBody);
  for (const id of parsed.ebookIds) {
    assertValidFlipbookId(id);
  }
  return parsed.ebookIds;
}

export function validateCreateShareLinkBody(rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== '') {
    if (typeof body.expiresAt !== 'string' || !isValidIsoTimestamp(body.expiresAt)) {
      throw new ValidationError('Invalid expiresAt timestamp');
    }
  }
  if (body.maxViews !== undefined && body.maxViews !== null) {
    if (typeof body.maxViews !== 'number' || !Number.isInteger(body.maxViews) || body.maxViews < 1 || body.maxViews > 1_000_000) {
      throw new ValidationError('maxViews must be a positive integer up to 1,000,000');
    }
  }
  if (body.passcode !== undefined && body.passcode !== null && typeof body.passcode !== 'string') {
    throw new ValidationError('passcode must be a string');
  }
  return {
    label: typeof body.label === 'string' ? body.label : undefined,
    requireLogin: Boolean(body.requireLogin),
    passcode: typeof body.passcode === 'string' ? body.passcode : undefined,
    expiresAt: typeof body.expiresAt === 'string' && body.expiresAt ? body.expiresAt : null,
    maxViews: typeof body.maxViews === 'number' ? body.maxViews : null,
    allowDownload: typeof body.allowDownload === 'boolean' ? body.allowDownload : undefined,
    allowPrint: typeof body.allowPrint === 'boolean' ? body.allowPrint : undefined,
    allowAiAssistant: typeof body.allowAiAssistant === 'boolean' ? body.allowAiAssistant : undefined
  };
}

export function validateCreateGrantBody(rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const granteeEmail = typeof body.granteeEmail === 'string' ? body.granteeEmail.trim() : '';
  const granteeUserId = typeof body.granteeUserId === 'string' ? body.granteeUserId.trim() : '';
  const granteeGroupId = typeof body.granteeGroupId === 'string' ? body.granteeGroupId.trim() : '';
  if (!granteeEmail && !granteeUserId && !granteeGroupId) {
    throw new ValidationError('granteeEmail, granteeUserId, or granteeGroupId is required');
  }
  if (granteeEmail && !isValidEmailFormat(granteeEmail)) {
    throw new ValidationError('Invalid granteeEmail format');
  }
  if (granteeUserId && !isValidIdFormat(granteeUserId)) {
    throw new ValidationError('Invalid granteeUserId format');
  }
  return {
    granteeEmail: granteeEmail || null,
    granteeUserId: granteeUserId || null,
    granteeGroupId: granteeGroupId || null,
    expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : null
  };
}

export function validateLeadBody(rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().slice(0, 254) : '';
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
  const pageNumber = Number(body.pageNumber) || 1;
  if (!email || !isValidEmailFormat(email)) {
    throw new ValidationError('Valid email is required');
  }
  return { email, name, pageNumber };
}
