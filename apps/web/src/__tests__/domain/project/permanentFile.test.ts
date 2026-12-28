import { describe, expect, it } from 'vitest';
import { permanentFile, permanentFileHref } from '@/domain/project/objectLocation';
import {
  isSupportedRepositorySuffix,
  repositoryLocation,
} from '@/domain/project/repositoryLocation';

describe('permanent file links', () => {
  it('reads back the path it was made from, and settles on one address', () => {
    const href = permanentFileHref('/acme/config', '12', 'apps/my file#1/checkout.yaml');
    expect(href).toBe('/acme/config/files/12/apps/my%20file%231/checkout.yaml');
    const suffix = href.slice('/acme/config'.length);
    expect(permanentFile(suffix)).toEqual({ commit: '12', path: 'apps/my file#1/checkout.yaml' });
    expect(isSupportedRepositorySuffix(suffix)).toBe(true);
    expect(repositoryLocation('/acme/config', suffix, '')).toBe(href);
  });

  it('refuses addresses without a commit number, a path or valid encoding', () => {
    for (const suffix of [
      '/files',
      '/files/12',
      '/files/0/a.yaml',
      '/files/x/a.yaml',
      '/files/1/%E0',
    ])
      expect(permanentFile(suffix)).toBeNull();
  });
});
