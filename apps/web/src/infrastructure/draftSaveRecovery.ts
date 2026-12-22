import type { PublishWorkspaceAuthoringInput } from '@t3x-dev/api-client';
import type { StagedManualCard } from '@/domain/workspaces/manualStaging';
import { getAuthMe, getExploreSession } from './auth';
import { DRAFT_SAVE_PREFIX, getSessionUserId } from './session';

// The same-origin proxy owns the session cookie. Never persist authentication material.
export async function draftSaveSession(signal = new AbortController().signal) {
  const user = getSessionUserId();
  const viewer = await getExploreSession(signal);
  if (viewer.viewer !== 'member' || !viewer.scope) return null;
  if (viewer.scope !== 'local' && (!user || (await getAuthMe()).id !== user)) return null;
  return viewer.scope;
}

type Recovery = {
  session: string;
  input: PublishWorkspaceAuthoringInput;
  // Only affected values are needed to compare a rejected save after reload.
  edits: Omit<StagedManualCard, 'beforeDocument'>[];
};

export function readDraftSave(scope: string): Recovery | null {
  try {
    const entry = JSON.parse(window.sessionStorage.getItem(DRAFT_SAVE_PREFIX + scope) ?? 'null');
    const input = entry?.input;
    if (
      typeof entry?.session !== 'string' ||
      !entry.session ||
      typeof input?.request_id !== 'string' ||
      !input.request_id.startsWith('manual-') ||
      !Number.isSafeInteger(input.expected_workspace_revision) ||
      !Number.isSafeInteger(input.expected_revision) ||
      !(input.expected_ref_head === null || typeof input.expected_ref_head === 'string') ||
      !Array.isArray(input.operations) ||
      !input.operations.length ||
      !Array.isArray(entry.edits) ||
      entry.edits.length !== input.operations.length ||
      !entry.edits.every(
        (item: StagedManualCard, index: number) =>
          typeof item?.id === 'string' &&
          typeof item.card?.path === 'string' &&
          typeof item.createdAt === 'string' &&
          typeof item.reason === 'string' &&
          item.operation &&
          JSON.stringify(item.operation) === JSON.stringify(input.operations[index])
      ) ||
      (input.reason !== undefined && typeof input.reason !== 'string')
    )
      return null;
    return entry;
  } catch {
    return null;
  }
}

export function rememberDraftSave(scope: string, entry: Recovery) {
  try {
    window.sessionStorage.setItem(DRAFT_SAVE_PREFIX + scope, JSON.stringify(entry));
  } catch {
    // Exact retry is still available in the mounted editor.
  }
}

export function forgetDraftSave(scope: string, requestId: string) {
  if (readDraftSave(scope)?.input.request_id !== requestId) return;
  try {
    window.sessionStorage.removeItem(DRAFT_SAVE_PREFIX + scope);
  } catch {
    /* unavailable */
  }
}
