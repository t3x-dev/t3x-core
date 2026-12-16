import { describe, expect, it } from 'vitest';
import { catalogTagKey, normalizeCatalogTags } from './catalog-tags';

describe('catalog tag identity', () => {
  it('trims, drops blanks and case duplicates while retaining first spelling', () => {
    expect(normalizeCatalogTags(['  Research ', '', 'research', 'Reseach', ' RESEACH '])).toEqual([
      'Research',
      'Reseach',
    ]);
    expect(catalogTagKey(' RESEARCH ')).toBe('research');
  });

  it('keeps an existing spelling when metadata is edited', () => {
    expect(normalizeCatalogTags(['planning', 'New'], ['Planning', 'unused'])).toEqual([
      'Planning',
      'New',
    ]);
  });
});
