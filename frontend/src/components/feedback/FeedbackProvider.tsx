import React, { useEffect, useState } from 'react';
import { ConfirmDialogProvider } from './ConfirmDialogProvider';
import { FlipverseToaster } from './FlipverseToaster';
import { StatusBanner } from './StatusBanner';

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [offline, setOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  return (
    <ConfirmDialogProvider>
      {offline && (
        <div className="sticky top-0 z-[95] px-4 py-2 bg-[#EDF1F5] border-b border-[#E2E8F0]">
          <StatusBanner
            variant="warning"
            title="You are offline."
            message="Changes cannot be saved until your connection returns."
          />
        </div>
      )}
      {children}
      <FlipverseToaster />
    </ConfirmDialogProvider>
  );
};
