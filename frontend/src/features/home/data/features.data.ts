export interface FeatureItem {
  id: string;
  title: string;
  description: string;
  iconName: 'book' | 'qr' | 'shield' | 'sparkles' | 'barChart' | 'layers';
  badge: string;
  span: 'wide' | 'compact';
  highlight?: boolean;
}

export const FEATURES_DATA: FeatureItem[] = [
  {
    id: '3d-page-turn',
    title: 'Realistic 3D Flipbook Engine',
    description:
      'Hardware-accelerated dual-page spread physics, adaptive zoom, acoustic page curl, and distraction-free reading on desktop and mobile.',
    iconName: 'book',
    badge: 'Physics Engine',
    span: 'wide',
    highlight: true
  },
  {
    id: 'qr-link-sharing',
    title: 'Frictionless QR & Link Sharing',
    description:
      'Generate crisp QR codes and shareable `/s/:token` links so readers and clients open publications instantly with zero signup.',
    iconName: 'qr',
    badge: 'Zero-Login Access',
    span: 'wide'
  },
  {
    id: 'passcode-protection',
    title: 'Enterprise-Grade Privacy & Locks',
    description:
      'Enforce cryptographic passcode gates, expiration dates, max-view limits, and strict download or print locks.',
    iconName: 'shield',
    badge: 'Access Control',
    span: 'compact'
  },
  {
    id: 'hotspots-ai-reader',
    title: 'Interactive Hotspots & AI Reader',
    description:
      'Embed clickable links, rich media overlays, full-text in-book search, and contextual AI reading assistance.',
    iconName: 'sparkles',
    badge: 'AI & Hotspots',
    span: 'compact'
  },
  {
    id: 'reader-telemetry',
    title: 'Live Reader Telemetry',
    description:
      'Monitor real-time view counts, active share-link usage, page-level engagement, and device distribution.',
    iconName: 'barChart',
    badge: 'Live Metrics',
    span: 'compact'
  }
];
