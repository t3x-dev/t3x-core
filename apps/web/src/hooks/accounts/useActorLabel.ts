'use client';

import {
  composeActorLabel,
  isImportedActor,
  isMachineCredential,
  machineActorLabel,
} from '@/domain/composePresentation';
import { useQuery } from '@/hooks/shared/useQuery';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';

function batches(ids: string[], size: number) {
  return Array.from({ length: Math.ceil(ids.length / size) }, (_, index) =>
    ids.slice(index * size, (index + 1) * size)
  );
}

export function useActorProfiles(actorIds: readonly (string | undefined)[]) {
  const userIds = [
    ...new Set(actorIds.flatMap((id) => (id?.startsWith('user:') ? [id.slice(5)] : []))),
  ].sort();
  const profiles = useQuery({
    queryKey: ['actor-labels', userIds],
    queryFn: async () => {
      const client = getSharedApiClient();
      return (
        await Promise.all(batches(userIds, 100).map((ids) => client.resolveCollaborationUsers(ids)))
      ).flatMap(({ users }) => users);
    },
    enabled: userIds.length > 0 && process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() !== 'true',
    staleTime: 60_000,
  });
  return profiles.error ? undefined : profiles.data;
}

/** Agents and services belong to one project, so only that project can name them. */
function useProjectActors(actorIds: readonly (string | undefined)[], projectId?: string) {
  const ids = projectId
    ? [...new Set(actorIds.flatMap((id) => (id && isMachineCredential(id) ? id : [])))].sort()
    : [];
  const actors = useQuery({
    queryKey: ['project-actor-labels', projectId, ids],
    queryFn: async () => {
      const client = getSharedApiClient();
      return (
        await Promise.all(
          batches(ids, 50).map((batch) => client.resolveProjectActors(projectId!, batch))
        )
      ).flatMap(({ actors }) => actors);
    },
    enabled: ids.length > 0,
    staleTime: 60_000,
  });
  return actors.error ? undefined : actors.data;
}

/** Use only resolved public profiles. Keep the stored actor as the fallback. */
export function useRecordedUser(id?: string) {
  const profiles = useActorProfiles([id]);
  const profile = profiles?.find((user) => id === `user:${user.user_id}`);
  if (!profile) return;
  const name = profile.display_name?.trim();
  return name && name !== profile.username
    ? `${name} (@${profile.username})`
    : `@${profile.username}`;
}

/** Name the person at a copy without sign-in "You", people by username and agents by the name
 * and person they work for. Returns nothing for any other recorded identity, so the caller can show it exactly. */
export function useActorName(actorIds: readonly (string | undefined)[] = [], projectId?: string) {
  const profiles = useActorProfiles(actorIds);
  const actors = useProjectActors(actorIds, projectId);
  return (id: string): string | undefined => {
    if (id === 'human:local-user') return 'You';
    const actor = actors?.find((entry) => entry.actor_id === id);
    if (actor) return machineActorLabel(actor.name, actor.delegator?.username);
    if (isMachineCredential(id) || isImportedActor(id)) return composeActorLabel(id);
    const profile = profiles?.find((user) => id === `user:${user.user_id}`);
    return profile && `@${profile.username}`;
  };
}

/** Name the apps that wrote the given edits, each once. A person can commit what an app wrote. */
export function useAppNames(
  actions: readonly { channel: string; actor?: { id: string } }[] = [],
  projectId?: string
) {
  const ids = [
    ...new Set(
      actions.flatMap(({ channel, actor }) => (channel === 'mcp' ? [actor?.id ?? ''] : []))
    ),
  ];
  const actors = useProjectActors(ids, projectId);
  return [
    ...new Set(
      ids.map((id) => actors?.find((entry) => entry.actor_id === id)?.name ?? 'an AI app')
    ),
  ];
}

/** The name of one person or agent, and the page of the person who did it or whom it works for. */
export function usePerson(id?: string, projectId?: string) {
  const agent = useProjectActors([id], projectId)?.find((entry) => entry.actor_id === id);
  const person = agent?.delegator ? `user:${agent.delegator.user_id}` : id;
  const profile = useActorProfiles([person])?.find((user) => person === `user:${user.user_id}`);
  const name = useActorName([id], projectId)(id ?? '');
  return {
    name,
    handle: profile && `@${profile.username}`,
    href: profile?.namespace ? `/${encodeURIComponent(profile.namespace)}` : undefined,
  };
}

export function useActorLabel(actorIds: readonly (string | undefined)[] = [], projectId?: string) {
  const name = useActorName(actorIds, projectId);
  return (id: string) => name(id) ?? composeActorLabel(id);
}
