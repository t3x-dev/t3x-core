'use client';

import { useEffect } from 'react';
import { useQuery } from '@/hooks/shared/useQuery';
import { useSession, useSessionUser } from '@/hooks/shared/useSession';
import { getAuthMe } from '@/infrastructure/auth';
import { resolveLocalWorkspaceName, useSettingsStore } from '@/store/settingsStore';

/** Who the pages are for. A server without accounts has one local person. */
export function useAccountIdentity(): { name: string; photo: string | null; local: boolean } {
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const localName = useSettingsStore((state) => state.localWorkspaceName);
  const user = useSessionUser();
  const { setUser } = useSession();
  // Signing in does not say what the photo is, so ask once and remember it.
  const { data } = useQuery({
    queryKey: ['account-photo', user?.id],
    queryFn: () => getAuthMe(),
    enabled: !local && Boolean(user) && user?.avatar_url === undefined,
    staleTime: 600_000,
  });
  useEffect(() => {
    if (data && user?.id === data.id && user.avatar_url === undefined)
      setUser({ ...user, name: data.name, avatar_url: data.avatar_url });
  }, [data, setUser, user]);

  if (local) return { name: resolveLocalWorkspaceName(localName), photo: null, local };
  return {
    name: user?.name || user?.username || 'Account',
    photo: user?.avatar_url ?? null,
    local,
  };
}
