import { ExploreLikeSchema, ExploreLikesSchema, ExploreShowcaseSchema } from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';
import { readGuestExplore } from './explore';

export async function fetchExploreShowcase(_key: string, signal?: AbortSignal) {
  return ExploreShowcaseSchema.parse(await readGuestExplore('showcase', signal));
}

export async function fetchExploreLikes(_scope: string, signal?: AbortSignal) {
  return ExploreLikesSchema.parse(
    await handleResponse(
      await fetchWithTimeout(`${API_V1}/explore/likes`, undefined, undefined, signal)
    )
  );
}

export async function saveExploreLike(id: string, liked: boolean) {
  return ExploreLikeSchema.parse(
    await handleResponse(
      await fetchWithTimeout(`${API_V1}/explore/likes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, liked }),
      })
    )
  );
}
