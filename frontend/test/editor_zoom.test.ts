import assert from 'node:assert/strict';
import {
  DEFAULT_EDITOR_ZOOM,
  MAX_EDITOR_ZOOM,
  MIN_EDITOR_ZOOM,
  clampEditorZoom
} from '../src/utils/editorDefaults';

console.log('Running Editor Zoom Utility Tests...');

assert.equal(DEFAULT_EDITOR_ZOOM, 100);
assert.equal(clampEditorZoom(100), 100);
assert.equal(clampEditorZoom(10), MIN_EDITOR_ZOOM);
assert.equal(clampEditorZoom(350), MAX_EDITOR_ZOOM);
assert.equal(clampEditorZoom(124.6), 125);
assert.equal(clampEditorZoom(Number.NaN), DEFAULT_EDITOR_ZOOM);

console.log('ALL EDITOR ZOOM UTILITY TESTS PASSED!');
