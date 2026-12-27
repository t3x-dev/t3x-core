'use client';

import { GitBranch } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { useWorkspaceContentNavigation } from '@/components/workspaces/useWorkspaceContentNavigation';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { selectWorkspaceForBranch } from '@/domain/workspaces/navigation';
import type { ChatFolder } from '@/domain/workspaces/shellConversations';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import {
  type ChatSession,
  type LiveContext,
  type LiveSession,
  useLiveWorkspaceChat,
} from '@/hooks/workspaces/useLiveWorkspaceChat';
import { useShellEdits } from '@/hooks/workspaces/useShellEdits';
import { useShellReconciliation } from '@/hooks/workspaces/useShellReconciliation';
import { useShellSave } from '@/hooks/workspaces/useShellSave';
import { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import { useWorkspaceFlow } from '@/hooks/workspaces/useWorkspaceFlow';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { type AppearanceState, defaultAppearance, useAppearance } from '../appearance';
import { useAppearanceTool } from '../cards/AppearanceSettings';
import palette from '../palette.module.css';
import type { Layout, Thread, Tool } from '../shell';
import { useShellNavigation } from '../useShellNavigation';
import {
  type ConversationSurface,
  WorkspaceShell,
  type WorkspaceShellHandle,
} from '../WorkspaceShell';
import { LiveActivity } from './ActivityCard';
import { branchTool } from './BranchCard';
import { changesId } from './ChangesCard';
import { type Uploads, useChatAttachments } from './ChatAttachments';
import { OpeningConversation } from './ChatComposer';
import { ContinueDraft, syncTool } from './Continuation';
import { ConversationList } from './ConversationList';
import { editTools, LiveEditing } from './FieldEditor';
import { LiveConversation } from './LiveConversation';
import { LiveDraft } from './LiveDraft';
import { LiveSearch } from './LiveSearch';
import { liveTools, withSuggestion } from './liveTools';
import { manageTool } from './ManageChanges';
import { type OpeningDraft, openingTools, resumeTools } from './OpeningTools';
import { LiveProposals } from './ProposalCards';
import { type EntryControls, useRepositoryTools } from './RepositoryTools';
import styles from './RichMessage.module.css';
import { useFirstMessage } from './useFirstMessage';

type LiveProps = Omit<EntryControls, 'inventory' | 'blocked'>;

const layouts = ['inset', 'cards', 'continuous'] as const;
const visibility = ['closed', 'open'] as const;

function useLiveLayout({ projectId, branch }: LiveProps) {
  const { value: layout, select: rememberLayout } = useViewPreference({
    key: 't3x.workspace-shell:layout',
    options: layouts,
    defaultValue: defaultAppearance,
  });
  const { value: sidebar, select: rememberSidebar } = useViewPreference({
    key: 't3x.workspace-shell:sidebar',
    options: visibility,
    defaultValue: 'closed',
  });
  const {
    value: tools,
    select: rememberTools,
    ready,
  } = useViewPreference({
    key: `t3x.workspace-shell:tools:${JSON.stringify([projectId, branch])}`,
    options: visibility,
    defaultValue: 'closed',
  });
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
  const { layout, rememberLayout, toolsPreference } = useContext(LiveLayout)!;
  const appearance = useAppearance(layout, rememberLayout);
  const settings = useAppearanceTool(appearance);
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
      appearance={appearance.shown}
      sizing={appearance.sizing}
      toolsPreference={toolsPreference}
      threads={[{ id: 'new', name: 'Workspace chat', messages: [] }]}
      current="new"
      tools={[...(repository.share ? [repository.share] : []), branches, settings]}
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
  const { layout, rememberLayout } = useContext(LiveLayout)!;
  const appearance = useAppearance(layout, rememberLayout);
  const [opening, setOpening] = useState<Layout>();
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
  const { view } = activity;
  const reconciliation = useShellReconciliation({ candidate, activity, canEdit });
  const session = useLiveWorkspaceChat({
    candidate,
    activity,
    view: view ?? undefined,
    canEdit,
    unavailable,
    commandPending: reconciliation.blocked,
  });
  const uploads = useChatAttachments(session, canEdit && !draft.busy);
  const first = useFirstMessage(session, uploads, draft, activity, controls.branch, canEdit);
  if (view && view.basis.refName !== controls.branch)
    return (
      <ChatStart controls={controls} chooseBranch>
        <p role="alert">This draft belongs to another branch.</p>
        <button type="button" className={styles.link} onClick={() => activity.refresh()}>
          Retry
        </button>
      </ChatStart>
    );
  if (view && session.revision !== undefined)
    return (
      <LiveShell
        context={{ candidate, canEdit, activity, view, unavailable }}
        controls={controls}
        session={{ ...session, revision: session.revision }}
        reconciliation={reconciliation}
        uploads={uploads}
        notice={first.notice}
        opening={opening}
        appearance={appearance}
      />
    );
  if (canEdit && (!draft.active || first.preparing || activity.error))
    return (
      <OpeningShell
        controls={{
          ...controls,
          blocked: first.preparing ? 'Wait for the draft to finish loading.' : undefined,
        }}
        session={session}
        appearance={appearance}
        onLayoutChange={candidate.authoringLedger ? undefined : setOpening}
        opening={{
          draft,
          activity,
          preparing: first.preparing,
          hasEdits: candidate.yopsDraft.operations.length > 0,
        }}
        render={({ inputRef, visibleTool }) => (
          <OpeningConversation
            session={session}
            uploads={uploads}
            inputRef={inputRef}
            visibleTool={visibleTool}
            branch={controls.branch}
            draft={draft}
            first={first}
            activity={activity}
          />
        )}
      />
    );
  return (
    <ChatStart controls={controls}>
      {activity.error ? (
        <>
          <p role="alert">{activity.error}</p>
          <button type="button" className={styles.link} onClick={() => activity.refresh()}>
            Retry
          </button>
        </>
      ) : draft.active ? (
        <output>Loading draft…</output>
      ) : (
        <p>Starting a draft requires edit access.</p>
      )}
    </ChatStart>
  );
}

function useChatNavigation(controls: EntryControls, session: ChatSession) {
  const { sidebarPreference } = useContext(LiveLayout)!;
  // A new chat starts closed even if the last conversation was left open.
  const [sidebarOpen, setSidebarOpen] = useState<boolean>();
  function startChat(folder?: ChatFolder) {
    setSidebarOpen(false);
    workspace.current?.showConversation();
    session.history.start(folder);
  }
  const { scope, current, conversations } = session;
  const threads: Thread[] = conversations.map((thread) => ({ ...thread, messages: [] }));
  const active = useMemo(() => ({ project: scope.projectId, thread: current }), [scope, current]);
  const { workspace, forProject } = useShellNavigation({
    active,
    projects: [{ id: scope.projectId, name: controls.projectName, threads }],
    select: (project, id) => {
      if (!id) startChat();
      else session.select(project, id);
    },
    allowCreate: controls.canEdit && !controls.blocked,
    renderList: (query, visit) => (
      <ConversationList
        history={session.history}
        query={query}
        current={current}
        onSelect={(id) => visit(() => session.select(scope.projectId, id))}
        onStart={(folder) => visit(() => startChat(folder))}
      />
    ),
    sidebarPreference: {
      open: sidebarOpen ?? (!!session.conversationId && sidebarPreference.open),
      setOpen: (open) => {
        setSidebarOpen(open);
        sidebarPreference.setOpen(open);
      },
    },
  });
  const name = threads.find((thread) => thread.id === current)?.name ?? 'Workspace chat';
  return { workspace, forProject, threads, name };
}

function OpeningShell({
  controls,
  session,
  render,
  appearance,
  opening,
  onLayoutChange,
}: {
  appearance: AppearanceState;
  opening: OpeningDraft;
  onLayoutChange?: (layout: Layout) => void;
  controls: EntryControls;
  session: ChatSession;
  render: (surface: ConversationSurface) => ReactNode;
}) {
  const { toolsPreference } = useContext(LiveLayout)!;
  const settings = useAppearanceTool(appearance);
  const { workspace, forProject, threads } = useChatNavigation(controls, session);
  const branches = branchTool(controls);
  const tools = openingTools(
    session.scope,
    controls.branch,
    controls.inventory.branchHeads[controls.branch],
    opening
  );
  const repository = useRepositoryTools(
    workspace,
    controls,
    undefined,
    tools.find((tool) => tool.id === changesId)
  );
  return (
    <WorkspaceShell
      {...forProject(session.scope.projectId)}
      title="Workspace"
      status={
        <>
          <BranchStatus
            branch={controls.branch}
            open={() => workspace.current?.openTool(branches.id)}
          />
          {repository.status}
        </>
      }
      links={repository.links}
      appearance={appearance.shown}
      sizing={appearance.sizing}
      toolsPreference={toolsPreference}
      threads={threads}
      onLayoutChange={onLayoutChange}
      tools={[...tools, ...(repository.share ? [repository.share] : []), branches, settings]}
      renderConversation={render}
    />
  );
}

function LiveShell({
  context,
  controls,
  session,
  reconciliation,
  uploads,
  notice,
  opening,
  appearance,
}: {
  opening?: Layout;
  appearance: AppearanceState;
  context: LiveContext;
  controls: EntryControls;
  session: LiveSession;
  reconciliation: ReturnType<typeof useShellReconciliation>;
  uploads: Uploads;
  notice?: string;
}) {
  const { activity, view } = context;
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
  const [listRequest, setListRequest] = useState(0);
  const showList = () => setListRequest((count) => count + 1);
  const open = (target: string | Tool) => {
    const id = typeof target === 'string' ? target : target.id;
    if (id === changesId || id === 'save') showList();
    workspace.current?.openTool(target);
  };
  const user = useSessionUserId();
  const { current, scope, revision, proposal, latest } = session;
  const { toolsPreference } = useContext(LiveLayout)!;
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
  const { workspace, forProject, threads, name } = useChatNavigation(controls, session);
  const catalog = useMemo(
    () =>
      liveTools({
        scope,
        view,
        local: { items: edits.items, preview: edits.preview },
        savedManual: saving.receipt,
        unknownSave: !!saving.attempt || !!saving.restoreError,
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
      saving.attempt,
      saving.restoreError,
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
  const tools = withSuggestion(catalog.tools, suggestion, session.chat.messages.at(-1)?.id);
  // A reply that finishes here shows its proposal beside the chat. Reopening an old chat does not.
  const { isStreaming } = session.chat;
  const awaited = useRef<string>(undefined);
  useEffect(() => {
    if (isStreaming) awaited.current = current;
    else if (awaited.current && awaited.current !== current) awaited.current = undefined;
  }, [isStreaming, current]);
  const offered = latest?.block?.kind === 'proposal' ? suggestion : undefined;
  const answered = session.chat.messages.at(-1)?.id;
  useEffect(() => {
    if (!offered || isStreaming || awaited.current !== current) return;
    awaited.current = undefined;
    workspace.current?.offerTool({ ...offered, suggestedBy: answered });
  }, [offered, isStreaming, current, answered, workspace]);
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
        initial: opening && resumeTools(opening, catalog),
      }}
      toolsPreference={toolsPreference}
      threads={threads}
      tools={[
        ...tools.slice(0, afterBrowse),
        ...editTools(edits),
        ...tools.slice(afterBrowse),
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
          uploads={uploads}
          notice={notice}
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
            changes: catalog.changes,
            showList,
            listRequest,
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
