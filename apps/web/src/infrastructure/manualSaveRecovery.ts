import type {
  PublishWorkspaceAuthoringInput as Input,
  WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { YOpSchema } from '@t3x-dev/yops';
import { getExploreSession } from './auth';
import {
  clearManualSaveRecovery,
  getSessionReadEpoch,
  getSessionUserId,
  MANUAL_SAVE_PREFIX,
} from './session';

export function manualSubject(
  project: string,
  workspace: string,
  basis: WorkspaceAuthoringView['basis']
) {
  return JSON.stringify([
    project,
    workspace,
    basis.refName,
    basis.contentEpoch,
    basis.refHead,
    basis.baseDigest,
  ]);
}
export async function manualSession(signal: AbortSignal) {
  const user = getSessionUserId();
  const epoch = getSessionReadEpoch();
  const viewer = await getExploreSession(signal).catch(() => null);
  if (signal.aborted || epoch !== getSessionReadEpoch() || user !== getSessionUserId()) return;
  if (viewer?.viewer !== 'member' || !viewer.scope || !(user || viewer.scope === 'local')) return;
  const session = JSON.stringify([viewer.scope, user]);
  clearManualSaveRecovery(session);
  return session;
}

function key(session: string, subject: string) {
  return MANUAL_SAVE_PREFIX + session + ':' + subject;
}
export function pendingManualSave(subject: string) {
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const id = sessionStorage.key(i);
      if (id?.startsWith(MANUAL_SAVE_PREFIX) && id.endsWith(':' + subject)) return true;
    }
  } catch {
    /* Lack of storage never grants a retry. */
  }
  return false;
}
// The Shell submits only field sets. No before-document, unselected edit,
// unapplied input or preview is ever saved in browser storage.
export function readManualSave(session: string, subject: string): Input | undefined {
  try {
    const raw = sessionStorage.getItem(key(session, subject));
    if (!raw) return;
    const input = JSON.parse(raw);
    if (
      !input ||
      typeof input.request_id !== 'string' ||
      !/^manual-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(input.request_id) ||
      !Number.isSafeInteger(input.expected_revision) ||
      input.expected_revision < 0 ||
      !Number.isSafeInteger(input.expected_workspace_revision) ||
      input.expected_workspace_revision < 0 ||
      !(input.expected_ref_head === null || typeof input.expected_ref_head === 'string') ||
      typeof input.reason !== 'string' ||
      !Array.isArray(input.operations) ||
      !input.operations.length ||
      !input.operations.every(
        (op: unknown) =>
          op &&
          typeof op === 'object' &&
          Object.keys(op).length === 1 &&
          'set' in op &&
          YOpSchema.safeParse(op).success
      ) ||
      Object.keys(input).length !== 6
    )
      return;
    return input as Input;
  } catch {
    return;
  }
}
export function storeManualSave(
  session: string | undefined,
  subject: string,
  input: Input,
  confirmed = false
) {
  if (!session) return;
  try {
    const id = key(session, subject);
    if (confirmed) {
      if (readManualSave(session, subject)?.request_id === input.request_id)
        sessionStorage.removeItem(id);
    } else sessionStorage.setItem(id, JSON.stringify(input));
  } catch {
    /* Keep the in-memory attempt if storage is unavailable. */
  }
}
