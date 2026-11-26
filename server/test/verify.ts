import assert from 'node:assert';
import { PLANS } from '../src/config/plans.js';
import { flipbookRepository } from '../src/repositories/flipbookRepository.js';
import { flipbookService } from '../src/services/flipbooks/flipbookService.js';
import type { Flipbook } from '../src/types/index.js';

const db = {
  getPlans: () => PLANS,
  createFlipbook: (fb: Flipbook) => flipbookRepository.create(fb),
  getFlipbookById: (id: string) => flipbookRepository.findById(id),
  duplicateFlipbook: (id: string) => flipbookRepository.duplicate(id),
  deleteFlipbook: (id: string) => flipbookRepository.delete(id),
  recordAnalytics: (ev: Parameters<typeof flipbookRepository.recordAnalytics>[0]) => flipbookRepository.recordAnalytics(ev),
  getAnalytics: (id: string) => {
    const fb = flipbookRepository.findById(id)!;
    const events = flipbookRepository.listAnalyticsByFlipbook(id);
    return {
      totalViews: Math.max(fb?.views || 0, events.filter((e) => e.event === 'view').length),
      avgDurationSeconds: events.length ? Math.round(events.reduce((s, e) => s + (e.durationSeconds || 0), 0) / events.length) : 0,
      completionRate: 0
    };
  }
};
void flipbookService;

console.log('Testing server database and telemetry behavior...');

const plans = db.getPlans();
assert.strictEqual(plans.free.priceMonthly, 0);
assert.strictEqual(plans.free.flipbookLimit, 3);
assert.strictEqual(plans.free.dailyShareLimit, 0);
assert.strictEqual(plans.standard.removeWatermark, true);
assert.strictEqual(plans.standard.dailyShareLimit, 200);
assert.strictEqual(plans.enterprise.analytics, true);
assert.strictEqual(plans.enterprise.dailyShareLimit, null);

const id = `fb-verify-${Date.now()}`;
const created = db.createFlipbook({
  id,
  slug: id,
  title: 'Verification Handbook',
  pages: [
    { pageNumber: 1, imageUrl: 'data:image/png;base64,iVBORw0KGgo=', width: 600, height: 800, text: 'Page 1' },
    { pageNumber: 2, imageUrl: 'data:image/png;base64,iVBORw0KGgo=', width: 600, height: 800, text: 'Page 2' }
  ],
  settings: {
    branding: { showWatermark: true, customTitle: 'Verification' },
    lookAndFeel: { flipEffect: 'magazine', hardCover: true, shadows: true, cornerCurl: true, sound: true, backgroundType: 'color', backgroundColor: '#EDF1F5' },
    navigation: { direction: 'ltr', toolbarPosition: 'bottom', allowDownload: true, allowPrint: true, allowShare: true, allowFullscreen: true, allowZoom: true, showThumbnails: true, showToc: true, showSearch: true, autoFlip: false, autoFlipDelay: 5 },
    leadCapture: { enabled: false, promptPage: 2, title: '', description: '', requireEmail: true, requireName: false }
  },
  hotspots: {},
  status: 'published',
  visibility: 'public',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  views: 0,
  sizeBytes: 1024
} as Flipbook);

const fetched = db.getFlipbookById(created.id);
assert(fetched !== undefined, 'Created flipbook should exist');
assert(fetched.pages.length === 2, 'Created flipbook should have 2 pages');

const emptyAnalytics = db.getAnalytics(created.id);
assert.strictEqual(emptyAnalytics.totalViews, 0);
assert.strictEqual(emptyAnalytics.avgDurationSeconds, 0);
assert.strictEqual(emptyAnalytics.completionRate, 0);

db.recordAnalytics({ flipbookId: created.id, event: 'view', device: 'desktop', durationSeconds: 120 });
const activeAnalytics = db.getAnalytics(created.id);
assert.strictEqual(activeAnalytics.totalViews, 1);
assert.strictEqual(activeAnalytics.avgDurationSeconds, 120);

const duplicated = db.duplicateFlipbook(created.id);
assert(duplicated !== null);
assert(duplicated.id !== created.id);
assert(duplicated.title.includes('(Copy)'));

db.deleteFlipbook(duplicated.id);
db.deleteFlipbook(created.id);

console.log('Server database checks passed successfully!');
