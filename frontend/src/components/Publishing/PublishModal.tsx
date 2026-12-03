import React from 'react';
import type { Flipbook } from '../../types';
import { api } from '../../services/api';
import { resolvePageImageUrl } from '../../utils/lazyPageWindow';
import { UnifiedShareModal } from '../sharing/UnifiedShareModal';

interface PublishModalProps {
  flipbook: Flipbook;
  isOpen: boolean;
  onClose: () => void;
  onFlipbookUpdated?: (updated: Flipbook) => void;
}

export const PublishModal: React.FC<PublishModalProps> = ({
  flipbook,
  isOpen,
  onClose,
  onFlipbookUpdated
}) => {
  const isDraft = flipbook.publishStatus === 'draft' || flipbook.status === 'draft';
  const status = isDraft
    ? 'draft'
    : flipbook.visibility === 'unlisted'
      ? 'unlisted'
      : 'published';

  const coverUrl =
    flipbook.thumbnailUrl ||
    (flipbook.pages?.[0] ? resolvePageImageUrl(flipbook.pages[0], false) : null);

  return (
    <UnifiedShareModal
      isOpen={isOpen}
      target={{
        type: 'ebook',
        id: flipbook.id,
        title: flipbook.title,
        status,
        coverUrl
      }}
      onClose={onClose}
      onPublished={() => {
        if (!onFlipbookUpdated) return;
        void api.getFlipbookById(flipbook.id).then(onFlipbookUpdated).catch(() => {});
      }}
    />
  );
};
