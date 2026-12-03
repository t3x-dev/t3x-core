import { createHash } from 'node:crypto';
import { decodeRepositorySemanticState, type TreeNode } from '@t3x-dev/core';
import { canonicalizeProtocolValue, type ProtocolValue } from '@t3x-dev/transition';
import { verifyCommittedStateIdentity } from './exportState';

export class UnsupportedContentSnapshotError extends Error {}

function assertSupportedKeys(value: object, keys: string[]) {
  if (Object.keys(value).some((key) => !keys.includes(key))) {
    throw new UnsupportedContentSnapshotError(
      'This version contains additional semantic fields that cannot be published in full.'
    );
  }
}

function checkTree(tree: TreeNode) {
  assertSupportedKeys(tree, ['key', 'slots', 'children']);
  tree.children.forEach(checkTree);
}

// Repository resource authorities from MCP, including the legacy source-thread alias,
// and the Workspace revision URI used by the authoring service.
const repositoryResourceHosts = new Set([
  'projects',
  'source-threads',
  'conversations',
  'leaves',
  'merge-drafts',
  'workspaces',
]);

function isRepositoryResource(endpoint: string) {
  if (!endpoint.includes(':')) return false;
  try {
    const uri = new URL(endpoint);
    return uri.protocol === 't3x:' && repositoryResourceHosts.has(uri.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** The public format carries complete business values and no repository-scoped metadata. */
export function prepareContentSnapshotBody(
  input: Parameters<typeof verifyCommittedStateIdentity>[0]
) {
  const { sourceState } = verifyCommittedStateIdentity(input);
  let body: ReturnType<typeof decodeRepositorySemanticState>;
  try {
    body = decodeRepositorySemanticState(input.state);
  } catch {
    throw new UnsupportedContentSnapshotError(
      'This committed State does not contain a complete supported semantic Content document.'
    );
  }
  assertSupportedKeys(input.state.value as object, ['domain', 'version', 'content']);
  assertSupportedKeys(body, ['trees', 'relations']);
  body.trees.forEach(checkTree);
  for (const relation of body.relations) {
    if (
      Object.hasOwn(relation, 'from_project') ||
      Object.hasOwn(relation, 'to_project') ||
      isRepositoryResource(relation.from) ||
      isRepositoryResource(relation.to)
    ) {
      throw new UnsupportedContentSnapshotError(
        'This version contains a repository-qualified relation. Its repository or resource identity cannot remain private in a fixed public snapshot.'
      );
    }
    assertSupportedKeys(relation, ['from', 'to', 'type']);
  }
  const bytes = canonicalizeProtocolValue(body as unknown as ProtocolValue);
  return {
    stateDigest: sourceState.digest,
    body,
    bodyFormat: 't3x.semantic-content/v1' as const,
    bodyHash: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
  };
}
