import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  buildDefaultPageManifest,
  createDefaultLeadFormConfig,
  createDefaultReaderInputConfig,
  mergeStyleConfig,
  resolvePublishStatus
} from '../config/flipbookDefaults.js';
import { DATA_DIR, isSupabaseConfigured, pgDelete, pgRpc, pgUpsert } from '../db/client.js';
import { logger } from '../lib/logger.js';
import type {
  AnalyticsEvent,
  AuthenticatedUser,
  Flipbook,
  FlipbookInteraction,
  FlipbookReaderInput,
  LeadSubmission,
  PlanTier
} from '../types/index.js';

function toPgFlipbookRow(fb: Flipbook): Record<string, unknown> {
  return {
    id: fb.id,
    user_id: fb.userId || null,
    org_id: fb.orgId || null,
    slug: fb.slug,
    title: fb.title,
    subtitle: fb.subtitle || '',
    description: fb.description || '',
    storage_path: fb.storagePath || null,
    thumbnail_url: fb.thumbnailUrl || null,
    manifest_url: fb.manifestUrl || null,
    r2_prefix: fb.r2Prefix || null,
    processing_status: fb.processingStatus || 'ready',
    pages: fb.pages || [],
    settings: fb.settings || {},
    style_config: fb.styleConfig || mergeStyleConfig(fb),
    page_manifest: fb.pageManifest || buildDefaultPageManifest(fb.pages || []),
    lead_form_config: fb.leadFormConfig || createDefaultLeadFormConfig(),
    reader_input_config: fb.readerInputConfig || createDefaultReaderInputConfig(),
    visibility: fb.visibility || 'private',
    publish_status: resolvePublishStatus(fb),
    access_mode: fb.accessMode || 'public_link',
    allowed_embed_origins: fb.allowedEmbedOrigins || [],
    passcode_hash: fb.passcodeHash || null,
    password_protected: Boolean(fb.passcodeHash || fb.password || fb.status === 'password'),
    disable_download: !(fb.allowDownload ?? true),
    disable_print: !(fb.allowPrint ?? true),
    size_bytes: fb.sizeBytes || 0,
    views: fb.views || 0,
    views_count: fb.viewsCount ?? fb.views ?? 0,
    created_at: fb.createdAt,
    updated_at: fb.updatedAt
  };
}

function normalizeFlipbookRecord(fb: Flipbook): Flipbook {
  const styleConfig = mergeStyleConfig(fb);
  const pageManifest =
    Array.isArray(fb.pageManifest) && fb.pageManifest.length > 0
      ? fb.pageManifest
      : buildDefaultPageManifest(fb.pages || []);
  const leadFormConfig = fb.leadFormConfig || {
    ...createDefaultLeadFormConfig(),
    enabled: Boolean(fb.settings?.leadCapture?.enabled),
    triggerPage: fb.settings?.leadCapture?.promptPage || 2,
    title: fb.settings?.leadCapture?.title || 'Continue Reading',
    description: fb.settings?.leadCapture?.description || ''
  };
  const readerInputConfig = fb.readerInputConfig || createDefaultReaderInputConfig();
  const publishStatus = resolvePublishStatus(fb);
  const viewsCount = Math.max(fb.views || 0, fb.viewsCount || 0);
  return {
    ...fb,
    subtitle: fb.subtitle || styleConfig.titleCard.subtitle || '',
    publishStatus,
    styleConfig,
    pageManifest,
    leadFormConfig,
    readerInputConfig,
    passwordProtected: Boolean(fb.passcodeHash || fb.password || fb.status === 'password' || fb.passwordProtected),
    views: viewsCount,
    viewsCount
  };
}

const STORE_PATH = path.join(DATA_DIR, 'store.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

interface StoreData {
  user: AuthenticatedUser;
  flipbooks: Flipbook[];
  analytics: AnalyticsEvent[];
  leads: LeadSubmission[];
  interactions: FlipbookInteraction[];
  readerInputs: FlipbookReaderInput[];
}

function getInitialStore(): StoreData {
  return {
    user: {
      id: '',
      name: '',
      email: '',
      role: 'viewer',
      plan: 'free',
      isSuspended: false,
      ebooksGeneratedCount: 0,
      storageUsedBytes: 0,
      flipbooksCreated: 0,
      billingCycle: 'annual'
    },
    flipbooks: [],
    analytics: [],
    leads: [],
    interactions: [],
    readerInputs: []
  };
}

class FlipbookRepository {
  private data: StoreData;

  constructor() {
    this.data = this.load();
  }

  private load(): StoreData {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<StoreData>;
        const base = getInitialStore();
        return {
          user: parsed.user || base.user,
          flipbooks: Array.isArray(parsed.flipbooks) ? parsed.flipbooks.map(normalizeFlipbookRecord) : [],
          analytics: Array.isArray(parsed.analytics) ? parsed.analytics : [],
          leads: Array.isArray(parsed.leads) ? parsed.leads : [],
          interactions: Array.isArray(parsed.interactions) ? parsed.interactions : [],
          readerInputs: Array.isArray(parsed.readerInputs) ? parsed.readerInputs : []
        };
      }
    } catch (err: unknown) {
      logger.warn('flipbookRepository', 'Failed to parse store.json, initializing clean store', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
    const initial = getInitialStore();
    this.save(initial);
    return initial;
  }

  private save(data: StoreData = this.data): void {
    try {
      fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
    } catch (err: unknown) {
      logger.error('flipbookRepository', 'Failed to write store.json', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  getUser(): AuthenticatedUser {
    return this.data.user;
  }

  updateUser(updates: Partial<AuthenticatedUser>): AuthenticatedUser {
    this.data.user = { ...this.data.user, ...updates };
    this.save();
    return this.data.user;
  }

  upgradePlan(tier: PlanTier, cycle: 'monthly' | 'annual'): AuthenticatedUser {
    this.data.user.plan = tier;
    this.data.user.billingCycle = cycle;
    this.save();
    return this.data.user;
  }

  listFlipbooks(filter?: string, search?: string, sort?: string): Flipbook[] {
    let result = this.data.flipbooks.map((fb) => this.attachInteractions(fb));

    if (filter && filter !== 'all') {
      result = result.filter((f) => {
        const pub = resolvePublishStatus(f);
        return filter === pub || f.status === filter;
      });
    }

    if (search && search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (f) => f.title.toLowerCase().includes(q) || (f.description && f.description.toLowerCase().includes(q))
      );
    }

    if (sort === 'oldest') {
      result.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (sort === 'views') {
      result.sort((a, b) => (b.viewsCount ?? b.views) - (a.viewsCount ?? a.views));
    } else if (sort === 'title') {
      result.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      result.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }

    return result;
  }

  private attachInteractions(fb: Flipbook): Flipbook {
    const normalized = normalizeFlipbookRecord(fb);
    return {
      ...normalized,
      interactions: this.listInteractionsByBook(fb.id)
    };
  }

  findById(id: string): Flipbook | undefined {
    const found = this.data.flipbooks.find((f) => f.id === id);
    return found ? this.attachInteractions(found) : undefined;
  }

  findBySlugOrId(slugOrId: string): Flipbook | undefined {
    const found = this.data.flipbooks.find((f) => f.slug === slugOrId || f.id === slugOrId);
    return found ? this.attachInteractions(found) : undefined;
  }

  create(flipbook: Flipbook): Flipbook {
    const normalized = normalizeFlipbookRecord(flipbook);
    this.data.flipbooks.unshift(normalized);
    this.data.user.flipbooksCreated = this.data.flipbooks.length;
    this.data.user.storageUsedBytes += normalized.sizeBytes || 0;
    this.save();
    if (isSupabaseConfigured() && normalized.userId) {
      void pgUpsert('flipbooks', toPgFlipbookRow(normalized), 'id').catch(() => {});
    }
    return this.attachInteractions(normalized);
  }

  update(id: string, updates: Partial<Flipbook>): Flipbook | null {
    const index = this.data.flipbooks.findIndex((f) => f.id === id);
    if (index === -1) return null;

    const existing = this.data.flipbooks[index];
    const updated = normalizeFlipbookRecord({
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString()
    });
    this.data.flipbooks[index] = updated;
    this.save();
    if (isSupabaseConfigured() && updated.userId) {
      void pgUpsert('flipbooks', toPgFlipbookRow(updated), 'id').catch(() => {});
    }
    return this.attachInteractions(updated);
  }

  incrementViews(id: string): number {
    const index = this.data.flipbooks.findIndex((f) => f.id === id);
    if (index === -1) return 0;
    const fb = this.data.flipbooks[index];
    const next = (fb.viewsCount ?? fb.views ?? 0) + 1;
    this.data.flipbooks[index] = {
      ...fb,
      views: next,
      viewsCount: next
    };
    this.save();
    if (isSupabaseConfigured()) {
      void pgRpc('increment_flipbook_views', { p_ebook_id: id }).catch(() => {});
    }
    return next;
  }

  delete(id: string): boolean {
    const index = this.data.flipbooks.findIndex((f) => f.id === id);
    if (index === -1) return false;

    const removed = this.data.flipbooks.splice(index, 1)[0];
    this.data.user.storageUsedBytes = Math.max(0, this.data.user.storageUsedBytes - (removed.sizeBytes || 0));
    this.data.user.flipbooksCreated = this.data.flipbooks.length;
    this.data.analytics = this.data.analytics.filter((a) => a.flipbookId !== id);
    this.data.leads = this.data.leads.filter((l) => l.flipbookId !== id);
    this.data.interactions = this.data.interactions.filter((item) => item.ebookId !== id);
    this.data.readerInputs = this.data.readerInputs.filter((item) => item.ebookId !== id);
    this.save();
    if (isSupabaseConfigured()) {
      void pgDelete('flipbooks', `id=eq.${encodeURIComponent(id)}`).catch(() => {});
    }
    return true;
  }

  duplicate(id: string, targetUserId?: string, targetOrgId?: string | null): Flipbook | null {
    const original = this.data.flipbooks.find((f) => f.id === id);
    if (!original) return null;

    const newId = crypto.randomUUID();
    const now = new Date().toISOString();
    const cloned = JSON.parse(JSON.stringify(original)) as Flipbook;
    delete cloned.password;
    delete cloned.passcodeHash;

    const copy = normalizeFlipbookRecord({
      ...cloned,
      id: newId,
      userId: targetUserId || original.userId,
      orgId: targetOrgId !== undefined ? targetOrgId || undefined : original.orgId,
      slug: `${original.slug}-copy-${newId.slice(0, 6)}`,
      title: `${original.title} (Copy)`.slice(0, 200),
      visibility: 'private',
      publishStatus: 'draft',
      status: 'draft',
      accessMode: 'public_link',
      passcodeHash: undefined,
      password: undefined,
      passwordProtected: false,
      defaultShareToken: undefined,
      activeShareLinksCount: 0,
      views: 0,
      viewsCount: 0,
      createdAt: now,
      updatedAt: now
    });

    this.data.flipbooks.unshift(copy);
    const sourceInteractions = this.listInteractionsByBook(id);
    for (const hs of sourceInteractions) {
      this.data.interactions.push({
        ...JSON.parse(JSON.stringify(hs)) as FlipbookInteraction,
        id: crypto.randomUUID(),
        ebookId: newId,
        createdAt: now,
        updatedAt: now
      });
    }
    this.data.user.flipbooksCreated = this.data.flipbooks.length;
    this.data.user.storageUsedBytes += copy.sizeBytes || 0;
    this.save();
    if (isSupabaseConfigured() && copy.userId) {
      void pgUpsert('flipbooks', toPgFlipbookRow(copy), 'id').catch(() => {});
    }
    return this.attachInteractions(copy);
  }

  listInteractionsByBook(ebookId: string): FlipbookInteraction[] {
    return this.data.interactions
      .filter((i) => i.ebookId === ebookId)
      .sort((a, b) => a.zIndex - b.zIndex || a.createdAt.localeCompare(b.createdAt));
  }

  findInteraction(ebookId: string, interactionId: string): FlipbookInteraction | undefined {
    return this.data.interactions.find((i) => i.ebookId === ebookId && i.id === interactionId);
  }

  createInteraction(input: Omit<FlipbookInteraction, 'id' | 'createdAt' | 'updatedAt'>): FlipbookInteraction {
    const now = new Date().toISOString();
    const record: FlipbookInteraction = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now
    };
    this.data.interactions.push(record);
    this.save();
    if (isSupabaseConfigured()) {
      void pgUpsert(
        'flipbook_interactions',
        {
          id: record.id,
          ebook_id: record.ebookId,
          page_id: record.pageId,
          type: record.type,
          x_pct: record.xPct,
          y_pct: record.yPct,
          w_pct: record.wPct,
          h_pct: record.hPct,
          z_index: record.zIndex,
          payload: record.payload,
          created_at: record.createdAt,
          updated_at: record.updatedAt
        },
        'id'
      ).catch(() => {});
    }
    return record;
  }

  updateInteraction(
    ebookId: string,
    interactionId: string,
    updates: Partial<Pick<FlipbookInteraction, 'pageId' | 'xPct' | 'yPct' | 'wPct' | 'hPct' | 'zIndex' | 'payload'>>
  ): FlipbookInteraction | null {
    const idx = this.data.interactions.findIndex((i) => i.ebookId === ebookId && i.id === interactionId);
    if (idx === -1) return null;
    const updated: FlipbookInteraction = {
      ...this.data.interactions[idx],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.data.interactions[idx] = updated;
    this.save();
    if (isSupabaseConfigured()) {
      void pgUpsert(
        'flipbook_interactions',
        {
          id: updated.id,
          ebook_id: updated.ebookId,
          page_id: updated.pageId,
          type: updated.type,
          x_pct: updated.xPct,
          y_pct: updated.yPct,
          w_pct: updated.wPct,
          h_pct: updated.hPct,
          z_index: updated.zIndex,
          payload: updated.payload,
          updated_at: updated.updatedAt
        },
        'id'
      ).catch(() => {});
    }
    return updated;
  }

  deleteInteraction(ebookId: string, interactionId: string): FlipbookInteraction | null {
    const idx = this.data.interactions.findIndex((i) => i.ebookId === ebookId && i.id === interactionId);
    if (idx === -1) return null;
    const removed = this.data.interactions.splice(idx, 1)[0];
    this.save();
    if (isSupabaseConfigured()) {
      void pgDelete('flipbook_interactions', `id=eq.${encodeURIComponent(interactionId)}`).catch(() => {});
    }
    return removed;
  }

  recordAnalytics(event: Omit<AnalyticsEvent, 'id'>): AnalyticsEvent {
    const fullEvent: AnalyticsEvent = {
      ...event,
      timestamp: event.timestamp || new Date().toISOString(),
      id: crypto.randomUUID()
    };
    this.data.analytics.push(fullEvent);
    if (event.event === 'view') {
      const fb = this.data.flipbooks.find((f) => f.id === event.flipbookId);
      if (fb) {
        fb.views = (fb.views || 0) + 1;
        fb.viewsCount = fb.views;
      }
    }
    this.save();
    return fullEvent;
  }

  listAnalyticsByFlipbook(flipbookId: string): AnalyticsEvent[] {
    return this.data.analytics.filter((e) => e.flipbookId === flipbookId);
  }

  recordLead(lead: Omit<LeadSubmission, 'id' | 'submittedAt'>): LeadSubmission {
    const fullLead: LeadSubmission = {
      ...lead,
      id: crypto.randomUUID(),
      submittedAt: new Date().toISOString()
    };
    this.data.leads.unshift(fullLead);
    this.save();
    if (isSupabaseConfigured()) {
      void pgUpsert(
        'flipbook_leads',
        {
          id: fullLead.id,
          ebook_id: fullLead.flipbookId,
          share_token: fullLead.shareToken || null,
          email: fullLead.email || null,
          full_name: fullLead.name || null,
          custom_fields: fullLead.customFields || {},
          page_number: fullLead.pageNumber || 1,
          created_at: fullLead.submittedAt
        },
        'id'
      ).catch(() => {});
    }
    return fullLead;
  }

  listLeadsByFlipbook(flipbookId: string): LeadSubmission[] {
    return this.data.leads.filter((l) => l.flipbookId === flipbookId);
  }

  recordReaderInput(input: Omit<FlipbookReaderInput, 'id' | 'createdAt'>): FlipbookReaderInput {
    const full: FlipbookReaderInput = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString()
    };
    this.data.readerInputs.unshift(full);
    this.save();
    if (isSupabaseConfigured()) {
      void pgUpsert(
        'flipbook_reader_inputs',
        {
          id: full.id,
          ebook_id: full.ebookId,
          page_id: full.pageId,
          reader_identifier: full.readerIdentifier || null,
          input_type: full.inputType,
          content: full.content,
          created_at: full.createdAt
        },
        'id'
      ).catch(() => {});
    }
    return full;
  }

  listReaderInputsByFlipbook(ebookId: string): FlipbookReaderInput[] {
    return this.data.readerInputs.filter((r) => r.ebookId === ebookId);
  }
}

export const flipbookRepository = new FlipbookRepository();
