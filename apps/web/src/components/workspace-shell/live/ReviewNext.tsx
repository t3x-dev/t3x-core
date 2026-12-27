import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { useContext } from 'react';
import type { Tool } from '../shell';
import { LiveDraft } from './LiveDraft';
import ui from './RichMessage.module.css';

/** The next step after a save. Only the latest saved action can lead to the current review scope. */
export function ReviewNext({
  action,
  open,
}: {
  action?: Pick<WorkspaceAuthoringAction, 'actionId' | 'afterRevision'>;
  open: (tool: Tool, source: HTMLButtonElement) => void;
}) {
  const draft = useContext(LiveDraft);
  if (!draft || !action || !draft.view.hasChanges) return null;
  const { view, review } = draft;
  if (
    action.afterRevision !== view.compositionRevision ||
    !view.actions.some(({ actionId }) => actionId === action.actionId)
  )
    return null;
  return (
    <button
      type="button"
      className={ui.primary}
      onClick={(event) => open(review, event.currentTarget)}
    >
      Review changes
    </button>
  );
}
