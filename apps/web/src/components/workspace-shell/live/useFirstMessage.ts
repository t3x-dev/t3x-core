import { useEffect, useRef, useState } from 'react';
import type { ChatSession, LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import type { Uploads } from './ChatAttachments';

function selection(session: ChatSession) {
  return JSON.stringify([
    session.current,
    session.chat.input,
    session.model.selectedProvider,
    session.model.selectedModel,
    session.posture,
    session.sources.ids,
  ]);
}

// The user's Send is valid for one preparation only. Never persist this
// intent, infer it from non-empty input, or play it back after a failed read.
export function useFirstMessage(
  session: ChatSession,
  uploads: Uploads,
  draft: ReturnType<typeof useWorkspaceAuthoringBootstrap>,
  activity: LiveContext['activity'],
  branch: string,
  canEdit: boolean
) {
  const request = useRef<{
    thread: ChatSession['thread'];
    key: string;
    options: Uploads['options'];
  } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [paused, setPaused] = useState<string>();
  const { chat } = session;
  const preparing =
    waiting || draft.busy || (!!draft.initialized && !activity.view && !activity.error);
  const sendable =
    !draft.active &&
    !preparing &&
    draft.importSnapshot === undefined &&
    session.ready &&
    !uploads.reading &&
    (!!chat.input.trim() || uploads.hasFiles);

  async function send() {
    if (!sendable || request.current) return;
    session.ensureSelection();
    const pending = { thread: session.thread, key: selection(session), options: uploads.options };
    request.current = pending;
    setWaiting(true);
    if (!(await draft.start()) && request.current === pending) {
      request.current = null;
      setWaiting(false);
    }
  }

  useEffect(() => {
    const pending = request.current;
    if (!pending) return;
    const { view } = activity;
    const { initialized } = draft;
    const same =
      canEdit &&
      !session.blocked &&
      pending.thread === session.thread &&
      pending.key === selection(session) &&
      pending.options.files === uploads.options.files &&
      pending.options.images === uploads.options.images;
    if (same && !view && !activity.error && !draft.error) return;
    request.current = null;
    setWaiting(false);
    if (
      !same ||
      !view ||
      !initialized?.basis ||
      !session.ready ||
      view.synchronization?.required ||
      view.basis.refName !== branch ||
      initialized.basis.refName !== branch ||
      initialized.basis.refHead !== view.basis.refHead ||
      // The current initialize endpoint omits the epoch projected by the read endpoint.
      (initialized.basis.contentEpoch !== undefined &&
        initialized.basis.contentEpoch !== view.basis.contentEpoch) ||
      initialized.basis.baseDigest !== view.basis.baseDigest ||
      initialized.workspaceRevision !== session.revision ||
      initialized.compositionRevision !== view.compositionRevision
    ) {
      setPaused(pending.key);
      return;
    }
    chat.sendMessage(undefined, uploads.hasFiles ? pending.options : undefined);
    uploads.clear();
  }, [session, uploads, activity, draft, branch, canEdit, chat]);
  return {
    send,
    sendable,
    preparing,
    notice:
      paused && paused === selection(session)
        ? 'Message not sent. Check the draft and send again.'
        : undefined,
  };
}
