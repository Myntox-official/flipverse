import assert from 'node:assert/strict';
import {
  computeDropdownPosition,
  getNextEnabledOptionIndex
} from '../src/components/ui/dropdownUtils';

console.log('Running Shared Dropdown Utility Tests...');

const bottomPlacement = computeDropdownPosition(
  { top: 100, left: 200, right: 340, bottom: 142, width: 140, height: 42 },
  { width: 1280, height: 800 },
  { estimatedHeight: 176, minWidth: 168, align: 'left' }
);
assert.equal(bottomPlacement.placement, 'bottom');
assert.equal(bottomPlacement.top, 148);
assert.equal(bottomPlacement.left, 200);
assert.equal(bottomPlacement.width, 168);

const rightAlignedClamped = computeDropdownPosition(
  { top: 100, left: 10, right: 120, bottom: 142, width: 110, height: 42 },
  { width: 1280, height: 800 },
  { estimatedHeight: 160, minWidth: 180, align: 'right' }
);
assert.equal(rightAlignedClamped.left, 8);
assert.equal(rightAlignedClamped.width, 180);

const topFlipped = computeDropdownPosition(
  { top: 720, left: 900, right: 1050, bottom: 762, width: 150, height: 42 },
  { width: 1280, height: 800 },
  { estimatedHeight: 180, minWidth: 160, align: 'right' }
);
assert.equal(topFlipped.placement, 'top');
assert.equal(topFlipped.top, 720 - 6 - 180);
assert.equal(topFlipped.left, 1050 - 160);

const options = [
  { value: 'a', disabled: false },
  { value: 'b', disabled: true },
  { value: 'c', disabled: false }
];
assert.equal(getNextEnabledOptionIndex(options, 0, 1), 2);
assert.equal(getNextEnabledOptionIndex(options, 2, 1), 0);
assert.equal(getNextEnabledOptionIndex(options, 0, -1), 2);
assert.equal(getNextEnabledOptionIndex(options, -1, 'first'), 0);
assert.equal(getNextEnabledOptionIndex(options, -1, 'last'), 2);
assert.equal(
  getNextEnabledOptionIndex([{ value: 'x', disabled: true }], 0, 1),
  -1
);

console.log('ALL SHARED DROPDOWN UTILITY TESTS PASSED!');
