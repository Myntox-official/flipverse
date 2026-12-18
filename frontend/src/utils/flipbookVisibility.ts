import { Globe, Link2, Lock, Shield } from 'lucide-react';
import type { CollectionColor, Flipbook } from '../types';

export function getVisibilityMeta(fb: Flipbook) {
  const vis = fb.visibility || (fb.status === 'draft' ? 'private' : 'public');
  const hasPasscode = Boolean(fb.hasPassword || fb.passwordProtected || fb.status === 'password');
  if (vis === 'public') {
    return { label: 'Published', hasPasscode, icon: Globe, chipClass: 'bg-[#EEF3FF] text-[#0145F2] border border-[#D6E2FF]' };
  }
  if (vis === 'unlisted') {
    return { label: 'Unlisted', hasPasscode, icon: Link2, chipClass: 'bg-[#FFFFFF] text-[#0145F2] border border-slate-200/80' };
  }
  if (vis === 'restricted') {
    return { label: 'Restricted', hasPasscode, icon: Shield, chipClass: 'bg-[#0145F2] text-[#FFFFFF]' };
  }
  return { label: 'Draft', hasPasscode, icon: Lock, chipClass: 'bg-[#EDF1F5] text-[#475569] border border-slate-200/80' };
}

export function getCollectionDotClass(color?: CollectionColor | string): string {
  switch (color) {
    case 'coral':
      return 'bg-[#DC2626]';
    case 'tangerine':
      return 'bg-[#EA580C]';
    case 'rose':
      return 'bg-[#E11D48]';
    case 'amber':
      return 'bg-[#D97706]';
    case 'blush':
      return 'bg-[#EC4899]';
    case 'sand':
      return 'bg-[#C2A67D]';
    case 'emerald':
      return 'bg-[#059669]';
    case 'teal':
      return 'bg-[#0D9488]';
    case 'slate':
      return 'bg-[#5A657D]';
    case 'blue':
    default:
      return 'bg-[#0145F2]';
  }
}
