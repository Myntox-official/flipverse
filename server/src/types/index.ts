export type AppRole = 'viewer' | 'editor' | 'admin';
export type ManagedOrgRole = 'viewer' | 'editor';
export type PlanTier = 'free' | 'standard' | 'enterprise';
export type AccountStatus = 'active' | 'suspended';
export type OrgBillingStatus = 'active' | 'frozen';
export type BillingInterval = 'month' | 'year';
export type BillingStatus =
  | 'free'
  | 'created'
  | 'authenticated'
  | 'active'
  | 'pending'
  | 'halted'
  | 'cancelled'
  | 'completed'
  | 'expired'
  | 'paused';

export type Permission =
  | 'ebook:generate'
  | 'ebook:view'
  | 'ebook:edit'
  | 'ebook:delete'
  | 'ebook:share'
  | 'org:create'
  | 'org:manage_members';

export interface PlanQuotaConfig {
  plan: PlanTier;
  name: string;
  priceMonthly: number;
  priceAnnual: number;
  maxLifetimeEbooks: number | null;
  dailyShareLimit: number | null;
  storageLimitMB: number;
  allowedRoles: AppRole[];
  allowOrgs: boolean;
}

export interface OrgMembershipContext {
  orgId: string;
  orgName: string;
  orgSlug: string;
  role: AppRole;
  status: AccountStatus;
  billingStatus?: OrgBillingStatus;
  adminUserId: string;
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  plan: PlanTier;
  isSuspended: boolean;
  ebooksGeneratedCount: number;
  storageUsedBytes: number;
  flipbooksCreated: number;
  billingCycle: 'monthly' | 'annual';
  billingStatus?: BillingStatus;
  razorpayCustomerId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SubscriptionRecord {
  id: string;
  razorpaySubscriptionId: string;
  razorpayCustomerId?: string | null;
  userId: string;
  razorpayPlanId: string;
  plan: PlanTier;
  billingInterval: BillingInterval;
  status: Exclude<BillingStatus, 'free'>;
  shortUrl?: string | null;
  cancelAtCycleEnd: boolean;
  currentStart?: string | null;
  currentEnd?: string | null;
  endedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillingPaymentRecord {
  id: string;
  razorpayPaymentId: string;
  razorpayInvoiceId?: string | null;
  razorpaySubscriptionId?: string | null;
  userId: string;
  amountPaise: number;
  currency: string;
  method?: string | null;
  status: string;
  invoiceUrl?: string | null;
  paidAt?: string | null;
  createdAt: string;
}

export interface BillingOverviewResponse {
  plan: PlanTier;
  role: AppRole;
  billingStatus: BillingStatus;
  billingCycle: 'monthly' | 'annual';
  activeSubscription: SubscriptionRecord | null;
  shortUrl: string | null;
  cancelAtCycleEnd: boolean;
  currentEnd: string | null;
  quotas: {
    ebooksGeneratedCount: number;
    maxLifetimeEbooks: number | null;
    dailySharesUsed: number;
    dailyShareLimit: number | null;
    storageUsedBytes: number;
    storageLimitBytes: number;
  };
  payments: BillingPaymentRecord[];
}

export interface AccessDecision {
  allowed: boolean;
  code?: string;
  reason?: string;
}

export type VisibilityMode = 'private' | 'unlisted' | 'public' | 'restricted';
export type AccessMode = 'public_link' | 'passcode' | 'lead_gate' | 'org_sso' | 'grant_only';
export type ProcessingStatus = 'queued' | 'processing' | 'ready' | 'completed' | 'failed';
export type PublishStatus = 'draft' | 'published' | 'unlisted';
export type PageEffectMode = 'magazine' | 'book' | 'album' | 'slider' | 'coverflow' | 'cards' | 'onepage';
export type CornerPosition = 'bottom-left' | 'top-left' | 'bottom-right' | 'top-right';
export type InteractionType = 'link' | 'image' | 'text' | 'video' | 'audio' | 'web';
export type ReaderInputType = 'note' | 'feedback' | 'form_response';

export interface TocEntry {
  id: string;
  title: string;
  pageNumber: number;
  level: number;
}

export interface StyleConfig {
  titleCard: {
    visible: boolean;
    title: string;
    subtitle: string;
    position: 'top-left' | 'top-center';
    showCardBackground: boolean;
  };
  pageEffect: {
    mode: PageEffectMode;
    flipSpeedMs: number;
    pageSoundEnabled: boolean;
    hardCover: boolean;
  };
  background: {
    type: 'solid' | 'gradient' | 'image';
    color: string;
    gradientFrom: string;
    gradientTo: string;
    gradientAngle: number;
    imageUrl?: string;
    imagePath?: string;
    blurPx: number;
    opacity: number;
  };
  logo: {
    enabled: boolean;
    imageUrl?: string;
    imagePath?: string;
    linkUrl?: string;
    position: CornerPosition;
    widthPx: number;
  };
  controls: {
    showThumbnails: boolean;
    showZoom: boolean;
    showFullscreen: boolean;
    showSound: boolean;
    showShare: boolean;
    showDownload: boolean;
    showPrint: boolean;
    showSearch: boolean;
    showPageCounter: boolean;
    showScrubber: boolean;
    showPrevNext: boolean;
  };
  toc: TocEntry[];
  backgroundAudio: {
    enabled: boolean;
    audioUrl?: string;
    audioPath?: string;
    volume: number;
    loop: boolean;
    autoplay: boolean;
  };
}

export interface PageManifestItem {
  pageId: string;
  sourcePageIndex: number;
  rotation: 0 | 90 | 180 | 270;
  isHidden: boolean;
  isBlank: boolean;
  label: string;
  assetPath?: string;
  imageUrl?: string;
  lowResUrl?: string;
  highResUrl?: string;
  width?: number;
  height?: number;
  text?: string;
}

export interface LeadFormField {
  id: string;
  label: string;
  type: 'email' | 'text' | 'tel';
  required: boolean;
}

export interface LeadFormConfig {
  enabled: boolean;
  triggerPage: number;
  title: string;
  description: string;
  fields: LeadFormField[];
  allowSkip: boolean;
  submitButtonLabel: string;
}

export interface ReaderInputConfig {
  enabled: boolean;
  allowNotes: boolean;
  allowHighlights: boolean;
  allowFeedback: boolean;
  requireEmail: boolean;
}

export interface FlipbookInteraction {
  id: string;
  ebookId: string;
  pageId: string;
  type: InteractionType;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  zIndex: number;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface FlipbookReaderInput {
  id: string;
  ebookId: string;
  pageId: string;
  readerIdentifier?: string | null;
  inputType: ReaderInputType;
  content: Record<string, unknown>;
  createdAt: string;
}

export interface Hotspot {
  id: string;
  type: 'link' | 'page' | 'video' | 'audio' | 'image' | 'lead';
  x: number;
  y: number;
  width: number;
  height: number;
  url?: string;
  targetPage?: number;
  mediaUrl?: string;
  title?: string;
  tooltip?: string;
}

export interface FlipbookPage {
  pageNumber: number;
  imageUrl: string;
  lowResUrl?: string;
  highResUrl?: string;
  width: number;
  height: number;
  text?: string;
}

export interface FlipbookManifest {
  flipbookId: string;
  orgId?: string;
  pageCount: number;
  pages: Array<{
    pageNumber: number;
    lowResUrl: string;
    highResUrl: string;
    width: number;
    height: number;
  }>;
  coverUrl: string;
  generatedAt: string;
}

export interface FlipbookSettings {
  branding: {
    showWatermark: boolean;
    logoUrl?: string;
    logoLink?: string;
    customTitle?: string;
  };
  lookAndFeel: {
    flipEffect: 'magazine' | 'book' | 'slider' | 'fade' | 'webgl';
    hardCover: boolean;
    shadows: boolean;
    cornerCurl: boolean;
    sound: boolean;
    backgroundType: 'color' | 'gradient' | 'image';
    backgroundColor: string;
    backgroundGradient: string;
    backgroundImage?: string;
  };
  navigation: {
    direction: 'ltr' | 'rtl';
    pageMode?: 'single' | 'double' | 'auto';
    toolbarPosition: 'bottom' | 'top' | 'floating';
    allowDownload: boolean;
    allowPrint: boolean;
    allowShare: boolean;
    allowFullscreen: boolean;
    allowZoom: boolean;
    showThumbnails: boolean;
    showToc: boolean;
    showSearch: boolean;
    autoFlip: boolean;
    autoFlipDelay: number;
  };
  leadCapture: {
    enabled: boolean;
    promptPage: number;
    title: string;
    description: string;
    requireEmail: boolean;
    requireName: boolean;
  };
}

export interface Flipbook {
  id: string;
  userId?: string;
  orgId?: string;
  slug: string;
  title: string;
  subtitle?: string;
  description?: string;
  pdfUrl?: string;
  storagePath?: string;
  thumbnailUrl?: string;
  manifestUrl?: string;
  r2Prefix?: string;
  processingStatus?: ProcessingStatus;
  accessMode?: AccessMode;
  publishStatus?: PublishStatus;
  allowedEmbedOrigins?: string[];
  pages: FlipbookPage[];
  pageManifest?: PageManifestItem[];
  settings: FlipbookSettings;
  styleConfig?: StyleConfig;
  leadFormConfig?: LeadFormConfig;
  readerInputConfig?: ReaderInputConfig;
  hotspots: Record<number, Hotspot[]>;
  interactions?: FlipbookInteraction[];
  status: 'published' | 'draft' | 'password';
  visibility?: VisibilityMode;
  password?: string;
  passcodeHash?: string;
  passwordProtected?: boolean;
  defaultShareToken?: string;
  activeShareLinksCount?: number;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowAiAssistant?: boolean;
  createdAt: string;
  updatedAt: string;
  views: number;
  viewsCount?: number;
  sizeBytes: number;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  adminUserId: string;
  planTier: PlanTier;
  seatLimit: number;
  storageLimitBytes: number;
  billingStatus?: OrgBillingStatus;
  branding?: {
    logoUrl?: string;
    primaryColor?: string;
    customDomain?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMember {
  id: string;
  orgId: string;
  userId: string;
  role: AppRole;
  status: AccountStatus;
  email?: string;
  name?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EbookShareEvent {
  id: string;
  userId: string;
  ebookId: string;
  orgId?: string | null;
  shareToken: string;
  sharedDate: string;
  revokedAt?: string | null;
  createdAt: string;
}

export interface ConversionJob {
  id: string;
  flipbookId: string;
  userId: string;
  orgId?: string;
  r2SourceKey: string;
  status: ProcessingStatus;
  progress: number;
  pageCount?: number;
  manifestUrl?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShareLink {
  id: string;
  flipbookId: string;
  createdBy: string;
  token: string;
  label: string;
  requireLogin: boolean;
  passcodeHash?: string;
  expiresAt?: string | null;
  maxViews?: number | null;
  viewCount: number;
  revokedAt?: string | null;
  allowDownload: boolean;
  allowPrint: boolean;
  allowAiAssistant: boolean;
  createdAt: string;
}

export interface AccessGrant {
  id: string;
  flipbookId: string;
  grantedBy: string;
  granteeUserId?: string | null;
  granteeEmail?: string | null;
  granteeGroupId?: string | null;
  expiresAt?: string | null;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  orgId?: string | null;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface AnalyticsEvent {
  id: string;
  flipbookId: string;
  event: 'view' | 'page_turn' | 'hotspot_click' | 'download';
  pageNumber?: number;
  hotspotId?: string;
  durationSeconds?: number;
  device: 'desktop' | 'mobile' | 'tablet';
  referrer?: string;
  timestamp: string;
}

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

export interface PlanLimits {
  tier: PlanTier;
  name: string;
  priceMonthly: number;
  priceAnnual: number;
  flipbookLimit: number;
  dailyShareLimit: number | null;
  storageLimitMB: number;
  removeWatermark: boolean;
  customLogo: boolean;
  passwordProtection: boolean;
  analytics: boolean;
  leadCapture: boolean;
  customDomain: boolean;
}

export interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  defaultVisibility: VisibilityMode;
  defaultAllowDownload: boolean;
  defaultAllowPrint: boolean;
  defaultAllowAiAssistant: boolean;
  allowZeroLoginShareLinks: boolean;
  requirePasscodeForPublicLinks: boolean;
  maxPdfSizeMB: number;
  defaultLinkExpiryDays: number;
  maintenanceBanner: string;
  updatedAt: string;
  updatedBy?: string | null;
}

export interface AuthContext {
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  emailVerified?: boolean;
  role?: AppRole;
  plan?: PlanTier;
  isSuspended: boolean;
  user: AuthenticatedUser | null;
  org?: OrgMembershipContext | null;
}

export interface ApiKeyRecord {
  id: string;
  orgId?: string;
  userId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
  createdAt: string;
  revokedAt?: string;
}

export interface WebhookEndpointRecord {
  id: string;
  orgId?: string;
  userId: string;
  url: string;
  secret: string;
  events: string[];
  active: boolean;
  createdAt: string;
}

export interface ApiErrorEnvelope {
  error: string;
  code?: string;
  ok?: false;
}
