import { describe, expect, it } from 'vitest';
import { toPgIntArray, toPgTextArray, toPgUuidArray } from '../src/platform/postgres/tx';

describe('Postgres array literal helpers', () => {
  it('formats text arrays safely', () => {
    expect(toPgTextArray()).toBe('{}');
    expect(toPgTextArray(null)).toBe('{}');
    expect(toPgTextArray([])).toBe('{}');
    expect(toPgTextArray(['https://example.com'])).toBe('{"https://example.com"}');
    expect(toPgTextArray(['a"b', 'c\\d', 'e,f'])).toBe('{"a\\"b","c\\\\d","e,f"}');
  });

  it('formats uuid arrays safely', () => {
    expect(toPgUuidArray()).toBe('{}');
    expect(toPgUuidArray([])).toBe('{}');
    expect(toPgUuidArray(['6a796269-878c-4db9-9c44-96ed7a1bd723'])).toBe(
      '{6a796269-878c-4db9-9c44-96ed7a1bd723}'
    );
    expect(
      toPgUuidArray([
        '6a796269-878c-4db9-9c44-96ed7a1bd723',
        'aacee2b7-02a5-4f18-9d5e-000aa7d13a14'
      ])
    ).toBe('{6a796269-878c-4db9-9c44-96ed7a1bd723,aacee2b7-02a5-4f18-9d5e-000aa7d13a14}');
  });

  it('formats int arrays safely', () => {
    expect(toPgIntArray()).toBe('{}');
    expect(toPgIntArray([])).toBe('{}');
    expect(toPgIntArray([1, 2.9, Number.NaN, 10])).toBe('{1,2,10}');
  });
});
