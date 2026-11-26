import assert from 'node:assert/strict';
import {
  computeVisiblePageWindow,
  hydratePagesFromManifest,
  resolvePageImageUrl
} from '../src/utils/lazyPageWindow';

console.log('🧪 Running Lazy Page Window Unit Tests...');

assert.deepEqual(computeVisiblePageWindow(1, 10, 1), [1, 2]);
assert.deepEqual(computeVisiblePageWindow(5, 10, 1), [4, 5, 6]);
assert.deepEqual(computeVisiblePageWindow(10, 10, 1), [9, 10]);
assert.deepEqual(computeVisiblePageWindow(1, 0, 1), []);

const samplePage = {
  pageNumber: 3,
  imageUrl: '/fallback.jpg',
  lowResUrl: '/low/003.webp',
  highResUrl: '/high/003.webp',
  width: 800,
  height: 1100
};
assert.equal(resolvePageImageUrl(samplePage, false), '/low/003.webp');
assert.equal(resolvePageImageUrl(samplePage, true), '/high/003.webp');

const hydrated = hydratePagesFromManifest(
  {
    pages: [
      { page_number: 2, high_res_url: 'high/002.webp', low_res_url: 'low/002.webp', width: 800, height: 1100 },
      { pageNumber: 1, highResUrl: 'high/001.webp', thumbUrl: 'thumb/001.webp', width: 800, height: 1100 }
    ]
  },
  'https://cdn.example.com/books/book-1/manifest.json'
);
assert.equal(hydrated.length, 2);
assert.equal(hydrated[0].pageNumber, 1);
assert.equal(hydrated[0].highResUrl, 'https://cdn.example.com/books/book-1/high/001.webp');
assert.equal(hydrated[0].lowResUrl, 'https://cdn.example.com/books/book-1/thumb/001.webp');
assert.equal(hydrated[1].pageNumber, 2);
assert.equal(hydrated[1].lowResUrl, 'https://cdn.example.com/books/book-1/low/002.webp');

console.log('✅ Lazy Page Window tests passed!');
