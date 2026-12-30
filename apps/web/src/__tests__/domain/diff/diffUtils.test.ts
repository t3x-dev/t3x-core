import { describe, expect, it } from 'vitest';
import { lcsIndices } from '@/domain/diff/diffUtils';

describe('diffUtils', () => {
  // =========================================================================
  // lcsIndices
  // =========================================================================
  describe('lcsIndices', () => {
    it('finds common subsequence indices', () => {
      const { aIndices, bIndices } = lcsIndices(['a', 'b', 'c'], ['a', 'c']);
      expect(aIndices).toEqual([0, 2]);
      expect(bIndices).toEqual([0, 1]);
    });

    it('handles empty arrays', () => {
      const { aIndices, bIndices } = lcsIndices([], ['a']);
      expect(aIndices).toEqual([]);
      expect(bIndices).toEqual([]);
    });

    it('case-insensitive matching', () => {
      const { aIndices } = lcsIndices(['Hello', 'WORLD'], ['hello', 'world']);
      expect(aIndices).toEqual([0, 1]);
    });

    it('handles no common elements', () => {
      const { aIndices, bIndices } = lcsIndices(['a', 'b'], ['c', 'd']);
      expect(aIndices).toEqual([]);
      expect(bIndices).toEqual([]);
    });
  });
});
