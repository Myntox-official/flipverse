import type {
  AccountStatus,
  AnalyticsEvent,
  AppRole,
  Category,
  Collection,
  CollectionColor,
  CollectionListResponse,
  EditorPayload,
  Flipbook,
  FlipbookInteraction,
  FlipbookPage,
  FlipbookReaderInput,
  LeadFormConfig,
  ManagedOrgRole,
  OrgMemberSummary,
  Organization,
  PageManifestItem,
  PlanLimits,
  PlanTier,
  PublishStatus,
  ReaderInputConfig,
  ReaderInputType,
  StyleConfig,
  User,
  VisibilityMode
} from '../types';
import type { ConversionJobStatus, PresignedUploadResponse, PrivacyExportJob } from '../types/api';
import type {
  BillingInterval,
  BillingOverviewResponse,
  DynamicPlanRecord
} from '../types/auth.types';
import { resolveApiUrl, type ResilientFetchOptions } from './httpClient';
import { authFetch, ensureOkOrThrow, parseJsonOrThrow } from './rbacApi';
import { detectDeviceType } from '../utils/telemetry';
import { normalizeFlipbookPayload } from '../utils/flipbookMerge';

const API_BASE = '/api';

export interface LeadSubmission {
  id: string;
  flipbookId: string;
  shareToken?: string | null;
  email: string;
  name?: string;
  customFields?: Record<string, unknown>;
  pageNumber: number;
  submittedAt: string;
}

async function requestJson<T>(endpoint: string, init?: ResilientFetchOptions): Promise<T> {
  const res = await authFetch(endpoint, init);
  return parseJsonOrThrow<T>(res, endpoint);
}

async function requestVoid(endpoint: string, init?: ResilientFetchOptions): Promise<void> {
  const res = await authFetch(endpoint, init);
  await ensureOkOrThrow(res, endpoint);
}

function jsonBody(method: string, payload: unknown, extraHeaders?: Record<string, string>): ResilientFetchOptions {
  return {
    method,
    headers: { 'Content-Type': 'application/json', ...(extraHeaders || {}) },
    body: JSON.stringify(payload)
  };
}

const FLIPBOOKS_CACHE_KEY = 'fv:swr:flipbooks:v1';
const PLANS_CACHE_KEY = 'fv:swr:plans:v1';
let cachedFlipbooksScope = 'anon';
let memFlipbooksCache: Flipbook[] | null = null;
let memPlansCache: Record<PlanTier, PlanLimits> | null = null;
let plansInFlight: Promise<Record<PlanTier, PlanLimits>> | null = null;
let billingPlansCache: { data: DynamicPlanRecord[]; expiresAt: number } | null = null;
let billingPlansInFlight: Promise<DynamicPlanRecord[]> | null = null;

function flipbooksStorageKey(): string {
  return `${FLIPBOOKS_CACHE_KEY}:${cachedFlipbooksScope}`;
}

export function setCachedFlipbooksScope(userId: string | null): void {
  const nextScope = userId ? userId : 'anon';
  if (nextScope !== cachedFlipbooksScope) {
    memFlipbooksCache = null;
    cachedFlipbooksScope = nextScope;
  }
}

export function getCachedFlipbooks(): Flipbook[] | null {
  if (memFlipbooksCache) return memFlipbooksCache;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(flipbooksStorageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Flipbook[];
    if (Array.isArray(parsed)) {
      const normalized = parsed.map(normalizeFlipbookPayload);
      memFlipbooksCache = normalized;
      return normalized;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function setCachedFlipbooks(books: Flipbook[]): void {
  memFlipbooksCache = books;
  if (typeof window === 'undefined') return;
  try {
    // Strip heavy base64 page arrays from sessionStorage cache while keeping cover + metadata for instant SWR paint.
    const slim = books.slice(0, 24).map((b) => ({
      ...b,
      pages: b.pages?.slice(0, 1).map((p) => ({
        ...p,
        imageUrl: p.imageUrl?.startsWith('data:') ? '' : p.imageUrl
      })) || []
    }));
    window.sessionStorage.setItem(flipbooksStorageKey(), JSON.stringify(slim));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCachedFlipbooks(): void {
  memFlipbooksCache = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(FLIPBOOKS_CACHE_KEY);
    window.sessionStorage.removeItem(flipbooksStorageKey());
  } catch {
    // Ignore storage errors
  }
}

export function getCachedPlans(): Record<PlanTier, PlanLimits> | null {
  if (memPlansCache) return memPlansCache;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PLANS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<PlanTier, PlanLimits>;
    if (parsed && typeof parsed === 'object') {
      memPlansCache = parsed;
      return parsed;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function setCachedPlans(plans: Record<PlanTier, PlanLimits>): void {
  memPlansCache = plans;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PLANS_CACHE_KEY, JSON.stringify(plans));
  } catch {
    // Ignore storage quota errors
  }
}

export const api = {
  async getFlipbooks(filter?: string, search?: string, sort?: string, mine?: boolean): Promise<Flipbook[]> {
    const params = new URLSearchParams();
    if (filter) params.append('filter', filter);
    if (search) params.append('search', search);
    if (sort) params.append('sort', sort);
    if (mine) params.append('mine', 'true');
    const books = (await requestJson<Flipbook[]>(`${API_BASE}/ebooks?${params.toString()}`)).map(
      normalizeFlipbookPayload
    );
    if (!filter && !search && !sort) {
      setCachedFlipbooks(books);
    }
    return books;
  },

  async getFlipbookById(id: string): Promise<Flipbook> {
    return normalizeFlipbookPayload(
      await requestJson<Flipbook>(`${API_BASE}/ebooks/${encodeURIComponent(id)}`)
    );
  },

  async createFlipbook(flipbook: Partial<Flipbook>): Promise<Flipbook> {
    return normalizeFlipbookPayload(
      await requestJson<Flipbook>(`${API_BASE}/ebooks`, jsonBody('POST', flipbook))
    );
  },

  async updateFlipbook(id: string, updates: Partial<Flipbook>, expectedVersion?: number): Promise<Flipbook> {
    const ver = expectedVersion ?? updates.version;
    const headers: Record<string, string> | undefined =
      typeof ver === 'number' && ver > 0 ? { 'If-Match': `"v${ver}"` } : undefined;
    return normalizeFlipbookPayload(
      await requestJson<Flipbook>(`${API_BASE}/ebooks/${encodeURIComponent(id)}`, jsonBody('PUT', updates, headers))
    );
  },

  async deleteFlipbook(id: string): Promise<boolean> {
    await requestVoid(`${API_BASE}/ebooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  },

  async duplicateFlipbook(id: string): Promise<Flipbook> {
    return normalizeFlipbookPayload(
      await requestJson<Flipbook>(`${API_BASE}/flipbooks/${encodeURIComponent(id)}/duplicate`, { method: 'POST' })
    );
  },

  async getUser(): Promise<User> {
    const data = await requestJson<{ user?: User }>(`${API_BASE}/auth/me`);
    if (!data.user) {
      throw new Error('User not authenticated');
    }
    return data.user;
  },

  async getPlans(): Promise<Record<PlanTier, PlanLimits>> {
    if (memPlansCache) return memPlansCache;
    if (!plansInFlight) {
      plansInFlight = requestJson<Record<PlanTier, PlanLimits>>(`${API_BASE}/plans`)
        .then((plans) => {
          setCachedPlans(plans);
          return plans;
        })
        .finally(() => {
          plansInFlight = null;
        });
    }
    return plansInFlight;
  },

  async upgradePlan(tier: PlanTier, billingCycle: 'monthly' | 'annual', role?: AppRole): Promise<User> {
    return requestJson<User>(`${API_BASE}/subscription/upgrade`, jsonBody('POST', { tier, billingCycle, role }));
  },

  async recordAnalytics(event: Partial<AnalyticsEvent> & { orgId?: string }): Promise<void> {
    try {
      const payload = JSON.stringify({
        ...event,
        device: event.device || detectDeviceType()
      });
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'application/json' });
        if (navigator.sendBeacon(String(resolveApiUrl(`${API_BASE}/analytics/ingest`)), blob)) {
          return;
        }
      }
      await authFetch(`${API_BASE}/analytics/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
        skipAuthRefresh: true
      });
    } catch (e) {
      console.warn('Analytics tracking error:', e);
    }
  },

  async presignUpload(
    filename: string,
    contentType: string = 'application/pdf',
    orgId?: string
  ): Promise<PresignedUploadResponse> {
    return requestJson<PresignedUploadResponse>(
      `${API_BASE}/uploads/presign`,
      jsonBody('POST', { filename, contentType, orgId })
    );
  },

  async uploadFile(file: File): Promise<{
    success: boolean;
    file: { originalName: string; filename: string; size: number; mimetype: string; url: string; storageProvider: string };
  }> {
    const form = new FormData();
    form.append('file', file);
    return requestJson(`${API_BASE}/upload`, {
      method: 'POST',
      body: form,
      timeoutMs: 120_000
    });
  },

  async uploadPdfToR2(
    file: File,
    orgId?: string
  ): Promise<{ r2Key: string; flipbookId?: string }> {
    try {
      const presignRes = await this.presignUpload(file.name, 'application/pdf', orgId);
      if (presignRes?.presigned?.uploadUrl) {
        const putRes = await fetch(presignRes.presigned.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/pdf' },
          body: file
        });
        if (putRes.ok) {
          return { r2Key: presignRes.r2Key, flipbookId: presignRes.flipbookId };
        }
      }
    } catch {
      // Presigned direct PUT failed (e.g. R2 CORS); fall back to backend /api/upload -> R2.
    }
    const uploaded = await this.uploadFile(file);
    return { r2Key: uploaded.file.filename };
  },

  async enqueueConversion(
    flipbookId: string,
    r2SourceKey: string,
    orgId?: string
  ): Promise<{ job: ConversionJobStatus }> {
    return requestJson<{ job: ConversionJobStatus }>(
      `${API_BASE}/flipbooks/${encodeURIComponent(flipbookId)}/enqueue`,
      jsonBody('POST', { r2SourceKey, orgId })
    );
  },

  async getJobStatus(jobId: string): Promise<{ job: ConversionJobStatus }> {
    return requestJson<{ job: ConversionJobStatus }>(`${API_BASE}/jobs/${encodeURIComponent(jobId)}`);
  },

  async listOrganizations(): Promise<{ organizations: Organization[] }> {
    const res = await authFetch(`${API_BASE}/orgs`);
    if (!res.ok) return { organizations: [] };
    return (await res.json()) as { organizations: Organization[] };
  },

  async createOrganization(name: string, slug?: string): Promise<{ organization: Organization }> {
    return requestJson<{ organization: Organization }>(`${API_BASE}/orgs`, jsonBody('POST', { name, slug }));
  },

  async listOrgMembers(orgId: string): Promise<{ members: OrgMemberSummary[] }> {
    return requestJson<{ members: OrgMemberSummary[] }>(`${API_BASE}/orgs/${encodeURIComponent(orgId)}/members`);
  },

  async addOrgMember(
    orgId: string,
    identifier: string,
    role: ManagedOrgRole
  ): Promise<{ member: OrgMemberSummary }> {
    return requestJson<{ member: OrgMemberSummary }>(
      `${API_BASE}/orgs/${encodeURIComponent(orgId)}/members`,
      jsonBody('POST', { identifier, role })
    );
  },

  async updateOrgMemberRole(orgId: string, memberUserId: string, role: ManagedOrgRole): Promise<void> {
    await requestVoid(
      `${API_BASE}/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberUserId)}`,
      jsonBody('PATCH', { role })
    );
  },

  async updateOrgMemberStatus(orgId: string, memberUserId: string, status: AccountStatus): Promise<void> {
    await requestVoid(
      `${API_BASE}/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberUserId)}/status`,
      jsonBody('PATCH', { status })
    );
  },

  async removeOrgMember(orgId: string, memberUserId: string): Promise<void> {
    await requestVoid(
      `${API_BASE}/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberUserId)}`,
      { method: 'DELETE' }
    );
  },

  async listWorkspaceInvitations(workspaceId: string): Promise<{
    invitations: Array<{
      id: string;
      email: string;
      role: 'editor' | 'viewer';
      status: string;
      expiresAt: string;
      createdAt: string;
    }>;
    seatLimit: number;
    activeSeats: number;
    pendingInvites: number;
  }> {
    return requestJson(`${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/invitations`);
  },

  async createWorkspaceInvitation(
    workspaceId: string,
    email: string,
    role: 'editor' | 'viewer'
  ): Promise<{ invitation: { id: string; email: string; role: string; status: string }; acceptUrl: string }> {
    return requestJson(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      jsonBody('POST', { email, role })
    );
  },

  async resendWorkspaceInvitation(workspaceId: string, inviteId: string): Promise<{ acceptUrl: string }> {
    return requestJson(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(inviteId)}/resend`,
      { method: 'POST' }
    );
  },

  async revokeWorkspaceInvitation(workspaceId: string, inviteId: string): Promise<void> {
    await requestVoid(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(inviteId)}`,
      { method: 'DELETE' }
    );
  },

  async transferWorkspaceAdmin(workspaceId: string, targetUserId: string): Promise<void> {
    await requestVoid(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/transfer-admin`,
      jsonBody('POST', { targetUserId })
    );
  },

  async listOrgAuditLogs(
    orgId: string,
    limit: number = 25,
    offset: number = 0
  ): Promise<{
    logs: Array<{
      id: string;
      orgId?: string | null;
      actorId?: string | null;
      actorRole?: string | null;
      action: string;
      targetType?: string | null;
      targetId?: string | null;
      metadata?: Record<string, unknown>;
      createdAt: string;
    }>;
    total: number;
  }> {
    const res = await authFetch(`${API_BASE}/orgs/${encodeURIComponent(orgId)}/audit-logs?limit=${limit}&offset=${offset}`);
    if (!res.ok) return { logs: [], total: 0 };
    return (await res.json()) as {
      logs: Array<{
        id: string;
        orgId?: string | null;
        actorId?: string | null;
        actorRole?: string | null;
        action: string;
        targetType?: string | null;
        targetId?: string | null;
        metadata?: Record<string, unknown>;
        createdAt: string;
      }>;
      total: number;
    };
  },

  async listApiKeys(orgId?: string): Promise<{
    keys: Array<{ id: string; name: string; keyPrefix: string; scopes: string[]; createdAt: string }>;
  }> {
    const query = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    const res = await authFetch(`${API_BASE}/developer/keys${query}`);
    if (!res.ok) return { keys: [] };
    return (await res.json()) as {
      keys: Array<{ id: string; name: string; keyPrefix: string; scopes: string[]; createdAt: string }>;
    };
  },

  async revokeApiKey(keyId: string, orgId?: string): Promise<void> {
    const query = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    await requestVoid(`${API_BASE}/developer/keys/${encodeURIComponent(keyId)}${query}`, { method: 'DELETE' });
  },

  async createApiKey(payload: {
    orgId?: string;
    name: string;
    scopes?: string[];
  }): Promise<{ id?: string; name?: string; apiKey: string; prefix: string; scopes: string[] }> {
    return requestJson(`${API_BASE}/developer/keys`, jsonBody('POST', payload));
  },

  async listWebhooks(orgId?: string): Promise<{
    webhooks: Array<{ id: string; url: string; events: string[]; active: boolean; createdAt: string }>;
  }> {
    const query = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    const res = await authFetch(`${API_BASE}/developer/webhooks${query}`);
    if (!res.ok) return { webhooks: [] };
    return (await res.json()) as {
      webhooks: Array<{ id: string; url: string; events: string[]; active: boolean; createdAt: string }>;
    };
  },

  async deleteWebhook(webhookId: string, orgId?: string): Promise<void> {
    const query = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    await requestVoid(`${API_BASE}/developer/webhooks/${encodeURIComponent(webhookId)}${query}`, { method: 'DELETE' });
  },

  async registerWebhook(payload: {
    orgId?: string;
    url: string;
    events?: string[];
  }): Promise<{ webhook: { id: string; url: string; events: string[]; secret: string; active: boolean } }> {
    return requestJson(`${API_BASE}/developer/webhooks`, jsonBody('POST', payload));
  },

  async getAnalytics(flipbookId: string, days = 14) {
    const qs = days ? `?days=${encodeURIComponent(String(days))}` : '';
    return requestJson(`${API_BASE}/flipbooks/${encodeURIComponent(flipbookId)}/analytics${qs}`);
  },

  async recordLead(
    flipbookId: string,
    email: string,
    name?: string,
    pageNumber: number = 1,
    customFields?: Record<string, string | number | boolean>
  ): Promise<{ success: boolean; lead: LeadSubmission }> {
    return requestJson(
      `${API_BASE}/flipbooks/${encodeURIComponent(flipbookId)}/lead`,
      jsonBody('POST', { email, name, pageNumber, customFields })
    );
  },

  async submitReaderInput(
    flipbookId: string,
    payload: {
      pageId: string;
      readerIdentifier?: string;
      inputType: ReaderInputType;
      content: Record<string, unknown>;
    }
  ): Promise<{ success: boolean; input: FlipbookReaderInput }> {
    return requestJson(
      `${API_BASE}/flipbooks/${encodeURIComponent(flipbookId)}/reader-inputs`,
      jsonBody('POST', payload)
    );
  },

  async getLeads(flipbookId: string): Promise<LeadSubmission[]> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(flipbookId)}/leads`);
    if (!res.ok) return [];
    return (await res.json()) as LeadSubmission[];
  },

  async exportLeadsCsv(flipbookId: string): Promise<string> {
    const endpoint = `${API_BASE}/ebooks/${encodeURIComponent(flipbookId)}/leads?format=csv`;
    const res = await authFetch(endpoint);
    await ensureOkOrThrow(res, endpoint);
    return res.text();
  },

  async bulkDeleteFlipbooks(ebookIds: string[]): Promise<{ deletedIds: string[]; deletedCount: number }> {
    return requestJson(`${API_BASE}/ebooks/bulk-delete`, jsonBody('POST', { ebookIds }));
  },

  async getEditorPayload(ebookId: string): Promise<EditorPayload> {
    return requestJson<EditorPayload>(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/editor`);
  },

  async patchStyleConfig(
    ebookId: string,
    styleConfig: Partial<StyleConfig>
  ): Promise<{ flipbook: Flipbook; styleConfig: StyleConfig }> {
    return requestJson(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/style`, jsonBody('PATCH', styleConfig));
  },

  async patchEditorConfig(
    ebookId: string,
    styleConfig: StyleConfig
  ): Promise<{ flipbook: Flipbook; styleConfig: StyleConfig; editorConfig: StyleConfig }> {
    const payload = {
      version: 2,
      titleCard: {
        showFloatingTitleCard: Boolean(styleConfig.titleCard.visible),
        visible: Boolean(styleConfig.titleCard.visible),
        title: styleConfig.titleCard.title || 'Untitled Publication',
        subtitle: styleConfig.titleCard.subtitle || '',
        alignment: styleConfig.titleCard.position === 'top-center' ? 'center' : 'left',
        cardBackdrop: Boolean(styleConfig.titleCard.showCardBackground)
      },
      pageEffect: {
        mode: styleConfig.pageEffect.mode,
        flipSpeedMs: styleConfig.pageEffect.flipSpeedMs,
        pageTurnSound: Boolean(styleConfig.pageEffect.pageSoundEnabled),
        hardcoverSpine: Boolean(styleConfig.pageEffect.hardCover),
        readingDirection: styleConfig.pageEffect.readingDirection ?? 'ltr',
        paperHardness: styleConfig.pageEffect.paperHardness ?? 'medium',
        paperFinish: styleConfig.pageEffect.paperFinish ?? 'satin'
      },
      background: {
        type: styleConfig.background.type,
        color: styleConfig.background.color,
        gradientFrom: styleConfig.background.gradientFrom,
        gradientTo: styleConfig.background.gradientTo,
        gradientAngle: styleConfig.background.gradientAngle,
        imageAssetId: styleConfig.background.imageAssetId ?? null,
        imageUrl: styleConfig.background.imageUrl ?? '',
        imageFit: styleConfig.background.imageFit ?? 'cover',
        blurPx: styleConfig.background.blurPx ?? 0,
        overlayOpacity: styleConfig.background.overlayOpacity ?? 0
      },
      logo: {
        enabled: Boolean(styleConfig.logo.enabled),
        assetId: styleConfig.logo.assetId ?? null,
        imageUrl: styleConfig.logo.imageUrl ?? '',
        position: styleConfig.logo.position,
        size: styleConfig.logo.size ?? 'md',
        linkUrl: styleConfig.logo.linkUrl ?? ''
      },
      controls: {
        showZoom: Boolean(styleConfig.controls.showZoom),
        showThumbnails: Boolean(styleConfig.controls.showThumbnails),
        showFullscreen: Boolean(styleConfig.controls.showFullscreen),
        showToc: Boolean(styleConfig.controls.showToc ?? true),
        showPageNumbers: Boolean(styleConfig.controls.showPageNumbers ?? styleConfig.controls.showPageCounter),
        showDownload: Boolean(styleConfig.controls.showDownload),
        showPrint: Boolean(styleConfig.controls.showPrint),
        showShare: Boolean(styleConfig.controls.showShare),
        showAudioToggle: Boolean(styleConfig.controls.showAudioToggle ?? styleConfig.controls.showSound),
        autoHideToolbar: Boolean(styleConfig.controls.autoHideToolbar ?? false)
      },
      toc: styleConfig.toc || [],
      backgroundAudio: {
        enabled: Boolean(styleConfig.backgroundAudio.enabled),
        assetId: styleConfig.backgroundAudio.assetId ?? null,
        audioUrl: styleConfig.backgroundAudio.audioUrl ?? '',
        filename: styleConfig.backgroundAudio.filename ?? '',
        durationMs: styleConfig.backgroundAudio.durationMs ?? null,
        volume: styleConfig.backgroundAudio.volume ?? 0.4,
        loop: Boolean(styleConfig.backgroundAudio.loop),
        autoplayOnInteraction: Boolean(styleConfig.backgroundAudio.autoplay)
      }
    };
    return requestJson(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/editor-config`, jsonBody('PATCH', payload));
  },

  async listMediaAssets(kind?: string): Promise<{ assets: import('../types').MediaAsset[] }> {
    const qs = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    return requestJson(`${API_BASE}/media${qs}`);
  },

  async deleteMediaAsset(id: string): Promise<void> {
    await requestJson(`${API_BASE}/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async uploadMediaAsset(
    file: File,
    assetKind: 'logo' | 'background' | 'audio' | 'hotspot_image' | 'hotspot_video',
    options?: {
      durationMs?: number;
      width?: number;
      height?: number;
      onProgress?: (pct: number) => void;
      signal?: AbortSignal;
    }
  ): Promise<{ asset: import('../types').MediaAsset; url: string }> {
    const presign = await requestJson<{
      uploadUrl: string;
      r2Key: string;
      mimeType: string;
      maxBytes: number;
    }>(`${API_BASE}/media/presign`, jsonBody('POST', {
      assetKind,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size
    }));

    if (presign.uploadUrl) {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', presign.uploadUrl, true);
        xhr.setRequestHeader('Content-Type', presign.mimeType);
        if (options?.signal) {
          if (options.signal.aborted) {
            xhr.abort();
            reject(new DOMException('Upload aborted', 'AbortError'));
            return;
          }
          options.signal.addEventListener('abort', () => xhr.abort(), { once: true });
        }
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && options?.onProgress) {
            options.onProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Cloudflare R2 upload failed (${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error('Network error during Cloudflare R2 upload'));
        xhr.onabort = () => reject(new DOMException('Upload aborted', 'AbortError'));
        xhr.send(file);
      });
    }

    return requestJson(`${API_BASE}/media/complete`, jsonBody('POST', {
      assetKind,
      r2Key: presign.r2Key,
      filename: file.name,
      mimeType: presign.mimeType,
      sizeBytes: file.size,
      durationMs: options?.durationMs,
      width: options?.width,
      height: options?.height
    }));
  },

  async patchPublishSettings(
    ebookId: string,
    payload: {
      title?: string;
      subtitle?: string;
      description?: string;
      slug?: string;
      publishStatus?: PublishStatus;
      visibility?: VisibilityMode;
      allowDownload?: boolean;
      allowPrint?: boolean;
      allowAiAssistant?: boolean;
    }
  ): Promise<Flipbook> {
    return normalizeFlipbookPayload(
      await requestJson<Flipbook>(
        `${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/publish-settings`,
        jsonBody('PATCH', payload)
      )
    );
  },

  async patchPagesManifest(
    ebookId: string,
    pages: PageManifestItem[]
  ): Promise<{ flipbook: Flipbook; pageManifest: PageManifestItem[] }> {
    return requestJson(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/pages`, jsonBody('PATCH', { pages }));
  },

  async replacePdf(
    ebookId: string,
    file: File | null,
    pages: FlipbookPage[],
    thumbnailUrl?: string
  ): Promise<Flipbook> {
    const form = new FormData();
    if (file) form.append('file', file);
    form.append('pages', JSON.stringify(pages));
    form.append('sizeBytes', String(file?.size || 0));
    if (thumbnailUrl) form.append('thumbnailUrl', thumbnailUrl);
    return requestJson<Flipbook>(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/replace-pdf`, {
      method: 'POST',
      body: form,
      timeoutMs: 60_000
    });
  },

  async patchPasswordConfig(
    ebookId: string,
    enabled: boolean,
    password?: string
  ): Promise<{ passwordProtected: boolean; flipbook: Flipbook }> {
    return requestJson(
      `${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/password`,
      jsonBody('PATCH', { enabled, password })
    );
  },

  async patchLeadFormConfig(
    ebookId: string,
    leadFormConfig: LeadFormConfig
  ): Promise<{ leadFormConfig: LeadFormConfig; flipbook: Flipbook }> {
    return requestJson(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/lead-form`, jsonBody('PATCH', leadFormConfig));
  },

  async patchReaderInputConfig(
    ebookId: string,
    readerInputConfig: ReaderInputConfig
  ): Promise<{ readerInputConfig: ReaderInputConfig; flipbook: Flipbook }> {
    return requestJson(
      `${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/reader-input`,
      jsonBody('PATCH', readerInputConfig)
    );
  },

  async getReaderInputs(ebookId: string): Promise<FlipbookReaderInput[]> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/reader-inputs`);
    if (!res.ok) return [];
    return (await res.json()) as FlipbookReaderInput[];
  },

  async createInteraction(
    ebookId: string,
    payload: Omit<FlipbookInteraction, 'id' | 'ebookId' | 'createdAt' | 'updatedAt'>
  ): Promise<FlipbookInteraction> {
    return requestJson(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/interactions`, jsonBody('POST', payload));
  },

  async updateInteraction(
    ebookId: string,
    interactionId: string,
    payload: Partial<Pick<FlipbookInteraction, 'pageId' | 'xPct' | 'yPct' | 'wPct' | 'hPct' | 'zIndex' | 'payload'>>
  ): Promise<FlipbookInteraction> {
    return requestJson(
      `${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/interactions/${encodeURIComponent(interactionId)}`,
      jsonBody('PATCH', payload)
    );
  },

  async deleteInteraction(ebookId: string, interactionId: string): Promise<void> {
    await requestVoid(
      `${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/interactions/${encodeURIComponent(interactionId)}`,
      { method: 'DELETE' }
    );
  },

  async uploadEditorAsset(
    ebookId: string,
    file: File,
    kind: 'background' | 'logo' | 'audio' | 'interaction'
  ): Promise<{ url: string; path: string; size: number; contentType: string }> {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    return requestJson(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/assets`, {
      method: 'POST',
      body: form,
      timeoutMs: 45_000
    });
  },

  async submitSharedLead(
    shareToken: string,
    payload: {
      email?: string;
      fullName?: string;
      pageNumber: number;
      customFields?: Record<string, string | number | boolean>;
    }
  ): Promise<{ success: boolean; lead: LeadSubmission }> {
    return requestJson(`${API_BASE}/shared/${encodeURIComponent(shareToken)}/leads`, jsonBody('POST', payload));
  },

  async submitSharedReaderInput(
    shareToken: string,
    payload: {
      pageId: string;
      readerIdentifier?: string;
      inputType: ReaderInputType;
      content: Record<string, unknown>;
    }
  ): Promise<{ success: boolean; input: FlipbookReaderInput }> {
    return requestJson(
      `${API_BASE}/shared/${encodeURIComponent(shareToken)}/reader-inputs`,
      jsonBody('POST', payload)
    );
  },

  async getBillingPlans(): Promise<DynamicPlanRecord[]> {
    if (billingPlansCache && Date.now() < billingPlansCache.expiresAt) {
      return billingPlansCache.data;
    }
    if (!billingPlansInFlight) {
      billingPlansInFlight = requestJson<{ plans?: DynamicPlanRecord[] }>(`${API_BASE}/billing/plans`)
        .then((data) => {
          const plans = data.plans || [];
          billingPlansCache = { data: plans, expiresAt: Date.now() + 60_000 };
          return plans;
        })
        .finally(() => {
          billingPlansInFlight = null;
        });
    }
    return billingPlansInFlight;
  },

  async getBillingOverview(): Promise<BillingOverviewResponse> {
    return requestJson<BillingOverviewResponse>(`${API_BASE}/billing/overview`);
  },

  async createBillingSubscription(
    plan: Exclude<PlanTier, 'free'>,
    interval: BillingInterval
  ): Promise<{
    subscriptionId: string;
    keyId: string;
    shortUrl: string | null;
    plan: PlanTier;
    interval: BillingInterval;
    userEmail: string;
    userName: string;
  }> {
    return requestJson(`${API_BASE}/billing/subscribe`, jsonBody('POST', { plan, interval }));
  },

  async verifyBillingPayment(payload: {
    razorpay_payment_id: string;
    razorpay_subscription_id: string;
    razorpay_signature: string;
  }): Promise<{ verified: boolean; plan: PlanTier; role: AppRole; billingStatus: string; subscriptionId: string }> {
    return requestJson(`${API_BASE}/billing/verify`, jsonBody('POST', payload));
  },

  async changeBillingPlan(
    plan: Exclude<PlanTier, 'free'>,
    interval: BillingInterval
  ): Promise<{
    mode: 'updated' | 'checkout_required';
    plan?: PlanTier;
    role?: AppRole;
    subscriptionId?: string;
    reason?: string;
    checkout?: {
      subscriptionId: string;
      keyId: string;
      shortUrl: string | null;
      plan: PlanTier;
      interval: BillingInterval;
      userEmail: string;
      userName: string;
    };
  }> {
    return requestJson(`${API_BASE}/billing/change-plan`, jsonBody('POST', { plan, interval }));
  },

  async cancelBillingSubscription(
    cancelAtCycleEnd = true
  ): Promise<{ cancelled: boolean; cancelAtCycleEnd: boolean; plan: PlanTier; role: AppRole; billingStatus: string }> {
    return requestJson(`${API_BASE}/billing/cancel`, jsonBody('POST', { cancelAtCycleEnd }));
  },

  async requestPrivacyExport(): Promise<PrivacyExportJob> {
    const data = await requestJson<{ export: PrivacyExportJob }>(`${API_BASE}/privacy/exports`, { method: 'POST' });
    return data.export;
  },

  async listPrivacyExports(): Promise<PrivacyExportJob[]> {
    const data = await requestJson<{ exports: PrivacyExportJob[] }>(`${API_BASE}/privacy/exports`);
    return data.exports || [];
  },

  async getPrivacyExport(exportId: string): Promise<PrivacyExportJob> {
    const data = await requestJson<{ export: PrivacyExportJob }>(
      `${API_BASE}/privacy/exports/${encodeURIComponent(exportId)}`
    );
    return data.export;
  },

  async downloadPrivacyExportBlob(exportId: string): Promise<Blob> {
    const endpoint = `${API_BASE}/privacy/exports/${encodeURIComponent(exportId)}/download`;
    const res = await authFetch(endpoint);
    await ensureOkOrThrow(res, endpoint);
    return res.blob();
  },

  async getCollections(): Promise<CollectionListResponse> {
    return requestJson<CollectionListResponse>(`${API_BASE}/collections`);
  },

  async createCollection(payload: {
    name: string;
    color?: CollectionColor;
    parentId?: string | null;
  }): Promise<Collection> {
    return requestJson<Collection>(`${API_BASE}/collections`, jsonBody('POST', payload));
  },

  async updateCollection(
    id: string,
    payload: { name?: string; color?: CollectionColor; parentId?: string | null }
  ): Promise<Collection> {
    return requestJson<Collection>(
      `${API_BASE}/collections/${encodeURIComponent(id)}`,
      jsonBody('PATCH', payload)
    );
  },

  async deleteCollection(id: string): Promise<void> {
    await requestVoid(`${API_BASE}/collections/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async moveFlipbooksToCollection(
    ebookIds: string[],
    collectionId: string | null
  ): Promise<{ movedCount: number }> {
    return requestJson<{ movedCount: number }>(
      `${API_BASE}/collections/move-ebooks`,
      jsonBody('POST', { ebookIds, collectionId })
    );
  },

  async presignEbookUpload(
    filename: string,
    sizeBytes: number,
    orgId?: string
  ): Promise<{ uploadUrl: string; objectKey: string; ebookId: string; fallbackUploadEndpoint?: string }> {
    return requestJson(
      `${API_BASE}/ebooks/uploads/presign`,
      jsonBody('POST', { filename, contentType: 'application/pdf', sizeBytes, orgId: orgId || '' })
    );
  },

  putFileToR2WithProgress(
    uploadUrl: string,
    file: File,
    onProgress: (pct: number) => void,
    signal?: AbortSignal
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const onAbort = () => {
        xhr.abort();
        reject(new DOMException('Upload cancelled.', 'AbortError'));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable && e.total > 0) {
          onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
        }
      });
      xhr.addEventListener('load', () => {
        signal?.removeEventListener('abort', onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve();
        } else {
          reject(new Error(`Cloudflare R2 upload failed (${xhr.status})`));
        }
      });
      xhr.addEventListener('error', () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Network/CORS error during direct R2 upload'));
      });
      xhr.open('PUT', uploadUrl);
      xhr.setRequestHeader('Content-Type', file.type || 'application/pdf');
      xhr.send(file);
    });
  },

  async completeEbookUpload(payload: {
    ebookId: string;
    objectKey: string;
    filename: string;
    sizeBytes: number;
    orgId?: string;
    collectionId?: string | null;
  }): Promise<{ ebook: Flipbook; jobId: string }> {
    return requestJson(`${API_BASE}/ebooks/uploads/complete`, jsonBody('POST', payload));
  },

  async organizeEbook(
    id: string,
    payload: {
      title?: string;
      description?: string;
      collectionId?: string | null;
      clearCollection?: boolean;
      categoryIds?: string[];
      coverKey?: string;
      status?: 'draft' | 'published';
    }
  ): Promise<Flipbook> {
    return requestJson<Flipbook>(
      `${API_BASE}/ebooks/${encodeURIComponent(id)}/organize`,
      jsonBody('PATCH', payload)
    );
  },

  async getCategories(): Promise<{ categories: Category[] }> {
    return requestJson<{ categories: Category[] }>(`${API_BASE}/categories`);
  },

  async createCategory(name: string, color: CollectionColor = 'blue'): Promise<Category> {
    return requestJson<Category>(`${API_BASE}/categories`, jsonBody('POST', { name, color }));
  },

  async updateCategory(
    id: string,
    payload: { name?: string; color?: CollectionColor }
  ): Promise<Category> {
    return requestJson<Category>(
      `${API_BASE}/categories/${encodeURIComponent(id)}`,
      jsonBody('PATCH', payload)
    );
  },

  async deleteCategory(id: string): Promise<void> {
    await requestVoid(`${API_BASE}/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
};
