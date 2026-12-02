import assert from 'node:assert/strict';
import {
  computeSpreadPair,
  computeSpreadDimensions,
  computeSinglePageDimensions
} from '../src/utils/spreadLayout';

console.log('Running Spread Layout Utility Tests...');

assert.deepEqual(computeSpreadPair(1, 5), [1, 2]);
assert.deepEqual(computeSpreadPair(2, 5), [1, 2]);
assert.deepEqual(computeSpreadPair(3, 5), [3, 4]);
assert.deepEqual(computeSpreadPair(4, 5), [3, 4]);
assert.deepEqual(computeSpreadPair(5, 5), [5, null]);
assert.deepEqual(computeSpreadPair(99, 5), [5, null]);
assert.deepEqual(computeSpreadPair(0, 5), [1, 2]);

const spreadLandscape = computeSpreadDimensions(1000, 800, 1 / 1.414);
assert.equal(spreadLandscape.width % 2, 0);
assert.ok(spreadLandscape.width <= 1000);
assert.ok(spreadLandscape.height <= 800);

const spreadTightWidth = computeSpreadDimensions(420, 900, 0.7);
assert.equal(spreadTightWidth.width % 2, 0);
assert.ok(spreadTightWidth.width <= 420);

const singlePortrait = computeSinglePageDimensions(800, 600, 1 / 1.414);
assert.ok(singlePortrait.width <= 800);
assert.ok(singlePortrait.height <= 600);
assert.ok(singlePortrait.height > singlePortrait.width);

const singleLandscape = computeSinglePageDimensions(400, 900, 1.5);
assert.ok(singleLandscape.width <= 400);
assert.ok(singleLandscape.width > singleLandscape.height);

console.log('ALL SPREAD LAYOUT UTILITY TESTS PASSED!');
