import type { ChatScope } from '@/domain/workspaces/richMessages';
import type { LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import type { Layout, Tool } from '../shell';
import { DraftFeedback } from './ChatComposer';
import { syncTool } from './Continuation';
import { editTool } from './FieldEditor';
import { committedContentTool, commonReads, type LiveTools, reviewEntry } from './liveTools';
import { manageTool } from './ManageChanges';
import { ReadCard } from './ReadCards';
import styles from './RichMessage.module.css';

export interface OpeningDraft {
  draft: ReturnType<typeof useWorkspaceAuthoringBootstrap>;
  activity: LiveContext['activity'];
  preparing: boolean;
  hasEdits: boolean;
}

function common(name: keyof typeof commonReads) {
  const [label, icon, tone] = commonReads[name];
  return { id: 'opening:' + name, label, icon, tone, entries: [{ section: 'common' as const }] };
}

// Only empty, unversioned cards acquire a draft target. A committed read keeps its hash.
export function resumeTools(layout: Layout, catalog: LiveTools): Layout {
  const targets = new Map([
    ['opening:browse', catalog.browse],
    ['opening:changes', catalog.changes],
    ['opening:review', catalog.review],
    ['opening:history', catalog.history],
  ]);
  const resolve = (id: string) => targets.get(id)?.id ?? id;
  return {
    ...layout,
    tabs: layout.tabs.map(resolve),
    active: layout.active && resolve(layout.active),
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

  function card(entry: Omit<Tool, 'render'>, message?: string): Tool {
    const tool: Tool = {
      ...entry,
      render: ({ openTool }) => (
        <ReadCard tool={tool} identity={branch}>
          {activity.error ? (
            <DraftFeedback draft={draft} activity={activity} />
          ) : preparing ? (
            <output>Opening private draft…</output>
          ) : entry.id === edit.id ? (
            <StartEditing {...opening} />
          ) : (
            <>
              <p>{message}</p>
              <button type="button" className={styles.link} onClick={() => openTool(edit.id)}>
                {edit.label}
              </button>
            </>
          )}
        </ReadCard>
      ),
    };
    return tool;
  }

  const empty = (message: string) =>
    hasEdits ? 'Open Edit content to import existing edits into your private draft.' : message;
  return [
    head
      ? committedContentTool(scope, branch, head)
      : card(
          common('browse'),
          head === null ? 'This branch has no commits yet.' : 'Branch version unavailable.'
        ),
    card(edit),
    card(common('changes'), empty('No saved draft changes yet.')),
    card(
      { ...reviewEntry, id: 'opening:review', entries: [{ section: 'common' }] },
      empty('Save changes to review them here.')
    ),
    card(common('history'), empty('No draft activity yet.')),
    card(manageTool(), empty('There are no draft changes to discard or reset.')),
    card(syncTool(), empty('There is no draft to compare with this branch yet.')),
  ];
}
