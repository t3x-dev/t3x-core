import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { useContext } from 'react';
import type { Tool } from '../shell';
import { LiveDraft } from './LiveDraft';
import ui from './RichMessage.module.css';

/** The next step after a save, while that save is still the latest content of the Draft. */
export function ReviewNext({
  action,
  open,
}: {
  action?: Pick<WorkspaceAuthoringAction, 'actionId' | 'afterRevision'>;
  open: (tool: Tool, source: HTMLButtonElement) => void;
}) {
  const draft = useContext(LiveDraft);
  if (!draft || !action || !draft.view.hasChanges) return null;
  const { activity, view, changes, showList } = draft;
  if (
    activity.newActivity ||
    action.afterRevision !== view.compositionRevision ||
    !view.actions.some(({ actionId }) => actionId === action.actionId)
  )
    return null;
  return (
    <button
      type="button"
      className={ui.primary}
      onClick={(event) => {
        showList();
        open(changes, event.currentTarget);
      }}
    >
      Review changes
    </button>
  );
}
