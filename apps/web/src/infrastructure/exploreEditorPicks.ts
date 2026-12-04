import { ExploreEditorPicksSchema } from '@t3x-dev/api-client';
import { readGuestExplore } from './explore';
export async function fetchExploreEditorPicks(type: string, signal: AbortSignal) {
  return ExploreEditorPicksSchema.parse(
    await readGuestExplore(`picks?type=${encodeURIComponent(type)}`, signal)
  );
}
