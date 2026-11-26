import React, { useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { Flipbook } from '../../types';

export interface DeleteConfirmModalProps {
  flipbook: Flipbook | null;
  onCancel: () => void;
  onConfirm: (flipbook: Flipbook) => Promise<void>;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  flipbook,
  onCancel,
  onConfirm
}) => {
  const [deleting, setDeleting] = useState(false);

  if (!flipbook) return null;

  const handleConfirm = async () => {
    setDeleting(true);
    try {
      await onConfirm(flipbook);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/30 backdrop-blur-xs p-4"
    >
      <div className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg max-w-md w-full p-6 shadow-card space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 id="delete-modal-title" className="text-base font-extrabold text-[#0A1128]">
                Delete Flipbook Permanently?
              </h3>
              <p className="text-xs text-[#5A657D] mt-0.5 line-clamp-1">{flipbook.title}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            aria-label="Close delete dialog"
            className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#EDF1F5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/20 text-xs text-[#0A1128] leading-relaxed">
          Deleting <strong className="font-bold">{flipbook.title}</strong> removes the publication and its rendered assets permanently. All active QR codes and share links for this flipbook will stop working immediately.
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="px-4 py-2.5 rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] text-xs font-bold text-[#0A1128] hover:bg-[#EDF1F5] transition"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-[#FFFFFF] text-xs font-bold transition disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleting ? 'Deleting...' : 'Delete Permanently'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
