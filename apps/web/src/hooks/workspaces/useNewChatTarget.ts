import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useContext, useLayoutEffect, useState, useTransition } from 'react';
import {
  accountWorkspaceHref,
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
} from '@/domain/project/repoPath';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useProjectStore } from '@/store/projectStore';
import type { useWorkspaceChatNavigation } from './useWorkspaceChatNavigation';
import { WorkspaceRouteContext } from './workspaceRoute';

export interface ChatTarget {
  projectId: string;
  repositoryPath: string;
  label: string;
  branch: string;
}

// One tab-local handoff. The URL never contains the prompt, a source chat ID or attachments.
let pending:
  | { token: string; user: string | null; projectId: string; branch: string; text: string }
  | undefined;

export function useNewChatTarget(
  projectId: string,
  branch: string,
  navigation: ReturnType<typeof useWorkspaceChatNavigation>,
  requestNavigation: (navigate: () => void) => void
) {
  const user = useSessionUserId();
  const router = useRouter();
  const route = useContext(WorkspaceRouteContext);
  const params = useSearchParams();
  const token = (route ? new URLSearchParams(route.query) : params).get('newChat');
  const path = getCanonicalRepositoryPath(usePathname());
  const project = useProjectStore(
    (state) => state.details[projectId] ?? state.projects.find((p) => p.id === projectId)
  );
  const canonical = route?.repositoryPath ?? path ?? project?.canonical_path;
  const current: ChatTarget = {
    projectId,
    branch,
    repositoryPath: canonical ?? getProjectIdRepoPath(projectId),
    label: canonical?.slice(1) || project?.name || projectId,
  };
  const [switching, startTransition] = useTransition();
  const [incoming, setIncoming] = useState<{ key: string; text: string }>();
  const { openDraft, draftKey } = navigation;

  useLayoutEffect(() => {
    if (
      !pending ||
      token !== pending.token ||
      pending.user !== user ||
      pending.projectId !== projectId ||
      pending.branch !== branch
    )
      return;
    const { text } = pending;
    pending = undefined;
    // Even if this branch remembers an existing conversation, start a separate draft.
    const key = openDraft();
    if (key && text) setIncoming({ key, text });
  }, [token, user, projectId, branch, openDraft]);

  function switchTarget(target: ChatTarget, text: string) {
    requestNavigation(() => {
      const token = crypto.randomUUID();
      pending = { token, user, projectId: target.projectId, branch: target.branch, text };
      const params = new URLSearchParams({ workspaceMode: 'compose', newChat: token });
      const href = accountWorkspaceHref(target.projectId, target.branch, params);
      startTransition(() => {
        if (route) window.history.pushState(null, '', href);
        else router.push(href);
      });
    });
  }
  return {
    current,
    switching,
    switchTarget,
    prefill: incoming && incoming.key === draftKey ? incoming.text : undefined,
    clearPrefill: () => setIncoming(undefined),
  };
}
