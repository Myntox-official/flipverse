import type { PlanLimits, PlanTier } from '../../../types';
import type { DynamicPlanFeature, DynamicPlanRecord } from '../../../types/auth.types';

export interface PlanFeatureDisplay {
  tier: PlanTier;
  name: string;
  tagline: string;
  badgeText: string | null;
  currency: string;
  monthlyPricePaise: number;
  annualPricePaise: number;
  annualDiscountPct: number;
  priceMonthly: number;
  priceAnnual: number;
  priceInrMonthly: number;
  priceInrAnnual: number;
  flipbookLimit: number | null;
  canShareLinks: boolean;
  dailyShareLimit: number | null;
  storageGb: number;
  allowedRoles: string[];
  features: string[];
  featureItems: DynamicPlanFeature[];
  popular?: boolean;
  ctaText: string;
}

export type ComparisonCellValue = boolean | string;

export interface PlanComparisonRow {
  key: string;
  label: string;
  description: string;
  free: ComparisonCellValue;
  standard: ComparisonCellValue;
  enterprise: ComparisonCellValue;
}

export interface PlanComparisonSection {
  id: string;
  title: string;
  rows: PlanComparisonRow[];
}

export const PLAN_COMPARISON_SECTIONS: PlanComparisonSection[] = [
  {
    id: 'creation',
    title: 'Publishing & 3D Studio',
    rows: [
      {
        key: 'ebooks',
        label: 'Flipbooks Quota',
        description: 'Total PDFs converted and hosted in your library.',
        free: '3 lifetime',
        standard: 'Unlimited',
        enterprise: 'Unlimited'
      },
      {
        key: 'storage',
        label: 'Cloudflare R2 Cloud Storage',
        description: 'Encrypted storage for PDFs, thumbnails, page bitmaps, and audio.',
        free: '1 GB',
        standard: '25 GB',
        enterprise: '250 GB'
      },
      {
        key: 'reader3d',
        label: '3D Page-Flip & Spread Engine',
        description: 'Realistic page physics, single/double spread views, zoom, and thumbnail rail.',
        free: true,
        standard: true,
        enterprise: true
      },
      {
        key: 'folders',
        label: 'Folders (Max Depth 3) & Color Categories',
        description: 'Nested folders, drag-and-drop organization, and color tags.',
        free: true,
        standard: true,
        enterprise: true
      },
      {
        key: 'studio',
        label: 'Editor Studio & Interactive Hotspots',
        description: 'Add clickable link, video, audio, image, and page-jump hotspots.',
        free: 'Basic reader view',
        standard: 'Full Studio',
        enterprise: 'Full Studio'
      }
    ]
  },
  {
    id: 'sharing',
    title: 'Sharing, QR & Embeds',
    rows: [
      {
        key: 'share_links',
        label: 'External Share Links (/s/token)',
        description: 'Cryptographic 192-bit revocable links created per UTC day.',
        free: false,
        standard: '200 / UTC day',
        enterprise: 'Unlimited'
      },
      {
        key: 'qr_codes',
        label: 'Branded QR Code Generator',
        description: 'Custom-styled QR posters exported cleanly as PNG or SVG.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'chapter_folder',
        label: 'Chapter Page-Range & Folder Sharing',
        description: 'Share curated page ranges or entire nested folders from one link.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'embed_iframe',
        label: 'Responsive Website Embeds (<iframe>)',
        description: 'Drop flipbooks directly inside documentation portals or blogs.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'embed_domain_lock',
        label: 'Allowed Embed Domain Locking (CSP)',
        description: 'Strict Content-Security-Policy frame-ancestors origin allowlist per link.',
        free: false,
        standard: false,
        enterprise: true
      }
    ]
  },
  {
    id: 'security',
    title: 'Access Control & Security',
    rows: [
      {
        key: 'passcode',
        label: 'Passcode Lock & Brute-Force Protection',
        description: 'Require 6+ char passcodes with server-side rate-limited verification.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'invites',
        label: 'Invite-Only Email Allowlists',
        description: 'Restrict reader access exclusively to signed-in invited email addresses.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'expiry_views',
        label: 'Link Expiration & Max View Caps',
        description: 'Automatically expire links at a chosen time or after N opens.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'dl_print',
        label: 'Granular Download & Print Toggles',
        description: 'Control PDF download and browser print privileges per share link.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'org_only',
        label: 'Organization-Only Access Mode',
        description: 'Enforce active organization membership via Clerk session verification.',
        free: false,
        standard: false,
        enterprise: true
      },
      {
        key: 'rotation',
        label: 'Token Rotation & Instant Revocation',
        description: 'Invalidate leaked links without losing settings or burning share quota.',
        free: false,
        standard: 'Quota-free',
        enterprise: 'Quota-free'
      }
    ]
  },
  {
    id: 'branding',
    title: 'Branding, Analytics & AI',
    rows: [
      {
        key: 'watermark',
        label: 'Remove Flipverse Watermark',
        description: 'White-label reader chrome without Flipverse branding badges.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'custom_brand',
        label: 'Custom Logo, Link URL, Backdrop & Audio',
        description: 'Custom brand logo, gradient/photo backdrops, and ambient reader audio.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'analytics',
        label: 'Reader Analytics & Device Telemetry',
        description: 'Track cumulative views, page turns, downloads, prints & device splits.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'ai_assistant',
        label: 'Workers AI Summary & Reader Q&A',
        description: 'Instant AI summaries and reader Q&A with publication-level toggle.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'lead_capture',
        label: 'Reader Lead Capture Forms',
        description: 'Collect reader emails and custom fields inside interactive publications.',
        free: false,
        standard: false,
        enterprise: true
      }
    ]
  },
  {
    id: 'teams',
    title: 'Teams, Domains & Platform',
    rows: [
      {
        key: 'roles',
        label: 'Included Workspace Roles',
        description: 'Permission levels enforced at middleware and repository boundaries.',
        free: 'Viewer',
        standard: 'Editor & Viewer',
        enterprise: 'Admin, Editor & Viewer'
      },
      {
        key: 'orgs',
        label: 'Organization Workspaces & Seat Quotas',
        description: 'Create shared team libraries, invite members & transfer admin ownership.',
        free: false,
        standard: false,
        enterprise: true
      },
      {
        key: 'custom_domains',
        label: 'Custom Branded Reader Domains (CNAME)',
        description: 'Serve shared publications directly under your own domain.',
        free: false,
        standard: false,
        enterprise: true
      },
      {
        key: 'api_webhooks',
        label: 'Developer API Keys & Webhooks',
        description: 'Programmatic API tokens and signed webhook notifications.',
        free: false,
        standard: true,
        enterprise: true
      },
      {
        key: 'privacy',
        label: 'Audit Logs & Async GDPR Exports',
        description: 'Organization activity audit trail and full data archive downloads.',
        free: 'Personal export',
        standard: 'Personal export',
        enterprise: 'Org Audit + Export'
      }
    ]
  }
];

export function formatEbookQuota(maxEbooksLifetime: number | null): string {
  return maxEbooksLifetime === null || maxEbooksLifetime < 0
    ? 'Unlimited Flipbooks'
    : `${maxEbooksLifetime} Lifetime Flipbooks`;
}

export function formatShareQuota(canShareLinks: boolean, dailyShareLimit: number | null): string {
  if (!canShareLinks) return 'No External Sharing or QR';
  if (dailyShareLimit === null || dailyShareLimit === undefined) return 'Unlimited Share Links & QR';
  return `${dailyShareLimit} Share Links / UTC Day`;
}

export function formatStorageQuota(storageLimitMb: number): string {
  return storageLimitMb >= 1024
    ? `${Math.round(storageLimitMb / 1024)} GB Cloudflare R2 Storage`
    : `${storageLimitMb} MB Cloud Storage`;
}

export function buildDetailedFeaturesForTier(
  tier: PlanTier,
  opts: {
    maxEbooksLifetime: number | null;
    canShareLinks: boolean;
    dailyShareLimit: number | null;
    storageLimitMb: number;
  }
): DynamicPlanFeature[] {
  const ebooksLabel = formatEbookQuota(opts.maxEbooksLifetime);
  const storageLabel = formatStorageQuota(opts.storageLimitMb);
  const shareLabel = formatShareQuota(opts.canShareLinks, opts.dailyShareLimit);

  if (tier === 'free') {
    return [
      {
        key: 'ebooks',
        category: 'Creation & Storage',
        label: ebooksLabel,
        detail: 'Create and organize up to 3 flipbooks in folders & color categories',
        included: true
      },
      {
        key: 'storage',
        category: 'Creation & Storage',
        label: storageLabel,
        detail: 'Encrypted R2 hosting for PDFs and page bitmaps',
        included: true
      },
      {
        key: 'reader',
        category: 'Creation & Storage',
        label: 'Interactive 3D Page-Flip Reader',
        detail: 'Single/double spreads, thumbnail rail, zoom & fullscreen',
        included: true
      },
      {
        key: 'sharing',
        category: 'Sharing & Security',
        label: 'External Share Links & QR Codes',
        detail: 'Upgrade to Standard for /s/ links, passcodes & QR exports',
        included: false
      },
      {
        key: 'watermark',
        category: 'Branding & Analytics',
        label: 'Remove Flipverse Watermark',
        detail: 'Includes Flipverse badge on Free plan',
        included: false
      },
      {
        key: 'analytics',
        category: 'Branding & Analytics',
        label: 'Reader Telemetry & Analytics',
        detail: 'Views, page turns & device insights unlock on Standard',
        included: false
      },
      {
        key: 'orgs',
        category: 'Teams & Platform',
        label: 'Organizations, Custom Domains & RBAC',
        detail: 'Unlocks on Enterprise for multi-member teams',
        included: false
      }
    ];
  }

  if (tier === 'standard') {
    return [
      {
        key: 'ebooks',
        category: 'Creation & Storage',
        label: ebooksLabel,
        detail: 'No lifetime limit across nested folders & color categories',
        included: true
      },
      {
        key: 'storage',
        category: 'Creation & Storage',
        label: storageLabel,
        detail: '25 GB encrypted hosting for high-res PDFs, audio & logos',
        included: true
      },
      {
        key: 'studio',
        category: 'Creation & Storage',
        label: 'Full Editor Studio & Hotspots',
        detail: 'Interactive video/audio/link hotspots, custom covers & TOC',
        included: true
      },
      {
        key: 'sharing',
        category: 'Sharing & Security',
        label: shareLabel,
        detail: 'Unlimited edits, token rotation & invite updates after creation',
        included: true
      },
      {
        key: 'security',
        category: 'Sharing & Security',
        label: 'Passcodes, Invite-Only & Expiry',
        detail: '6+ char passcodes, email allowlists, max-view caps & print/download gates',
        included: true
      },
      {
        key: 'qr_embed',
        category: 'Sharing & Security',
        label: 'Branded QR Codes, Chapters & Embeds',
        detail: 'Export PNG/SVG QR codes, share chapter slices, folders & responsive iframes',
        included: true
      },
      {
        key: 'branding',
        category: 'Branding & Analytics',
        label: 'White-Label Watermark & Custom Branding',
        detail: 'Custom logo, link URL, gradient/image backdrops & ambient audio',
        included: true
      },
      {
        key: 'analytics',
        category: 'Branding & Analytics',
        label: 'Full Reader Analytics & Workers AI Q&A',
        detail: 'Views, page turns, device breakdown & toggleable AI reader assistant',
        included: true
      },
      {
        key: 'api',
        category: 'Teams & Platform',
        label: 'Developer API Keys & Webhooks',
        detail: 'Programmatic access & webhook notifications',
        included: true
      },
      {
        key: 'orgs',
        category: 'Teams & Platform',
        label: 'Organizations & Embed Domain Locking',
        detail: 'Requires Enterprise for teams, org-only links & CSP origin locks',
        included: false
      }
    ];
  }

  return [
    {
      key: 'ebooks',
      category: 'Creation & Storage',
      label: ebooksLabel,
      detail: 'Everything in Standard across personal & organization workspaces',
      included: true
    },
    {
      key: 'storage',
      category: 'Creation & Storage',
      label: storageLabel,
      detail: '250 GB high-capacity storage across multi-team catalogs',
      included: true
    },
    {
      key: 'sharing',
      category: 'Sharing & Security',
      label: shareLabel,
      detail: 'Zero daily share limits across books, chapters & nested folders',
      included: true
    },
    {
      key: 'org_only',
      category: 'Sharing & Security',
      label: 'Org-Only Links & Embed Domain Lock',
      detail: 'Clerk org membership gates & CSP frame-ancestors origin allowlists',
      included: true
    },
    {
      key: 'domains',
      category: 'Branding & Analytics',
      label: 'Custom Branded Reader Domains (CNAME)',
      detail: 'Serve publications directly from your own custom domain',
      included: true
    },
    {
      key: 'leads',
      category: 'Branding & Analytics',
      label: 'Reader Lead Capture & Full Analytics',
      detail: 'Interactive lead forms, telemetry & GDPR data archive exports',
      included: true
    },
    {
      key: 'teams',
      category: 'Teams & Platform',
      label: 'Multi-Member Organizations & Full RBAC',
      detail: 'Admin, Editor & Viewer roles, seat caps, invites & ownership transfer',
      included: true
    },
    {
      key: 'audit',
      category: 'Teams & Platform',
      label: 'Organization Audit Logs & API Webhooks',
      detail: 'Immutable org activity logs, API keys & webhook delivery tracking',
      included: true
    }
  ];
}

export function resolvePlansFromCatalog(catalog?: DynamicPlanRecord[] | null): PlanFeatureDisplay[] {
  if (!catalog || catalog.length === 0) return [];
  return [...catalog]
    .filter((item) => item.isActive !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => {
      const featureItems: DynamicPlanFeature[] =
        item.features && item.features.length > 0
          ? item.features
          : buildDetailedFeaturesForTier(item.slug, {
              maxEbooksLifetime: item.maxEbooksLifetime,
              canShareLinks: item.canShareLinks,
              dailyShareLimit: item.dailyShareLimit,
              storageLimitMb: item.storageLimitMb
            });

      const featureLabels = featureItems.map((f) => f.label);
      const priceInrMonthly = Math.round((item.monthlyPricePaise || 0) / 100);
      const priceInrAnnual = Math.round((item.annualPricePaise || 0) / 100);

      return {
        tier: item.slug,
        name: item.name,
        tagline: item.tagline,
        badgeText: item.badgeText,
        currency: item.currency || 'INR',
        monthlyPricePaise: item.monthlyPricePaise,
        annualPricePaise: item.annualPricePaise,
        annualDiscountPct: item.annualDiscountPct || (priceInrMonthly > 0 && priceInrAnnual > 0 ? 20 : 0),
        priceMonthly: priceInrMonthly,
        priceAnnual: priceInrAnnual,
        priceInrMonthly,
        priceInrAnnual,
        flipbookLimit: item.maxEbooksLifetime,
        canShareLinks: item.canShareLinks,
        dailyShareLimit: item.dailyShareLimit,
        storageGb: Math.max(1, Math.round(item.storageLimitMb / 1024)),
        allowedRoles: item.allowedRoles || (item.slug === 'enterprise' ? ['admin', 'editor', 'viewer'] : item.slug === 'standard' ? ['editor', 'viewer'] : ['viewer']),
        features: featureLabels,
        featureItems,
        popular: item.isPopular,
        ctaText: item.slug === 'free' ? 'Start Free' : `Upgrade to ${item.name}`
      };
    });
}

export function resolvePlans(backendPlans?: Record<PlanTier, PlanLimits> | null): PlanFeatureDisplay[] {
  if (!backendPlans) return [];

  const orderedTiers: PlanTier[] = ['free', 'standard', 'enterprise'];
  return orderedTiers
    .filter((tier) => Boolean(backendPlans[tier]))
    .map((tier) => {
      const plan = backendPlans[tier];
      const maxEbooks = plan.flipbookLimit < 0 ? null : plan.flipbookLimit;
      const canShare = plan.dailyShareLimit !== 0;
      const dailyShareLimit = plan.dailyShareLimit === undefined ? null : plan.dailyShareLimit;
      const storageMb = plan.storageLimitMB || 1024;
      const featureItems = buildDetailedFeaturesForTier(tier, {
        maxEbooksLifetime: maxEbooks,
        canShareLinks: canShare,
        dailyShareLimit,
        storageLimitMb: storageMb
      });

      return {
        tier,
        name: plan.name,
        tagline:
          tier === 'free'
            ? 'Try interactive 3D flipbooks'
            : tier === 'standard'
              ? 'For creators, educators & growing publishers'
              : 'Scale with multi-member organizations, domain locking & governance',
        badgeText: tier === 'standard' ? 'Most Popular' : null,
        currency: 'INR',
        monthlyPricePaise: (plan.priceMonthly || 0) * 100,
        annualPricePaise: (plan.priceAnnual || 0) * 100,
        annualDiscountPct: 20,
        priceMonthly: plan.priceMonthly ?? 0,
        priceAnnual: plan.priceAnnual ?? 0,
        priceInrMonthly: plan.priceMonthly ?? 0,
        priceInrAnnual: plan.priceAnnual ?? 0,
        flipbookLimit: maxEbooks,
        canShareLinks: canShare,
        dailyShareLimit,
        storageGb: Math.max(1, Math.round(storageMb / 1024)),
        allowedRoles: tier === 'enterprise' ? ['admin', 'editor', 'viewer'] : tier === 'standard' ? ['editor', 'viewer'] : ['viewer'],
        features: featureItems.map((f) => f.label),
        featureItems,
        popular: tier === 'standard',
        ctaText: tier === 'free' ? 'Start Free' : `Upgrade to ${plan.name}`
      };
    });
}
