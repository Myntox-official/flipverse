import React from 'react';
import { Flipbook, PlanLimits, PlanTier } from '../../types';
import { useAccessControl } from '../../hooks/useAccessControl';
import {
  HeroSection,
  FlipbookPreviewSection,
  LiveShowcase,
  FeaturesSection,
  HowItWorksSection,
  RoleBreakdownSection,
  PricingSection,
  FaqSection,
  CtaSection
} from './sections';
import { usePdfUpload } from './hooks/usePdfUpload';

export interface HomePageProps {
  onOpenDashboard: () => void;
  onSelectFlipbook: (flipbook: Flipbook) => void;
  onEditFlipbook?: (flipbook: Flipbook) => void;
  onOpenShareToken?: (token: string) => void;
  onCreateFlipbook: (flipbook: Partial<Flipbook>) => Promise<void>;
  onOpenPricing: () => void;
  flipbooks: Flipbook[];
  plans?: Record<PlanTier, PlanLimits> | null;
  isLoading?: boolean;
  flipbooksError?: string | null;
  plansError?: string | null;
  onRetry?: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  onOpenDashboard,
  onSelectFlipbook,
  onOpenShareToken,
  onCreateFlipbook,
  onOpenPricing,
  flipbooks,
  plans,
  isLoading = false,
  flipbooksError = null,
  plansError = null,
  onRetry
}) => {
  const { isSignedIn, plan, canGenerate, quotas } = useAccessControl();
  const { isConverting, progress, error, uploadAndConvert } = usePdfUpload({
    onCreateFlipbook,
    onSuccess: onOpenDashboard
  });

  const heroFlipbook = flipbooks[0] || null;

  const quotaBlockedReason =
    isSignedIn && !canGenerate
      ? quotas && quotas.maxLifetimeEbooks !== null && quotas.ebooksRemaining === 0
        ? `${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan limit reached (${quotas.ebooksUsed}/${quotas.maxLifetimeEbooks} lifetime ebooks). Upgrade to continue.`
        : 'Viewer role has read-only access in this workspace.'
      : null;

  const handleHeroFileSelect = (file: File) => {
    if (!isSignedIn) {
      try {
        sessionStorage.setItem('fv_pending_upload_name', file.name);
      } catch {
      }
      onOpenDashboard();
      return;
    }
    void uploadAndConvert(file);
  };

  return (
    <div className="w-full bg-[#EDF1F5] text-[#0F172A] font-sans selection:bg-[#EEF3FF] selection:text-[#0145F2] overflow-x-hidden">

      <HeroSection
        onFileSelect={handleHeroFileSelect}
        onPrimaryCtaClick={onOpenDashboard}
        onOpenPricing={onOpenPricing}
        featuredFlipbook={heroFlipbook}
        isConverting={isConverting}
        progress={progress}
        error={error}
        isSignedIn={isSignedIn}
        canGenerate={canGenerate}
        quotaBlockedReason={quotaBlockedReason}
      />

      <LiveShowcase
        flipbooks={flipbooks}
        isLoading={isLoading}
        error={flipbooksError}
        onRetry={onRetry}
        onSelectFlipbook={onSelectFlipbook}
        onOpenShareToken={onOpenShareToken}
        onCreateClick={onOpenDashboard}
      />

      <FeaturesSection />

      <HowItWorksSection />

      <RoleBreakdownSection />

      <FlipbookPreviewSection flipbook={heroFlipbook} />

      <PricingSection
        plans={plans}
        isLoading={isLoading}
        error={plansError}
        onRetry={onRetry}
        onOpenPricing={onOpenPricing}
      />

      <FaqSection />

      <CtaSection
        onOpenDashboard={onOpenDashboard}
        onOpenPricing={onOpenPricing}
      />
    </div>
  );
};
