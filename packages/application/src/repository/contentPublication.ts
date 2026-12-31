/** Immutable evidence selected by the server for one public Content snapshot.
 * The confirmed body is independent of the lifetime of the source repository.
 */
export type ContentSchemaRelease = {
  canonicalName: string;
  version: string;
  artifactHash: string;
};
