import { describe, expect, it } from 'vitest';
import { workspaceRoutes } from '../../routes/workspaces.openapi';

const documentConfig = {
  openapi: '3.0.0' as const,
  info: { title: 'Transition compatibility test', version: '1.0.0' },
};

describe('Transition compatibility OpenAPI policy', () => {
  it('blocks deprecation until the canonical task replacement reaches parity', () => {
    const workspaceDocument = workspaceRoutes.getOpenAPIDocument(documentConfig);

    expect(
      workspaceDocument.paths['/v1/projects/{projectId}/workspaces/{workspaceId}/transition/review']
        ?.post?.deprecated
    ).not.toBe(true);
    expect(
      workspaceDocument.paths['/v1/projects/{projectId}/workspaces/{workspaceId}/transition/decide']
        ?.post?.deprecated
    ).not.toBe(true);
  });
});
