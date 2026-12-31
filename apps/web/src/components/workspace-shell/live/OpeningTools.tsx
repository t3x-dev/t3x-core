import { Layers } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ChatScope } from '@/domain/workspaces/richMessages';
import type { LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import type { Layout, Tool } from '../shell';
import { DraftFeedback } from './ChatComposer';
import { draftTool } from './DraftCard';
import editing from './Editing.module.css';
import { editTool } from './FieldEditor';
import { committedContentTool, type LiveTools } from './liveTools';
import { ReadCard } from './ReadCards';
import styles from './RichMessage.module.css';

export interface OpeningDraft {
  draft: ReturnType<typeof useWorkspaceAuthoringBootstrap>;
  activity: LiveContext['activity'];
  preparing: boolean;
  hasEdits: boolean;
}

const browseId = 'opening:browse';

// Only empty, unversioned cards acquire a draft target. A committed read keeps its hash.
export function resumeTools(layout: Layout, catalog: LiveTools): Layout {
  return {
    ...layout,
    stack: layout.stack.map((id) => (id === browseId ? (catalog.browse?.id ?? id) : id)),
  };
}

function StartEditing({ draft, activity, hasEdits }: OpeningDraft) {
  return (
    <>
      <DraftFeedback draft={draft} activity={activity} />
      {draft.importSnapshot === undefined && !draft.active && (
        <>
          <p>
            {hasEdits
              ? 'Check this branch’s existing edits before importing them into your private draft.'
              : 'Start a private draft to edit fields on this branch.'}
          </p>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => void draft.start()}>
              {hasEdits ? 'Check existing edits' : 'Start editing'}
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function openingTools(
  scope: ChatScope,
  branch: string,
  head: string | null | undefined,
  opening: OpeningDraft
): Tool[] {
  const { draft, activity, preparing, hasEdits } = opening;
  const edit = editTool();
  const content = head
    ? committedContentTool(scope, branch, head)
    : card({ id: browseId, label: 'All content', icon: Layers, tone: 'blue' }, () => (
        <p>{head === null ? 'This branch has no commits yet.' : 'Branch version unavailable.'}</p>
      ));

  function card(
    entry: Omit<Tool, 'render'>,
    body: (openTool: (id: string) => void) => ReactNode,
    title?: string
  ): Tool {
    return {
      ...entry,
      render: ({ openTool }) => (
        <ReadCard title={title ?? entry.label} identity={title ? undefined : branch}>
          {activity.error ? (
            <DraftFeedback draft={draft} activity={activity} />
          ) : preparing ? (
            <output>Opening private draft…</output>
          ) : (
            body(openTool)
          )}
        </ReadCard>
      ),
    };
  }

  return [
    content,
    card(edit, () => <StartEditing {...opening} />),
    card(
      draftTool(),
      (openTool) => (
        <>
          <p>
            {hasEdits
              ? 'This branch has edits to import into your private draft.'
              : 'No changes yet. Edit a field or ask in chat.'}
          </p>
          <div className={editing.links}>
            <button type="button" className={styles.link} onClick={() => openTool(content.id)}>
              {content.label}
            </button>
            <button type="button" className={styles.link} onClick={() => openTool(edit.id)}>
              {hasEdits ? 'Import edits' : 'Edit a field'}
            </button>
          </div>
        </>
      ),
      `Draft on ${branch}`
    ),
  ];
}
