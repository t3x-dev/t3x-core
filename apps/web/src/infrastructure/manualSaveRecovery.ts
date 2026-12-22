import type {
  WorkspaceReconciliationDecisionInput as Decision,
  PublishWorkspaceAuthoringInput as Input,
  WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { YOpSchema } from '@t3x-dev/yops';
import { draftSaveSession } from './draftSaveRecovery';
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
  const scope = await draftSaveSession(signal).catch(() => null);
  if (signal.aborted || epoch !== getSessionReadEpoch() || user !== getSessionUserId()) return;
  if (!scope) return;
  const session = JSON.stringify([scope, user]);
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
// Reject numeric overflow instead of turning an original value into null on a retry.
function parseCommand(raw: string) {
  return JSON.parse(raw, (_key, value) => {
    if (typeof value === 'number' && !Number.isFinite(value))
      throw new Error('Invalid saved value');
    return value;
  });
}

// The Shell submits only field sets. No before-document, unselected edit,
// unapplied input or preview is ever saved in browser storage.
export function readManualSave(session: string, subject: string): Input | undefined {
  try {
    const raw = sessionStorage.getItem(key(session, subject));
    if (!raw) return;
    const input = parseCommand(raw);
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

// Reconciliation supports replay by request id. Store only the exact decision
// and its preconditions, never the preview or a working copy.
export function readReconciliation(session: string, subject: string): Decision | undefined {
  try {
    const raw = sessionStorage.getItem(key(session, subject));
    if (!raw) return;
    const input = parseCommand(raw);
    if (
      !input ||
      typeof input.request_id !== 'string' ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(input.request_id) ||
      !Number.isSafeInteger(input.expected_workspace_revision) ||
      input.expected_workspace_revision < 0 ||
      !(input.expected_ref_head === null || typeof input.expected_ref_head === 'string') ||
      typeof input.preparation_digest !== 'string' ||
      !input.preparation_digest
    )
      return;
    if (input.action === 'resolve') {
      if (
        Object.keys(input).length !== 6 ||
        !Array.isArray(input.resolutions) ||
        !input.resolutions.length ||
        !input.resolutions.every(
          (item: Record<string, unknown>) =>
            item &&
            typeof item.conflict_id === 'string' &&
            item.conflict_id.length > 0 &&
            (item.choice === 'custom'
              ? Object.keys(item).length === 3 && Object.hasOwn(item, 'value')
              : Object.keys(item).length === 2 &&
                (item.choice === 'ours' || item.choice === 'base' || item.choice === 'theirs'))
        )
      )
        return;
    } else if (
      (input.action !== 'adopt' && input.action !== 'reset_content') ||
      Object.keys(input).length !== 5
    )
      return;
    return input;
  } catch {
    return;
  }
}
export function storeReconciliation(
  session: string,
  subject: string,
  input: Decision,
  confirmed = false
) {
  try {
    const id = key(session, subject);
    if (confirmed) {
      if (readReconciliation(session, subject)?.request_id === input.request_id)
        sessionStorage.removeItem(id);
    } else sessionStorage.setItem(id, JSON.stringify(input));
  } catch {
    /* The mounted card keeps its original command. */
  }
}
