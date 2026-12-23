'use client';

import { GitBranch } from 'lucide-react';
import { createContext, type ReactNode, useContext, useMemo, useRef, useState } from 'react';
import { useRepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { useWorkspaceContentNavigation } from '@/components/workspaces/useWorkspaceContentNavigation';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { selectWorkspaceForBranch } from '@/domain/workspaces/navigation';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import { type LiveContext, useLiveWorkspaceChat } from '@/hooks/workspaces/useLiveWorkspaceChat';
import { useShellEdits } from '@/hooks/workspaces/useShellEdits';
import { useShellReconciliation } from '@/hooks/workspaces/useShellReconciliation';
import { useShellSave } from '@/hooks/workspaces/useShellSave';
import { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import { useWorkspaceFlow } from '@/hooks/workspaces/useWorkspaceFlow';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { defaultAppearance, useAppearance } from '../appearance';
import { useAppearanceTool } from '../cards/AppearanceSettings';
import palette from '../palette.module.css';
import { usePaneSizing } from '../paneSizing';
import type { Thread, Tool } from '../shell';
import { useShellNavigation } from '../useShellNavigation';
import { WorkspaceShell, type WorkspaceShellHandle } from '../WorkspaceShell';
import { LiveActivity } from './ActivityCard';
import { branchTool } from './BranchCard';
import { ContinueDraft, syncTool } from './Continuation';
import { ConversationList } from './ConversationList';
import { editTools, LiveEditing } from './FieldEditor';
import { LiveConversation } from './LiveConversation';
import { LiveDraft } from './LiveDraft';
import { LiveSearch } from './LiveSearch';
import { liveTools, withSuggestion } from './liveTools';
import { manageTool } from './ManageChanges';
import { LiveProposals } from './ProposalCards';
import { type EntryControls, useRepositoryTools } from './RepositoryTools';
import styles from './RichMessage.module.css';
import { saveTool } from './SaveChanges';

type LiveProps = Omit<EntryControls, 'inventory' | 'blocked'>;

const layouts = ['inset', 'cards', 'continuous'] as const;
const visibility = ['closed', 'open'] as const;

function useLiveLayout({ projectId, branch }: LiveProps) {
  const [layout, rememberLayout] = useViewPreference(
    't3x.workspace-shell:layout',
    layouts,
    defaultAppearance
  );
  const [sidebar, rememberSidebar] = useViewPreference(
    't3x.workspace-shell:sidebar',
    visibility,
    'closed'
  );
  const [tools, rememberTools, ready] = useViewPreference(
    `t3x.workspace-shell:tools:${JSON.stringify([projectId, branch])}`,
    visibility,
    'closed'
  );
  return {
    ready,
    layout,
    rememberLayout,
    sidebarPreference: {
      open: sidebar === 'open',
      setOpen: (open: boolean) => rememberSidebar(open ? 'open' : 'closed'),
    },
    toolsPreference: {
      open: tools === 'open',
      setOpen: (open: boolean) => rememberTools(open ? 'open' : 'closed'),
    },
  };
}

// Keep the same choices through loading, branch recovery and the connected chat.
const LiveLayout = createContext<ReturnType<typeof useLiveLayout> | null>(null);

export default function LiveWorkspace(props: LiveProps) {
  const user = useSessionUserId();
  const epoch = useSessionReadEpoch();
  const preferences = useLiveLayout(props);
  if (!preferences.ready) return <output>Opening chat…</output>;
  return (
    <LiveLayout.Provider value={preferences}>
      <BranchWorkspace
        key={JSON.stringify([user, epoch, props.projectId, props.branch])}
        {...props}
      />
    </LiveLayout.Provider>
  );
}

function BranchWorkspace(props: LiveProps) {
  const { projectId, branch } = props;
  const user = useSessionUserId();
  const { branches: inventory, workspaces: list } = useRepositoryViewData(projectId, branch);
  const controls = { ...props, inventory };
  const [continued, setContinued] = useState<WorkspaceCandidate>();
  const known = inventory.branches.includes(branch);
  const head = known ? (inventory.branchHeads[branch] ?? null) : null;
  const starter = useMemo(
    () => getProjectWorkspaceStarterCandidate(projectId, [], branch, head, user),
    [projectId, branch, head, user]
  );
  const candidates = list.workspaces.filter(
    (item) => item.projectId === projectId && item.targetBranch === branch
  );
  const active = candidates.filter((item) => item.status !== 'committed');
  const candidate =
    active.find((item) => item.id === starter.id) ?? selectWorkspaceForBranch(active, branch, head);
  const completed =
    selectWorkspaceForBranch(candidates, branch, head) ??
    candidates.find((row) => row.id === starter.id) ??
    candidates.find((row) => row.lastCommitHash && row.revision !== undefined) ??
    candidates[0];
  const resumed =
    !candidate &&
    continued &&
    completed?.id === continued.id &&
    (completed.revision ?? -1) <= (continued.revision ?? -1) &&
    !list.error
      ? continued
      : undefined;

  if ((!known && inventory.loading) || (!candidate && list.loading))
    return (
      <ChatStart controls={controls}>
        <output>Opening chat…</output>
      </ChatStart>
    );
  if ((inventory.error || list.error) && !(known && candidate?.authoringLedger))
    return (
      <ChatStart controls={controls} chooseBranch>
        <p role="alert">{inventory.error ?? list.error}</p>
        <button
          type="button"
          className={styles.link}
          onClick={() => {
            void inventory.refresh();
            void list.refresh();
          }}
        >
          Retry
        </button>
      </ChatStart>
    );
  if (!known)
    return (
      <ChatStart controls={controls} chooseBranch>
        <p>Branch “{branch}” is unavailable.</p>
      </ChatStart>
    );
  if (!candidate && !resumed && completed)
    return (
      <ChatStart controls={controls} chooseBranch>
        <ContinueDraft
          key={JSON.stringify([completed.id, completed.revision, head])}
          candidate={completed}
          head={head}
          canEdit={controls.canEdit}
          onContinue={setContinued}
          refresh={() => {
            void inventory.refresh();
            void list.refresh();
          }}
        />
      </ChatStart>
    );

  return (
    <Connected
      key={candidate?.id ?? resumed?.id ?? starter.id}
      candidate={candidate ?? resumed ?? starter}
      unavailable={
        inventory.error || list.error
          ? {
              message: inventory.error || list.error || 'Could not refresh this workspace.',
              retry: () => {
                void list.refresh();
                void inventory.refresh();
              },
            }
          : undefined
      }
      controls={controls}
    />
  );
}

function BranchStatus({ branch, open }: { branch: string; open: () => void }) {
  if (branch === 'main') return null;
  return (
    <button type="button" onClick={open} className={styles.connected} title={branch}>
      <GitBranch size={14} aria-hidden="true" />
      <span>
        <span className="sr-only">Current branch </span>
        {branch}
      </span>
    </button>
  );
}

// Keep branch navigation available even when no draft can be read yet.
function ChatStart({
  controls,
  chooseBranch,
  children,
}: {
  controls: EntryControls;
  chooseBranch?: boolean;
  children: ReactNode;
}) {
  const { layout, toolsPreference } = useContext(LiveLayout)!;
  const sizing = usePaneSizing(true);
  const workspace = useRef<WorkspaceShellHandle>(null);
  const branches = branchTool(controls);
  const repository = useRepositoryTools(workspace, controls);
  const open = () => workspace.current?.openTool(branches.id);
  return (
    <WorkspaceShell
      ref={workspace}
      title="Workspace"
      status={
        <>
          <BranchStatus branch={controls.branch} open={open} />
          {repository.status}
        </>
      }
      links={repository.links}
      appearance={layout}
      sizing={sizing}
      toolsPreference={toolsPreference}
      threads={[{ id: 'new', name: 'Workspace chat', messages: [] }]}
      current="new"
      tools={[...(repository.share ? [repository.share] : []), branches]}
      renderConversation={() => (
        <div className={styles.start}>
          {children}
          {chooseBranch && (
            <button type="button" className={styles.link} onClick={open}>
              Choose branch
            </button>
          )}
        </div>
      )}
    />
  );
}

function Connected({
  unavailable,
  candidate,
  controls,
}: {
  candidate: WorkspaceCandidate;
  controls: EntryControls;
  unavailable?: LiveContext['unavailable'];
}) {
  const { canEdit } = controls;
  const { saveDraft } = useWorkspaceFlow();
  const saved = useRef<WorkspaceCandidate | null>(null);
  async function prepare() {
    if (candidate.revision !== undefined) return candidate;
    if (saved.current) return saved.current;
    const { workspace } = await saveDraft(candidate);
    if (
      workspace.projectId !== controls.projectId ||
      workspace.targetBranch !== controls.branch ||
      workspace.id !== candidate.id ||
      workspace.status === 'committed' ||
      workspace.revision === undefined
    )
      throw new Error('Could not verify the draft for this branch.');
    saved.current = workspace;
    return workspace;
  }
  const draft = useWorkspaceAuthoringBootstrap(candidate, prepare);
  const activity = useComposeActivity(candidate, draft.active);
  if (activity.view && activity.view.basis.refName !== controls.branch)
    return (
      <ChatStart controls={controls} chooseBranch>
        <p role="alert">This draft belongs to another branch.</p>
        <button type="button" className={styles.link} onClick={() => activity.refresh()}>
          Retry
        </button>
      </ChatStart>
    );
  if (activity.view)
    return (
      <LiveShell
        context={{ candidate, canEdit, activity, view: activity.view, unavailable }}
        controls={controls}
      />
    );
  return (
    <ChatStart
      controls={{
        ...controls,
        blocked: draft.busy ? 'Wait for the draft to finish loading.' : undefined,
      }}
    >
      {(activity.loading || draft.busy) && <output>Loading draft…</output>}
      {(activity.error || draft.error) && <p role="alert">{activity.error ?? draft.error}</p>}
      {!draft.active ? (
        canEdit ? (
          <>
            <p>
              {draft.importSnapshot !== undefined
                ? 'Import this branch’s existing edits into the draft?'
                : 'Start a chat with a private draft on this branch.'}
            </p>
            <button
              className={styles.primary}
              type="button"
              disabled={draft.busy}
              onClick={() => void draft.start()}
            >
              {draft.importSnapshot !== undefined ? 'Confirm import' : 'Start chat'}
            </button>
          </>
        ) : (
          <p>Starting a draft requires edit access.</p>
        )
      ) : (
        !activity.loading && (
          <button type="button" className={styles.link} onClick={() => activity.refresh()}>
            Retry
          </button>
        )
      )}
    </ChatStart>
  );
}

function LiveShell({ context, controls }: { context: LiveContext; controls: EntryControls }) {
  const { activity, view } = context;
  const reconciliation = useShellReconciliation(context);
  const session = useLiveWorkspaceChat({ ...context, commandPending: reconciliation.blocked });
  const edits = useShellEdits(
    view,
    context.canEdit,
    session.blocked || session.proposal.busy || !!view.synchronization?.required
  );
  const saving = useShellSave(
    edits,
    activity,
    session.scope,
    session.revision,
    reconciliation.blocked ||
      !!context.unavailable ||
      session.newer ||
      session.proposal.busy ||
      session.sources.busy ||
      session.history.busy ||
      session.chat.isStreaming
  );
  const leave = useWorkspaceContentNavigation({
    dialogClassName: palette.scope + ' sm:max-w-2xl',
    dirty: edits.dirty || !!saving.attempt || saving.restoring || !!saving.restoreError,
    selection: {
      branch: view.basis.refName,
      paths: saving.selected.map(({ card }) => authoringSemanticPath(card.path) ?? card.path),
      total: edits.items.length,
    },
    recoveryRequired: !!saving.attempt || saving.restoring || !!saving.restoreError,
    inspectRecoveredDraft: () => open('save'),
    unapplied: !!edits.inputs.size,
    busy: saving.busy,
    canSave: saving.canSave,
    retryOriginal: !!saving.attempt,
    error: saving.error,
    save: saving.save,
    discard: saving.discard,
  });
  const open = (id: string | Tool) => workspace.current?.openTool(id);
  const user = useSessionUserId();
  const { current, conversations, scope, revision, proposal, latest } = session;
  const { layout, rememberLayout, toolsPreference, sidebarPreference } = useContext(LiveLayout)!;
  const appearance = useAppearance(layout, rememberLayout);
  const settings = useAppearanceTool(appearance);
  const branches = branchTool({
    ...controls,
    change: (next) => leave.requestNavigation(() => controls.change(next)),
    blocked:
      reconciliation.busy ||
      saving.busy ||
      proposal.busy ||
      session.history.busy ||
      session.sources.busy
        ? 'Wait for the current save to finish.'
        : session.chat.isStreaming
          ? 'Wait for the reply to finish or stop it first.'
          : undefined,
  });
  const threads: Thread[] = conversations.map((thread) => ({ ...thread, messages: [] }));
  const active = useMemo(() => ({ project: scope.projectId, thread: current }), [scope, current]);
  const { workspace, forProject } = useShellNavigation({
    active,
    projects: [{ id: scope.projectId, name: controls.projectName, threads }],
    select: session.select,
    allowCreate: context.canEdit,
    renderList: (query, visit) => (
      <ConversationList
        history={session.history}
        query={query}
        current={current}
        onSelect={(id) => visit(() => session.select(scope.projectId, id))}
        onStart={(folder) => visit(() => session.history.start(folder))}
      />
    ),
    sidebarPreference,
  });
  const catalog = useMemo(
    () =>
      liveTools({
        scope,
        view,
        local: { items: edits.items, preview: edits.preview },
        savedManual: saving.receipt,
        rows: session.fields,
        actions: activity.actions,
        cards: activity.cards,
        revision,
      }),
    [
      scope,
      view,
      session.fields,
      activity.actions,
      activity.cards,
      revision,
      edits.items,
      edits.preview,
      saving.receipt,
    ]
  );
  const repository = useRepositoryTools(workspace, controls, {
    catalog,
    base: view.basis.refHead,
    workspaceId: scope.workspaceId,
    revision: view.workspaceRevision,
    schemaHash: view.currentSchema?.schemaHash,
  });
  const suggestion =
    session.active && latest?.block?.kind === 'display'
      ? catalog.display(latest.block.target, latest)
      : session.active &&
          latest?.block?.kind === 'proposal' &&
          proposal.preview &&
          proposal.canApply &&
          !edits.dirty &&
          !saving.frozen
        ? catalog.proposal(latest.block, proposal.preview)
        : undefined;
  const name = threads.find((thread) => thread.id === current)?.name ?? 'Workspace chat';
  const tools = withSuggestion(catalog.tools, suggestion, session.chat.messages.at(-1)?.id);
  const afterBrowse = tools.findIndex((tool) => tool.id === catalog.browse?.id) + 1;
  const shell = (
    <WorkspaceShell
      {...forProject(scope.projectId)}
      title="Workspace"
      status={
        <>
          <BranchStatus branch={controls.branch} open={() => open(branches.id)} />
          {repository.status}
        </>
      }
      links={repository.links}
      searchChanges={(query, select) => (
        <LiveSearch
          key={JSON.stringify([current, view.workspaceRevision])}
          catalog={catalog}
          query={query}
          select={select}
          conversation={session.conversationId}
        />
      )}
      appearance={appearance.shown}
      sizing={appearance.sizing}
      tabSession={{
        key: JSON.stringify([user, scope.projectId, controls.branch, scope.workspaceId]),
        restoreRead: catalog.restoreRead,
      }}
      toolsPreference={toolsPreference}
      threads={threads}
      tools={[
        ...tools.slice(0, afterBrowse),
        ...editTools(edits),
        ...tools.slice(afterBrowse),
        ...(edits.canEdit
          ? [saveTool(edits.items.length, !!saving.attempt || !!saving.restoreError)]
          : []),
        ...(repository.share ? [repository.share] : []),
        ...(context.canEdit ? [manageTool()] : []),
        syncTool((activity.newActivity ?? view).synchronization?.required),
        branches,
        settings,
      ]}
      renderConversation={(surface) => (
        <LiveConversation
          key={current}
          session={session}
          context={context}
          name={name}
          catalog={catalog}
          {...surface}
        />
      )}
    />
  );
  return (
    <LiveProposals.Provider
      value={{
        proposal,
        actions: activity.actions,
        refreshPending: activity.awaitingPublishRefresh ? activity.savedRequestId : undefined,
        loadLatest: () => activity.refresh(),
        loading: activity.loading,
      }}
    >
      <LiveEditing.Provider value={{ ...edits, open, saving }}>
        <LiveDraft.Provider
          value={{
            ...context,
            stateEntry: controls.entry === 'invalid' ? undefined : controls.entry,
            revision,
            reconciliation,
            commit: catalog.commit,
            history: catalog.history,
            review: catalog.review,
            browse: catalog.browse,
            working:
              reconciliation.blocked ||
              !!context.unavailable ||
              proposal.busy ||
              session.history.busy ||
              session.sources.busy ||
              session.chat.isStreaming,
          }}
        >
          <LiveActivity.Provider value={activity}>{shell}</LiveActivity.Provider>
        </LiveDraft.Provider>
        {leave.dialog}
      </LiveEditing.Provider>
    </LiveProposals.Provider>
  );
}
