import assert from 'node:assert';
import { cn } from '../src/utils/cn';
import { formatBytes, formatNumber } from '../src/utils/formatters';
import { validatePdfFile } from '../src/utils/fileValidation';
import { PLAN_COMPARISON_SECTIONS, resolvePlans, resolvePlansFromCatalog } from '../src/features/home/data/pricing.data';
import { computeSpreadPair, computeSpreadDimensions } from '../src/utils/spreadLayout';

console.log('Running Frontend Home & Utilities Unit Tests...');

assert.strictEqual(cn('px-4', 'py-2', false && 'hidden', 'text-white'), 'px-4 py-2 text-white');
assert.strictEqual(cn('btn', { 'btn-active': true, 'btn-disabled': false }), 'btn btn-active');

assert.strictEqual(formatBytes(0), '0 B');
assert.strictEqual(formatBytes(1024), '1 KB');
assert.strictEqual(formatBytes(1048576), '1 MB');
assert.strictEqual(formatNumber(1234), '1,234');

const fakeValidPdf = {
  name: 'test.pdf',
  type: 'application/pdf',
  size: 5 * 1024 * 1024
} as File;
assert.strictEqual(validatePdfFile(fakeValidPdf, 100).valid, true);

const fakeOversizePdf = {
  name: 'huge.pdf',
  type: 'application/pdf',
  size: 150 * 1024 * 1024
} as File;
assert.strictEqual(validatePdfFile(fakeOversizePdf, 100).valid, false);

const fakeTxt = {
  name: 'file.txt',
  type: 'text/plain',
  size: 1000
} as File;
assert.strictEqual(validatePdfFile(fakeTxt, 100).valid, false);

assert.strictEqual(resolvePlans(null).length, 0);
const plans = resolvePlans({
  free: {
    tier: 'free',
    name: 'Free',
    priceMonthly: 0,
    priceAnnual: 0,
    flipbookLimit: 3,
    dailyShareLimit: 0,
    storageLimitMB: 1000,
    removeWatermark: false,
    customLogo: false,
    passwordProtection: false,
    analytics: false,
    leadCapture: false,
    customDomain: false
  },
  standard: {
    tier: 'standard',
    name: 'Standard',
    priceMonthly: 12,
    priceAnnual: 99,
    flipbookLimit: -1,
    dailyShareLimit: 200,
    storageLimitMB: 10000,
    removeWatermark: true,
    customLogo: true,
    passwordProtection: true,
    analytics: true,
    leadCapture: false,
    customDomain: false
  },
  enterprise: {
    tier: 'enterprise',
    name: 'Enterprise',
    priceMonthly: 49,
    priceAnnual: 399,
    flipbookLimit: -1,
    dailyShareLimit: null,
    storageLimitMB: 100000,
    removeWatermark: true,
    customLogo: true,
    passwordProtection: true,
    analytics: true,
    leadCapture: true,
    customDomain: true
  }
});
assert.strictEqual(plans.length, 3);
assert.strictEqual(plans[0].tier, 'free');
assert.strictEqual(plans[1].tier, 'standard');
assert.strictEqual(plans[1].popular, true);
assert.strictEqual(plans[2].tier, 'enterprise');
assert.ok(plans[0].featureItems.length >= 7);
assert.ok(plans[1].featureItems.length >= 9);
assert.ok(plans[2].featureItems.length >= 8);
assert.ok(PLAN_COMPARISON_SECTIONS.length >= 5);

const fallbackCatalogPlans = resolvePlansFromCatalog([
  {
    slug: 'free',
    name: 'Free',
    tagline: 'Starter',
    badgeText: null,
    isPopular: false,
    isActive: true,
    sortOrder: 1,
    currency: 'INR',
    monthlyPricePaise: 0,
    annualPricePaise: 0,
    annualDiscountPct: 0,
    razorpayMonthlyPlanId: null,
    razorpayAnnualPlanId: null,
    defaultPaidRole: 'viewer',
    allowedRoles: ['viewer'],
    maxEbooksLifetime: 3,
    canShareLinks: false,
    dailyShareLimit: 0,
    storageLimitMb: 1024,
    canCreateOrgs: false,
    removeWatermark: false,
    customBranding: false,
    passwordProtect: false,
    readerTelemetry: false,
    features: []
  }
]);
assert.ok(fallbackCatalogPlans[0].featureItems.length >= 7);
assert.strictEqual(
  fallbackCatalogPlans[0].featureItems.find((f) => f.key === 'sharing')?.included,
  false
);

assert.deepStrictEqual(computeSpreadPair(1, 6), [1, 2]);
assert.deepStrictEqual(computeSpreadPair(2, 6), [1, 2]);
assert.deepStrictEqual(computeSpreadPair(3, 6), [3, 4]);
assert.deepStrictEqual(computeSpreadPair(5, 5), [5, null]);
assert.deepStrictEqual(computeSpreadPair(1, 1), [1, null]);

const a4Ratio = 596 / 842;
const desktopFit = computeSpreadDimensions(1200, 600, a4Ratio);
assert.strictEqual(desktopFit.width % 2, 0);
assert.ok(Math.abs(desktopFit.width / desktopFit.height - a4Ratio * 2) < 0.02);

const narrowFit = computeSpreadDimensions(480, 800, a4Ratio);
assert.strictEqual(narrowFit.width % 2, 0);
assert.ok(Math.abs(narrowFit.width / narrowFit.height - a4Ratio * 2) < 0.02);

console.log('ALL FRONTEND UTILITY TESTS PASSED!');
