import { useEffect, useState } from 'react';
import { checkRepositoryName } from '@/queries/projects';
import { useRepositoryName } from './useRepositoryName';

const NUMBERS_TO_TRY = 20;

async function findFreeName(owner: string, wanted: string, stopped: () => boolean) {
  for (let number = 1; number <= NUMBERS_TO_TRY && !stopped(); number++) {
    const check = await checkRepositoryName(owner, number === 1 ? wanted : `${wanted}-${number}`);
    if (check.available) return { name: check.name, numbered: number > 1 };
    if (!check.valid) return;
  }
  return { name: `${wanted}-${crypto.randomUUID().slice(0, 6)}`, numbered: true };
}

/**
 * A suggested name gets a number by itself when it is taken. A name that the person typed stays as
 * it is, and `free` offers the next one.
 */
export function useFreeProjectName(owner: string, suggestion: string) {
  const [typed, setTyped] = useState<string>();
  const [found, setFound] = useState<{ key: string; name?: string; numbered?: boolean }>();
  const wanted = typed ?? suggestion;
  const key = JSON.stringify([owner, wanted]);
  const result = found?.key === key ? found : undefined;
  const name = typed ?? result?.name ?? suggestion;
  const check = useRepositoryName(owner, name);
  const taken = check.result?.valid === true && !check.result.available;
  const search = typed === undefined || taken;
  useEffect(() => {
    // Without an owner there is nothing to look in, and asking anyway is refused.
    if (!search || !owner) return;
    let stopped = false;
    void findFreeName(owner, wanted, () => stopped).then(
      (free) => {
        if (!stopped) setFound({ key, ...free });
      },
      () => {
        if (!stopped) setFound({ key });
      }
    );
    return () => {
      stopped = true;
    };
  }, [search, owner, wanted, key]);
  const looking = typed === undefined && !result;
  return {
    name,
    setName: setTyped,
    check,
    /** Nothing to report while the page itself is still looking for a name. */
    problem:
      looking || check.canSubmit ? undefined : (check.error ?? check.result?.message ?? undefined),
    /** The next name that is not taken. */
    free: taken && result?.name !== name ? result?.name : undefined,
    numbered: typed === undefined && result?.numbered === true,
    ready: !looking && check.canSubmit,
  };
}
