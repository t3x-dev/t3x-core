import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { composeDraftChangeCards } from './composeDraftChanges';
import { proposalChanges } from './proposalChanges';

const longest = 120;

/** The Review reason becomes the commit title, so it says what changed in plain words. */
export function reviewTitle(
  view: Pick<WorkspaceAuthoringView, 'netDiff' | 'base' | 'current' | 'moves' | 'schemaHasChanges'>
) {
  const { headline, total } = proposalChanges(
    composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
  );
  if (!total) return view.schemaHasChanges ? 'Update Schema' : 'Review Workspace draft';
  const title = headline + (view.schemaHasChanges ? ' and update Schema' : '');
  // Break on whole characters. A title is one line in every list that shows it.
  const characters = Array.from(title.replace(/\s+/g, ' '));
  return characters.length > longest
    ? characters
        .slice(0, longest - 1)
        .join('')
        .trimEnd() + '…'
    : characters.join('');
}
