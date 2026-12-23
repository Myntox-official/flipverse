export interface Category {
  id: string;
  userId?: string;
  organizationId?: string | null;
  name: string;
  slug: string;
  color: string;
  ebookCount?: number;
  createdAt?: string;
}

export interface Collection {
  id: string;
  userId?: string;
  organizationId?: string | null;
  parentId?: string | null;
  name: string;
  color: string;
  bookCount: number;
  depth: number;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionListResponse {
  collections: Collection[];
  totalCount: number;
  unfiledCount: number;
}

export interface Flipbook {
  id: string;
  userId?: string;
  workspaceId?: string;
  orgId?: string | null;
  collectionId?: string | null;
  categories?: Category[];
  createdBy?: string;
  slug: string;
  title: string;
  subtitle?: string;
  description?: string;
  storagePath?: string | null;
  thumbnailUrl?: string | null;
  manifestUrl?: string | null;
  r2Prefix?: string | null;
  processingStatus?: string;
  pages: unknown[];
  pageManifest?: unknown[];
  settings: Record<string, unknown>;
  styleConfig?: Record<string, unknown>;
  leadFormConfig?: Record<string, unknown>;
  readerInputConfig?: Record<string, unknown>;
  hotspots?: unknown[];
  visibility: string;
  publishStatus?: string;
  accessMode?: string;
  allowedEmbedOrigins?: string[];
  status?: string;
  passwordProtected: boolean;
  allowDownload: boolean;
  allowPrint: boolean;
  allowAiAssistant: boolean;
  sizeBytes: number;
  views: number;
  viewsCount: number;
  version: number;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
