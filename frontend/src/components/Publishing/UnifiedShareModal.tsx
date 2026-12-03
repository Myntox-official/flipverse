import React from 'react';
import type { ShareResourceType } from '../../hooks/useResourceSharing';
import { UnifiedShareModal as ModularUnifiedShareModal } from '../sharing/UnifiedShareModal';

interface UnifiedShareModalProps {
  isOpen: boolean;
  type: ShareResourceType;
  id: string;
  title: string;
  isDraft?: boolean;
  chapterStartPage?: number;
  chapterEndPage?: number;
  onClose: () => void;
  onOpenPricing?: () => void;
}

export const UnifiedShareModal: React.FC<UnifiedShareModalProps> = ({
  isOpen,
  type,
  id,
  title,
  isDraft = false,
  chapterStartPage,
  chapterEndPage,
  onClose,
  onOpenPricing
}) => {
  return (
    <ModularUnifiedShareModal
      isOpen={isOpen}
      target={{
        type,
        id,
        title,
        status: isDraft ? 'draft' : 'published',
        chapterStartPage,
        chapterEndPage
      }}
      onClose={onClose}
      onOpenPricing={onOpenPricing}
    />
  );
};
