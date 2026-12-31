import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { composeDraftChangeCards } from './composeDraftChanges';
import { type ProposalChanges, proposalChanges } from './proposalChanges';

const longest = 120;

/** The Review reason becomes the commit title, so it says what changed in plain words. */
export function reviewTitle(
  view: Pick<WorkspaceAuthoringView, 'netDiff' | 'base' | 'current' | 'moves' | 'schemaHasChanges'>
) {
  return changeMessage(
    proposalChanges(composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)),
    view.schemaHasChanges
  );
}

export function changeMessage(
  { message, total }: Pick<ProposalChanges, 'message' | 'total'>,
  schemaHasChanges?: boolean
) {
  if (!total) return schemaHasChanges ? 'Update Schema' : 'Review Workspace draft';
  const title = message + (schemaHasChanges ? ' and update Schema' : '');
  // Break on whole characters. A title is one line in every list that shows it.
  const characters = Array.from(title.replace(/\s+/g, ' '));
  return characters.length > longest
    ? characters
        .slice(0, longest - 1)
        .join('')
        .trimEnd() + '…'
    : characters.join('');
}

/** A branch name that says the same as the title, such as update-3-fields-in-summary. */
export function branchNameFor(title: string) {
  const name = title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return Array.from(name).slice(0, 48).join('').replace(/-+$/, '') || 'my-changes';
}
