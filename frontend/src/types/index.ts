export type PlanTier = 'free' | 'standard' | 'enterprise';
export type AppRole = 'viewer' | 'editor' | 'admin';
export type ManagedOrgRole = 'viewer' | 'editor';
export type AccountStatus = 'active' | 'suspended';

export interface User {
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

export type VisibilityMode = 'private' | 'unlisted' | 'public' | 'restricted';
export type AccessMode = 'public_link' | 'passcode' | 'lead_gate' | 'org_sso' | 'grant_only';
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
    showToc?: boolean;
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

export interface EditorPayload {
  flipbook: Flipbook;
  styleConfig: StyleConfig;
  pageManifest: PageManifestItem[];
  leadFormConfig: LeadFormConfig;
  readerInputConfig: ReaderInputConfig;
  passwordProtected: boolean;
  interactions: FlipbookInteraction[];
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  adminUserId: string;
  planTier: PlanTier;
  seatLimit?: number;
  role?: AppRole;
  status?: AccountStatus;
}

export interface OrgMemberSummary {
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

export interface Collection {
  id: string;
  userId?: string;
  organizationId?: string | null;
  parentId?: string | null;
  name: string;
  color: CollectionColor;
  bookCount: number;
  depth: number;
  createdAt: string;
  updatedAt: string;
}

export type CollectionColor =
  | 'blue'
  | 'coral'
  | 'tangerine'
  | 'rose'
  | 'amber'
  | 'blush'
  | 'sand'
  | 'emerald'
  | 'teal'
  | 'slate';

export interface CollectionListResponse {
  collections: Collection[];
  totalCount: number;
  unfiledCount: number;
}

export interface Category {
  id: string;
  userId?: string;
  organizationId?: string | null;
  name: string;
  slug: string;
  color: CollectionColor;
  ebookCount?: number;
  createdAt?: string;
}

export interface Flipbook {
  id: string;
  userId?: string;
  orgId?: string;
  collectionId?: string | null;
  categories?: Category[];
  slug: string;
  title: string;
  subtitle?: string;
  description?: string;
  pdfUrl?: string;
  storagePath?: string;
  thumbnailUrl?: string;
  manifestUrl?: string;
  processingStatus?: 'queued' | 'processing' | 'ready' | 'completed' | 'failed';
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
  hasPassword?: boolean;
  passwordProtected?: boolean;
  defaultShareToken?: string;
  activeShareLinksCount?: number;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowAiAssistant?: boolean;
  createdAt: string;
  updatedAt: string;
  version?: number;
  views: number;
  viewsCount?: number;
  sizeBytes: number;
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
