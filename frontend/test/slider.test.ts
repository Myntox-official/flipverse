import assert from 'node:assert/strict';
import { computeSliderPercentage } from '../src/components/ui/sliderUtils';

console.log('Running Shared RangeSlider Utility Tests...');

assert.equal(computeSliderPercentage(50, 0, 100), 50);
assert.equal(computeSliderPercentage(310, 260, 380), 41.67);
assert.equal(computeSliderPercentage(100, 200, 400), 0);
assert.equal(computeSliderPercentage(500, 200, 400), 100);
assert.equal(computeSliderPercentage(10, 10, 10), 0);
assert.equal(computeSliderPercentage(Number.NaN, 0, 100), 0);

console.log('ALL SHARED RANGESLIDER UTILITY TESTS PASSED!');
