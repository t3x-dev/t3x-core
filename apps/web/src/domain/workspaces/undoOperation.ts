import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import { placeOfPath } from '@t3x-dev/yops';
import { splitPlace } from './draftPlaces';
import type { ProposalChange } from './proposalChanges';

/**
 * The one operation that puts a value back as it was committed. A moved value, or one that is an
 * item of a list, has no single step back, so it is undone with the whole draft.
 */
export function undoOperation(
  row: Pick<ProposalChange, 'path' | 'beforePath' | 'kind' | 'before'>
): TransitionProtocolValue | undefined {
  const last = row.path.split('/').at(-1)!;
  if (row.beforePath !== undefined && row.beforePath !== row.path) return;
  if (/^\[/.test(last)) return;
  if (row.kind === 'added') return { remove: placeOfPath(row.path) };
  if (row.before === undefined) return;
  if (row.kind === 'edited') return { set: placeOfPath(row.path), to: row.before };
  if (row.kind === 'removed' && !row.path.includes('['))
    return { add: row.before, ...splitPlace(row.path) };
}
