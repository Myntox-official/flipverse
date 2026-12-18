export type VisibilityMode = 'private' | 'unlisted' | 'public' | 'org_only';

export type PlanTier = 'free' | 'standard' | 'enterprise';

export type ShareTabId = 'links' | 'qr' | 'access' | 'embed' | 'social';

export interface DerivedAccessRule {
  id: string;
  icon: 'shield' | 'globe' | 'lock' | 'link' | 'clock';
  text: string;
}

export interface DerivedAccessSummary {
  badgeLabel: string;
  badgeTone: 'success' | 'warning' | 'neutral';
  canExternalOpen: boolean;
  rules: DerivedAccessRule[];
}

export function deriveAccessSummary(params: {
  visibility: VisibilityMode;
  activeLinkCount: number;
  selectedAccessMode?: 'public' | 'passcode' | 'invite_only' | 'org_only';
  allowDownload?: boolean;
  allowPrint?: boolean;
  expiresAt?: string | null;
  orgMemberCount?: number;
}): DerivedAccessSummary {
  const {
    visibility,
    activeLinkCount,
    selectedAccessMode,
    allowDownload = true,
    allowPrint = true,
    expiresAt,
    orgMemberCount = 0
  } = params;
  const hasLinks = activeLinkCount > 0;

  if (visibility === 'public') {
    const rules: DerivedAccessRule[] = [
      { id: 'vis', icon: 'globe', text: 'Public — anyone with the link can read' },
      {
        id: 'links',
        icon: 'link',
        text: hasLinks
          ? `${activeLinkCount} active trackable ${activeLinkCount === 1 ? 'link' : 'links'}`
          : 'Direct reader link active (no custom tokens yet)'
      },
      {
        id: 'auth',
        icon: 'shield',
        text:
          selectedAccessMode === 'passcode'
            ? 'Passcode required on selected link'
            : selectedAccessMode === 'invite_only'
              ? 'Invited emails only on selected link'
              : 'Zero signup required unless gated per link'
      }
    ];
    return {
      badgeLabel: 'Publicly accessible',
      badgeTone: 'success',
      canExternalOpen: true,
      rules
    };
  }

  if (visibility === 'unlisted') {
    const permissionText =
      allowDownload && allowPrint
        ? 'Downloads & print allowed'
        : allowDownload
          ? 'Downloads allowed · Print off'
          : allowPrint
            ? 'Print allowed · Downloads off'
            : 'View-only (downloads & print off)';

    const authText = !hasLinks
      ? 'Create a share link to enable QR, Embed, and Social'
      : selectedAccessMode === 'passcode'
        ? `Passcode protected · ${permissionText}`
        : selectedAccessMode === 'invite_only'
          ? `Invited emails only · ${permissionText}`
          : selectedAccessMode === 'org_only'
            ? `Organization members only · ${permissionText}`
            : `External readers open via /s/ link without signup · ${permissionText}`;

    return {
      badgeLabel: hasLinks ? 'Ready to share' : 'Link required',
      badgeTone: hasLinks ? 'success' : 'warning',
      canExternalOpen: hasLinks,
      rules: [
        { id: 'vis', icon: 'shield', text: 'Unlisted — hidden from public catalog' },
        {
          id: 'links',
          icon: 'link',
          text: hasLinks
            ? `${activeLinkCount} active /s/ share ${activeLinkCount === 1 ? 'link' : 'links'}`
            : 'No active /s/ share link — external /view/ access blocked'
        },
        {
          id: 'auth',
          icon: expiresAt ? 'clock' : 'shield',
          text: expiresAt
            ? `${authText} · Expires ${new Date(expiresAt).toLocaleDateString()}`
            : authText
        }
      ]
    };
  }

  if (visibility === 'org_only') {
    return {
      badgeLabel: 'Organization only',
      badgeTone: 'neutral',
      canExternalOpen: false,
      rules: [
        { id: 'vis', icon: 'lock', text: 'Restricted to verified organization members' },
        {
          id: 'members',
          icon: 'shield',
          text: `${orgMemberCount} explicit member ${orgMemberCount === 1 ? 'grant' : 'grants'}`
        },
        {
          id: 'links',
          icon: 'link',
          text: `${activeLinkCount} trackable internal ${activeLinkCount === 1 ? 'link' : 'links'}`
        }
      ]
    };
  }

  return {
    badgeLabel: 'Private draft',
    badgeTone: 'neutral',
    canExternalOpen: false,
    rules: [
      { id: 'vis', icon: 'lock', text: 'Private — only visible to you' },
      { id: 'pub', icon: 'shield', text: 'Switch to Unlisted or Public to share externally' },
      { id: 'links', icon: 'clock', text: 'No external share links active' }
    ]
  };
}
