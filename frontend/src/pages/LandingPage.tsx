import React from 'react';
import { Flipbook, PlanLimits, PlanTier } from '../types';
import { HomePage } from '../features/home/HomePage';

export interface LandingPageProps {
  onOpenDashboard: () => void;
  onSelectFlipbook: (flipbook: Flipbook) => void;
  onEditFlipbook: (flipbook: Flipbook) => void;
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

export const LandingPage: React.FC<LandingPageProps> = (props) => {
  return <HomePage {...props} />;
};
