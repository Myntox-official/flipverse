import assert from 'node:assert/strict';
import {
  buildSmoothSvgPath,
  computeDropoffInsights,
  detectDeviceType,
  formatDurationClock,
  formatRelativeTime
} from '../src/utils/telemetry';

console.log('Running Analytics Telemetry & Chart Utility Tests...');

assert.equal(detectDeviceType('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 390), 'mobile');
assert.equal(detectDeviceType('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 820), 'tablet');
assert.equal(detectDeviceType('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 1440), 'desktop');
assert.equal(detectDeviceType('CustomUA', 375), 'mobile');

assert.equal(formatDurationClock(0), '0m 0s');
assert.equal(formatDurationClock(84), '1m 24s');
assert.equal(formatDurationClock(3665), '1h 01m');

const now = Date.parse('2026-11-27T00:10:00.000Z');
assert.equal(formatRelativeTime('2026-11-27T00:09:58.000Z', now), 'Just now');
assert.equal(formatRelativeTime('2026-11-27T00:09:40.000Z', now), '20s ago');
assert.equal(formatRelativeTime('2026-11-27T00:05:00.000Z', now), '5m ago');

const paths = buildSmoothSvgPath(
  [
    { x: 0, y: 100 },
    { x: 50, y: 40 },
    { x: 100, y: 70 }
  ],
  120
);
assert.ok(paths.linePath.startsWith('M 0.0 100.0 C '));
assert.ok(paths.areaPath.endsWith('L 100.0 120.0 L 0.0 120.0 Z'));

const dropoff = computeDropoffInsights([
  { pageNumber: 1, views: 10 },
  { pageNumber: 2, views: 8 },
  { pageNumber: 3, views: 2 },
  { pageNumber: 4, views: 2 }
]);
assert.equal(dropoff.peakPage?.pageNumber, 1);
assert.equal(dropoff.biggestDropFromPage, 2);
assert.equal(dropoff.biggestDropPct, 75);
assert.equal(dropoff.retentionByPage[2].shareOfPeakPct, 20);

console.log('ALL ANALYTICS TELEMETRY & CHART TESTS PASSED!');
