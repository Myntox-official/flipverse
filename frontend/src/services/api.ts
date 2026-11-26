import type {
  AccountStatus,
  AnalyticsEvent,
  AppRole,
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
import type { ConversionJobStatus, PresignedUploadResponse } from '../types/api';
import type {
  BillingInterval,
  BillingOverviewResponse,
  DynamicPlanRecord
} from '../types/auth.types';
import { authFetch } from './rbacApi';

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

export const api = {
  async getFlipbooks(filter?: string, search?: string, sort?: string, mine?: boolean): Promise<Flipbook[]> {
    const params = new URLSearchParams();
    if (filter) params.append('filter', filter);
    if (search) params.append('search', search);
    if (sort) params.append('sort', sort);
    if (mine) params.append('mine', 'true');

    const res = await authFetch(`${API_BASE}/ebooks?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`Failed to load ebooks: ${res.statusText}`);
    }
    return (await res.json()) as Flipbook[];
  },

  async getFlipbookById(id: string): Promise<Flipbook> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(`Ebook not found: ${res.statusText}`);
    }
    return (await res.json()) as Flipbook;
  },

  async createFlipbook(flipbook: Partial<Flipbook>): Promise<Flipbook> {
    const res = await authFetch(`${API_BASE}/ebooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(flipbook)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to create ebook: ${res.statusText}`);
    }
    return (await res.json()) as Flipbook;
  },

  async updateFlipbook(id: string, updates: Partial<Flipbook>): Promise<Flipbook> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update ebook: ${res.statusText}`);
    }
    return (await res.json()) as Flipbook;
  },

  async deleteFlipbook(id: string): Promise<boolean> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to delete ebook: ${res.statusText}`);
    }
    return true;
  },

  async duplicateFlipbook(id: string): Promise<Flipbook> {
    const res = await authFetch(`${API_BASE}/flipbooks/${encodeURIComponent(id)}/duplicate`, { method: 'POST' });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to duplicate ebook: ${res.statusText}`);
    }
    return (await res.json()) as Flipbook;
  },

  async getUser(): Promise<User> {
    const res = await authFetch(`${API_BASE}/auth/me`);
    if (!res.ok) {
      throw new Error(`Failed to fetch user: ${res.statusText}`);
    }
    const data = (await res.json()) as { user?: User };
    if (!data.user) throw new Error('User not authenticated');
    return data.user;
  },

  async getPlans(): Promise<Record<PlanTier, PlanLimits>> {
    const res = await authFetch(`${API_BASE}/plans`);
    if (!res.ok) {
      throw new Error(`Failed to fetch plans: ${res.statusText}`);
    }
    return (await res.json()) as Record<PlanTier, PlanLimits>;
  },

  async upgradePlan(tier: PlanTier, billingCycle: 'monthly' | 'annual', role?: AppRole): Promise<User> {
    const res = await authFetch(`${API_BASE}/subscription/upgrade`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier, billingCycle, role })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to upgrade subscription: ${res.statusText}`);
    }
    const data = (await res.json()) as { user: User };
    return data.user;
  },

  async recordAnalytics(event: Partial<AnalyticsEvent> & { orgId?: string }): Promise<void> {
    try {
      const payload = JSON.stringify(event);
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'application/json' });
        if (navigator.sendBeacon(`${API_BASE}/analytics/ingest`, blob)) {
          return;
        }
      }
      await authFetch(`${API_BASE}/analytics/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true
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
    const res = await authFetch(`${API_BASE}/uploads/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, contentType, orgId })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to presign upload: ${res.statusText}`);
    }
    return (await res.json()) as PresignedUploadResponse;
  },

  async enqueueConversion(
    flipbookId: string,
    r2SourceKey: string,
    orgId?: string
  ): Promise<{ job: ConversionJobStatus }> {
    const res = await authFetch(`${API_BASE}/flipbooks/${encodeURIComponent(flipbookId)}/enqueue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ r2SourceKey, orgId })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to enqueue conversion: ${res.statusText}`);
    }
    return (await res.json()) as { job: ConversionJobStatus };
  },

  async getJobStatus(jobId: string): Promise<{ job: ConversionJobStatus }> {
    const res = await authFetch(`${API_BASE}/jobs/${encodeURIComponent(jobId)}`);
    if (!res.ok) throw new Error(`Failed to fetch job status: ${res.statusText}`);
    return (await res.json()) as { job: ConversionJobStatus };
  },

  async listOrganizations(): Promise<{ organizations: Organization[] }> {
    const res = await authFetch(`${API_BASE}/orgs`);
    if (!res.ok) return { organizations: [] };
    return (await res.json()) as { organizations: Organization[] };
  },

  async createOrganization(name: string, slug?: string): Promise<{ organization: Organization }> {
    const res = await authFetch(`${API_BASE}/orgs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, slug })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to create organization: ${res.statusText}`);
    }
    return (await res.json()) as { organization: Organization };
  },

  async listOrgMembers(orgId: string): Promise<{ members: OrgMemberSummary[] }> {
    const res = await authFetch(`${API_BASE}/orgs/${encodeURIComponent(orgId)}/members`);
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to load members: ${res.statusText}`);
    }
    return (await res.json()) as { members: OrgMemberSummary[] };
  },

  async addOrgMember(
    orgId: string,
    identifier: string,
    role: ManagedOrgRole
  ): Promise<{ member: OrgMemberSummary }> {
    const res = await authFetch(`${API_BASE}/orgs/${encodeURIComponent(orgId)}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, role })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to add member: ${res.statusText}`);
    }
    return (await res.json()) as { member: OrgMemberSummary };
  },

  async updateOrgMemberRole(orgId: string, memberUserId: string, role: ManagedOrgRole): Promise<void> {
    const res = await authFetch(
      `${API_BASE}/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberUserId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role })
      }
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update role: ${res.statusText}`);
    }
  },

  async updateOrgMemberStatus(orgId: string, memberUserId: string, status: AccountStatus): Promise<void> {
    const res = await authFetch(
      `${API_BASE}/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberUserId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      }
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update member status: ${res.statusText}`);
    }
  },

  async removeOrgMember(orgId: string, memberUserId: string): Promise<void> {
    const res = await authFetch(
      `${API_BASE}/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberUserId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to remove member: ${res.statusText}`);
    }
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
    const res = await authFetch(`${API_BASE}/developer/keys/${encodeURIComponent(keyId)}${query}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(`Failed to revoke API key: ${res.statusText}`);
  },

  async createApiKey(payload: {
    orgId?: string;
    name: string;
    scopes?: string[];
  }): Promise<{ id?: string; name?: string; apiKey: string; prefix: string; scopes: string[] }> {
    const res = await authFetch(`${API_BASE}/developer/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`Failed to create API key: ${res.statusText}`);
    return (await res.json()) as { id?: string; name?: string; apiKey: string; prefix: string; scopes: string[] };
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
    const res = await authFetch(`${API_BASE}/developer/webhooks/${encodeURIComponent(webhookId)}${query}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(`Failed to delete webhook: ${res.statusText}`);
  },

  async registerWebhook(payload: {
    orgId?: string;
    url: string;
    events?: string[];
  }): Promise<{ webhook: { id: string; url: string; events: string[]; secret: string; active: boolean } }> {
    const res = await authFetch(`${API_BASE}/developer/webhooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`Failed to register webhook: ${res.statusText}`);
    return (await res.json()) as {
      webhook: { id: string; url: string; events: string[]; secret: string; active: boolean };
    };
  },

  async getAnalytics(flipbookId: string) {
    const res = await authFetch(`${API_BASE}/flipbooks/${encodeURIComponent(flipbookId)}/analytics`);
    if (!res.ok) {
      throw new Error(`Failed to load analytics: ${res.statusText}`);
    }
    return await res.json();
  },

  async recordLead(
    flipbookId: string,
    email: string,
    name?: string,
    pageNumber: number = 1
  ): Promise<{ success: boolean; lead: LeadSubmission }> {
    const res = await authFetch(`${API_BASE}/flipbooks/${encodeURIComponent(flipbookId)}/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name, pageNumber })
    });
    if (!res.ok) {
      throw new Error(`Failed to submit lead: ${res.statusText}`);
    }
    return await res.json();
  },

  async getLeads(flipbookId: string): Promise<LeadSubmission[]> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(flipbookId)}/leads`);
    if (!res.ok) {
      return [];
    }
    return await res.json();
  },

  async exportLeadsCsv(flipbookId: string): Promise<string> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(flipbookId)}/leads?format=csv`);
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to export leads: ${res.statusText}`);
    }
    return await res.text();
  },

  async bulkDeleteFlipbooks(ebookIds: string[]): Promise<{ deletedIds: string[]; deletedCount: number }> {
    const res = await authFetch(`${API_BASE}/ebooks/bulk-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ebookIds })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to delete selected ebooks: ${res.statusText}`);
    }
    return (await res.json()) as { deletedIds: string[]; deletedCount: number };
  },

  async getEditorPayload(ebookId: string): Promise<EditorPayload> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/editor`);
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to load editor workspace: ${res.statusText}`);
    }
    return (await res.json()) as EditorPayload;
  },

  async patchStyleConfig(
    ebookId: string,
    styleConfig: Partial<StyleConfig>
  ): Promise<{ flipbook: Flipbook; styleConfig: StyleConfig }> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/style`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(styleConfig)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to save style settings: ${res.statusText}`);
    }
    return (await res.json()) as { flipbook: Flipbook; styleConfig: StyleConfig };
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
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/publish-settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update publish settings: ${res.statusText}`);
    }
    return (await res.json()) as Flipbook;
  },

  async patchPagesManifest(
    ebookId: string,
    pages: PageManifestItem[]
  ): Promise<{ flipbook: Flipbook; pageManifest: PageManifestItem[] }> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/pages`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pages })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update pages: ${res.statusText}`);
    }
    return (await res.json()) as { flipbook: Flipbook; pageManifest: PageManifestItem[] };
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
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/replace-pdf`, {
      method: 'POST',
      body: form
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to replace PDF: ${res.statusText}`);
    }
    return (await res.json()) as Flipbook;
  },

  async patchPasswordConfig(
    ebookId: string,
    enabled: boolean,
    password?: string
  ): Promise<{ passwordProtected: boolean; flipbook: Flipbook }> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled, password })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update password protection: ${res.statusText}`);
    }
    return (await res.json()) as { passwordProtected: boolean; flipbook: Flipbook };
  },

  async patchLeadFormConfig(
    ebookId: string,
    leadFormConfig: LeadFormConfig
  ): Promise<{ leadFormConfig: LeadFormConfig; flipbook: Flipbook }> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/lead-form`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(leadFormConfig)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update lead form: ${res.statusText}`);
    }
    return (await res.json()) as { leadFormConfig: LeadFormConfig; flipbook: Flipbook };
  },

  async patchReaderInputConfig(
    ebookId: string,
    readerInputConfig: ReaderInputConfig
  ): Promise<{ readerInputConfig: ReaderInputConfig; flipbook: Flipbook }> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/reader-input`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(readerInputConfig)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update reader input settings: ${res.statusText}`);
    }
    return (await res.json()) as { readerInputConfig: ReaderInputConfig; flipbook: Flipbook };
  },

  async getReaderInputs(ebookId: string): Promise<FlipbookReaderInput[]> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/reader-inputs`);
    if (!res.ok) {
      return [];
    }
    return (await res.json()) as FlipbookReaderInput[];
  },

  async createInteraction(
    ebookId: string,
    payload: Omit<FlipbookInteraction, 'id' | 'ebookId' | 'createdAt' | 'updatedAt'>
  ): Promise<FlipbookInteraction> {
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to create interaction: ${res.statusText}`);
    }
    return (await res.json()) as FlipbookInteraction;
  },

  async updateInteraction(
    ebookId: string,
    interactionId: string,
    payload: Partial<Pick<FlipbookInteraction, 'pageId' | 'xPct' | 'yPct' | 'wPct' | 'hPct' | 'zIndex' | 'payload'>>
  ): Promise<FlipbookInteraction> {
    const res = await authFetch(
      `${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/interactions/${encodeURIComponent(interactionId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to update interaction: ${res.statusText}`);
    }
    return (await res.json()) as FlipbookInteraction;
  },

  async deleteInteraction(ebookId: string, interactionId: string): Promise<void> {
    const res = await authFetch(
      `${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/interactions/${encodeURIComponent(interactionId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to delete interaction: ${res.statusText}`);
    }
  },

  async uploadEditorAsset(
    ebookId: string,
    file: File,
    kind: 'background' | 'logo' | 'audio' | 'interaction'
  ): Promise<{ url: string; path: string; size: number; contentType: string }> {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    const res = await authFetch(`${API_BASE}/ebooks/${encodeURIComponent(ebookId)}/assets`, {
      method: 'POST',
      body: form
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to upload asset: ${res.statusText}`);
    }
    return (await res.json()) as { url: string; path: string; size: number; contentType: string };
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
    const res = await authFetch(`${API_BASE}/shared/${encodeURIComponent(shareToken)}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to submit lead: ${res.statusText}`);
    }
    return (await res.json()) as { success: boolean; lead: LeadSubmission };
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
    const res = await authFetch(`${API_BASE}/shared/${encodeURIComponent(shareToken)}/reader-inputs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Failed to submit reader feedback: ${res.statusText}`);
    }
    return (await res.json()) as { success: boolean; input: FlipbookReaderInput };
  },

  async getBillingPlans(): Promise<DynamicPlanRecord[]> {
    const res = await fetch(`${API_BASE}/billing/plans`);
    if (!res.ok) throw new Error('Failed to load billing plans');
    const data = (await res.json()) as { plans?: DynamicPlanRecord[] };
    return data.plans || [];
  },

  async getBillingOverview(): Promise<BillingOverviewResponse> {
    const res = await authFetch(`${API_BASE}/billing/overview`);
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Failed to load billing overview');
    }
    return (await res.json()) as BillingOverviewResponse;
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
    const res = await authFetch(`${API_BASE}/billing/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan, interval })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Failed to initialize Razorpay subscription');
    }
    return (await res.json()) as {
      subscriptionId: string;
      keyId: string;
      shortUrl: string | null;
      plan: PlanTier;
      interval: BillingInterval;
      userEmail: string;
      userName: string;
    };
  },

  async verifyBillingPayment(payload: {
    razorpay_payment_id: string;
    razorpay_subscription_id: string;
    razorpay_signature: string;
  }): Promise<{ verified: boolean; plan: PlanTier; role: AppRole; billingStatus: string; subscriptionId: string }> {
    const res = await authFetch(`${API_BASE}/billing/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Failed to verify Razorpay payment');
    }
    return (await res.json()) as {
      verified: boolean;
      plan: PlanTier;
      role: AppRole;
      billingStatus: string;
      subscriptionId: string;
    };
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
    const res = await authFetch(`${API_BASE}/billing/change-plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan, interval })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Failed to change subscription plan');
    }
    return (await res.json()) as {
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
    };
  },

  async cancelBillingSubscription(
    cancelAtCycleEnd = true
  ): Promise<{ cancelled: boolean; cancelAtCycleEnd: boolean; plan: PlanTier; role: AppRole; billingStatus: string }> {
    const res = await authFetch(`${API_BASE}/billing/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cancelAtCycleEnd })
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Failed to cancel subscription');
    }
    return (await res.json()) as {
      cancelled: boolean;
      cancelAtCycleEnd: boolean;
      plan: PlanTier;
      role: AppRole;
      billingStatus: string;
    };
  }
};
