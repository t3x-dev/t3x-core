import { describe, expect, it } from 'vitest';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';

describe('source evidence navigation', () => {
  it('binds repository, source, commit, branch, turn, and return identity', () => {
    const href = repositoryConversationSourceHref({
      projectId: 'proj/one',
      conversationId: 'conv/one',
      branch: 'release/next',
      commitId: 'sha256:abc',
      turnHash: 'sha256:turn',
      returnTo: '/project/proj%2Fone?view=canvas&commit=sha256%3Aabc',
    });

    expect(href).toBe(
      '/project/proj%2Fone/sources/conversations/conv%2Fone?branch=release%2Fnext&commit=sha256%3Aabc&turn=sha256%3Aturn&returnTo=%2Fproject%2Fproj%252Fone%3Fview%3Dcanvas%26commit%3Dsha256%253Aabc'
    );
  });
});
