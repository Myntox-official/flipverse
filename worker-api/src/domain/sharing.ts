import type { Collection, Flipbook } from './flipbook';

export const ShareResourceTypes = {
  Ebook: 'ebook',
  Chapter: 'chapter',
  Collection: 'collection'
} as const;

export type ShareResourceType = (typeof ShareResourceTypes)[keyof typeof ShareResourceTypes];

export function isValidShareResourceType(value: string): value is ShareResourceType {
  return (
    value === ShareResourceTypes.Ebook ||
    value === ShareResourceTypes.Chapter ||
    value === ShareResourceTypes.Collection
  );
}

export const ShareAccessModes = {
  Public: 'public',
  Passcode: 'passcode',
  OrgOnly: 'org_only',
  InviteOnly: 'invite_only'
} as const;

export type ShareAccessMode = (typeof ShareAccessModes)[keyof typeof ShareAccessModes];

export function isValidShareAccessMode(value: string): value is ShareAccessMode {
  return (
    value === ShareAccessModes.Public ||
    value === ShareAccessModes.Passcode ||
    value === ShareAccessModes.OrgOnly ||
    value === ShareAccessModes.InviteOnly
  );
}

export interface ShareLink {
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
  revokedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShareQuotaInfo {
  usedToday: number;
  dailyLimit: number | null;
  resetsAtUtc: string;
}

export interface ShareResolution {
  resourceType: ShareResourceType;
  requiresPasscode: boolean;
  shareLink: ShareLink;
  flipbook?: Flipbook;
  collection?: Collection;
  books?: Flipbook[];
}
