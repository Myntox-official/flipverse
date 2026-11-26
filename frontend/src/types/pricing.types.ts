import { PlanTier } from './index';

export interface PricingPlan {
  id: PlanTier;
  name: string;
  tagline: string;
  monthlyPrice: number;
  annualPrice: number;
  badge?: string;
  popular?: boolean;
  features: string[];
  ctaLabel: string;
  highlighted?: boolean;
}
