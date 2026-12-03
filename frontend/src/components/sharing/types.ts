export type ShareResourceType = 'ebook' | 'chapter' | 'collection';
export type ShareAccessMode = 'public' | 'passcode' | 'invite_only' | 'org_only';

export interface ShareTarget {
  type: ShareResourceType;
  id: string;
  title: string;
  status?: 'draft' | 'published' | 'unlisted';
  coverUrl?: string | null;
  chapterStartPage?: number;
  chapterEndPage?: number;
}

export interface ShareLinkDTO {
  id: string;
  token: string;
  resourceType: ShareResourceType;
  resourceId: string;
  organizationId?: string | null;
  label: string;
  accessMode: ShareAccessMode;
  hasPasscode: boolean;
  allowDownload: boolean;
  allowPrint: boolean;
  allowEmbed: boolean;
  allowedEmbedOrigins?: string[];
  includeSubfolders: boolean;
  chapterStartPage?: number | null;
  chapterEndPage?: number | null;
  allowedEmails?: string[];
  expiresAt?: string | null;
  maxViews?: number | null;
  viewCount: number;
  lastAccessedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface ShareQuotaInfo {
  usedToday: number;
  dailyLimit: number | null;
  resetsAtUtc?: string;
}

export interface CreateShareInput {
  label?: string;
  accessMode: ShareAccessMode;
  passcode?: string;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowEmbed?: boolean;
  allowedEmbedOrigins?: string[];
  includeSubfolders?: boolean;
  chapterStartPage?: number;
  chapterEndPage?: number;
  allowedEmails?: string[];
  expiresInHours?: number;
  maxViews?: number;
}

export interface UpdateShareInput {
  label?: string;
  accessMode?: ShareAccessMode;
  passcode?: string;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowEmbed?: boolean;
  allowedEmbedOrigins?: string[];
  includeSubfolders?: boolean;
  allowedEmails?: string[];
  expiresInHours?: number;
  maxViews?: number;
}
