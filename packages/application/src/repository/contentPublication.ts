/** Immutable evidence selected by the server for one public Content snapshot.
 * The confirmed body is independent of the lifetime of the source repository.
 */
export type ContentSchemaRelease = {
  canonicalName: string;
  version: string;
  artifactHash: string;
};

export interface PreparedContentPublication {
  namespaceId: string;
  sourceProjectId: string;
  commitDigest: string;
  stateDigest: string;
  schemaHash: string | null;
  preview: {
    previewDigest: string;
    publication: {
      title: string;
      summary: string;
      tags: string[];
      bodyFormat: string;
      body: unknown;
      bodyHash: string;
      schemaStatus: 'bound' | 'unbound' | 'unknown';
      schemaRelease: ContentSchemaRelease | null;
      sourceProject: { projectId: string } | null;
    };
  };
}

export class StaleContentPreviewError extends Error {}

/** Call with a freshly authorized, recomputed preview in the writer transaction. */
export function confirmContentPublication(
  prepared: PreparedContentPublication,
  expectedPreviewDigest: string,
  publishedBy: string
) {
  const { preview, namespaceId, sourceProjectId, commitDigest, stateDigest, schemaHash } = prepared;
  if (preview.previewDigest !== expectedPreviewDigest) {
    throw new StaleContentPreviewError(
      'The public preview changed. Review it again before publishing.'
    );
  }
  const {
    title,
    summary,
    tags,
    bodyFormat,
    body,
    bodyHash,
    schemaStatus,
    schemaRelease,
    sourceProject,
  } = preview.publication;
  return {
    namespaceId,
    sourceProjectId,
    commitDigest,
    stateDigest,
    schemaHash,
    previewDigest: expectedPreviewDigest,
    publishedBy,
    title,
    summary,
    tags,
    bodyFormat,
    body,
    bodyHash,
    schemaStatus,
    schemaRelease,
    // Only an association visible in the confirmed preview can be shown on future reads.
    showSource: sourceProject?.projectId === sourceProjectId,
  };
}
