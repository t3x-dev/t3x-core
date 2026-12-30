import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { changeHeadline, type NamedChange } from '@/domain/changes/changePresentation';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { changeMessage } from '@/domain/workspaces/reviewTitle';

/** What one save on the Schema page holds: the schema, and every value that waits in the draft. */
export function schemaSave(
  schema: readonly NamedChange[],
  view?: Pick<
    WorkspaceAuthoringView,
    'netDiff' | 'base' | 'current' | 'moves' | 'hasChanges' | 'schemaHasChanges'
  >,
  /** The server knows of a change that no row shows, such as another version of a module. */
  hidden = false
): { count: number; suggestedTitle: string } {
  const values =
    view && view.hasChanges !== false
      ? proposalChanges(composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves))
      : undefined;
  const schemaCount =
    schema.length || (view?.schemaHasChanges || (hidden && !values?.total) ? 1 : 0);
  return {
    count: schemaCount + (values?.total ?? 0),
    suggestedTitle: values?.total
      ? changeMessage(values, schemaCount > 0)
      : schema.length
        ? `Schema: ${changeHeadline(schema)}`
        : 'Update Schema',
  };
}
