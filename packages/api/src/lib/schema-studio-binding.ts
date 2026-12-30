import { resolveWorkspaceSchemaBindingMode } from '@t3x-dev/application';
import { type AnyDB, saveYSchemaCompositionSnapshot } from '@t3x-dev/storage';
import { sha256CompositionValue } from '@t3x-dev/yschema';
import type { FieldOrder } from './field-order';
import type { compileStudioSelection } from './schema-studio-preview';

type Selection = Pick<
  Awaited<ReturnType<typeof compileStudioSelection>>,
  | 'composition'
  | 'nodeProvenance'
  | 'origins'
  | 'renderPlan'
  | 'schemaHash'
  | 'selectionHash'
  | 'sources'
> & { schema: object };

/** The first Schema of a Workspace, and the immutable copy its project keeps of it. */
export async function studioSchemaBinding(
  projectId: string,
  selection: Selection,
  options: { rootKey: string; published: boolean; fieldOrder?: FieldOrder }
) {
  const { rootKey } = options;
  const compositionHash = await sha256CompositionValue({
    selectionHash: selection.selectionHash,
    schemaHash: selection.schemaHash,
  });
  const compositionId = `studio:${compositionHash}`;
  const only = selection.sources.length === 1 ? selection.sources[0] : undefined;
  return {
    binding: {
      rootKey,
      canonicalName: compositionId,
      schemaName: only?.canonicalName ?? 'Studio selection',
      version: only?.version ?? '1',
      mode: resolveWorkspaceSchemaBindingMode({
        source: options.published ? 'published_schema' : 'workspace_schema',
      }),
      schemaHash: selection.schemaHash,
      compositionId,
      compositionRevision: 1,
      compositionHash,
      studioSources: selection.sources,
    },
    saveSnapshot: (db: AnyDB) =>
      saveYSchemaCompositionSnapshot(db, {
        snapshot_id: `studio_${projectId}_${compositionHash.slice(7)}`,
        project_id: projectId,
        composition_id: compositionId,
        composition_revision: 1,
        composition_hash: compositionHash,
        compiled_schema_hash: selection.schemaHash,
        compiler_version: 'studio-selection@1',
        manifest_json: {
          apiVersion: 't3x.dev/studio-selection/v1',
          // A later read of the commit must find the content under the same name.
          ...(rootKey === 'candidate' ? {} : { rootKey }),
          ...(options.fieldOrder?.length ? { fieldOrder: options.fieldOrder } : {}),
          sources: selection.sources,
          selectionHash: selection.selectionHash,
          studioComposition: selection.composition,
          nodeProvenance: selection.nodeProvenance,
        },
        schema_json: { ...selection.schema },
        render_plan_json: selection.renderPlan,
        origins_json: selection.origins,
      }),
  };
}
