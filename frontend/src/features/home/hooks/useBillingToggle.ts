import { useState, useCallback } from 'react';

export type BillingCycle = 'monthly' | 'annual';

export function useBillingToggle(initialCycle: BillingCycle = 'annual') {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(initialCycle);

  const toggleBilling = useCallback(() => {
    setBillingCycle(prev => (prev === 'monthly' ? 'annual' : 'monthly'));
  }, []);

  const calculateEffectiveMonthlyPrice = useCallback(
    (monthlyPrice: number, annualPrice: number): number => {
      if (monthlyPrice === 0) return 0;
      if (billingCycle === 'annual') {
        return Math.round(annualPrice / 12);
      }
      return monthlyPrice;
    },
    [billingCycle]
  );

  return {
    billingCycle,
    setBillingCycle,
    toggleBilling,
    isAnnual: billingCycle === 'annual',
    calculateEffectiveMonthlyPrice
  };
}
