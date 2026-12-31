'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { useWorkspaceContentNavigation } from '@/components/workspaces/useWorkspaceContentNavigation';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { branchDraft, withoutOthersDrafts } from '@/domain/workspaces/navigation';
import { hasAuthoring } from '@/domain/workspaces/selectors';
import type { ChatFolder } from '@/domain/workspaces/shellConversations';
import { useSchemaProposals } from '@/hooks/schemas/useSchemaProposals';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import { useFollowBranch } from '@/hooks/workspaces/useFollowBranch';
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
import { useSidebarDrawer } from '../ConversationSidebar';
import palette from '../palette.module.css';
import type { Layout, Tool } from '../shell';
import { useShellNavigation } from '../useShellNavigation';
import {
  type ConversationSurface,
  WorkspaceShell,
  type WorkspaceShellHandle,
} from '../WorkspaceShell';
import { type BranchControls, BranchPicker } from './BranchCard';
import { type Uploads, useChatAttachments } from './ChatAttachments';
import { OpeningConversation } from './ChatComposer';
import { ContinueDraft, syncTool } from './Continuation';
import { ConversationList } from './ConversationList';
import { draftId } from './DraftCard';
import { editTools, LiveEditing } from './FieldEditor';
import { LiveConversation } from './LiveConversation';
import { LiveActivity, LiveDraft } from './LiveDraft';
import { liveTools } from './liveTools';
import { manageTool } from './ManageChanges';
import { type OpeningDraft, openingTools, resumeTools } from './OpeningTools';
import { LiveProposals } from './ProposalCards';
import { type EntryControls, useRepositoryTools } from './RepositoryTools';
import styles from './RichMessage.module.css';
import { ShareChat } from './ShareChat';
import { useFirstMessage } from './useFirstMessage';

type LiveProps = Omit<EntryControls, 'inventory' | 'blocked'> & {
  /** Opens this exact draft instead of the person's own draft of the branch. */
  draftId?: string;
};

const visibility = ['closed', 'open'] as const;

function useSidebarPreference() {
  const { value, select, ready } = useViewPreference({
    key: 't3x.workspace-shell:conversations',
    options: visibility,
    defaultValue: 'open',
  });
  return {
    ready,
    open: value === 'open',
    setOpen: (open: boolean) => select(open ? 'open' : 'closed'),
  };
}

// Keep the same choice through loading, branch recovery and the connected chat.
const LiveSidebar = createContext<ReturnType<typeof useSidebarPreference> | null>(null);

export default function LiveWorkspace(props: LiveProps) {
  const user = useSessionUserId();
  const epoch = useSessionReadEpoch();
  const sidebar = useSidebarPreference();
  if (!sidebar.ready) return <output>Opening chat…</output>;
  return (
    <LiveSidebar.Provider value={sidebar}>
      <BranchWorkspace
        key={JSON.stringify([user, epoch, props.projectId, props.branch, props.draftId])}
        {...props}
      />
    </LiveSidebar.Provider>
  );
}

function BranchWorkspace(props: LiveProps) {
  const { projectId, branch, draftId } = props;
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
  const named = draftId
    ? withoutOthersDrafts(list.workspaces, starter.id).find(
        (item) => item.id === draftId && item.targetBranch === branch
      )
    : undefined;
  const { open: candidate, completed } = branchDraft(
    named ? [named] : list.workspaces,
    starter,
    head
  );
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
  if ((inventory.error || list.error) && !(known && hasAuthoring(candidate)))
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
  if (draftId && !named && draftId !== starter.id)
    return (
      <ChatStart controls={controls}>
        <p role="alert">This draft is not available on “{branch}”. It may be closed or private.</p>
        <button type="button" className={styles.link} onClick={() => controls.change(branch)}>
          Open your own draft
        </button>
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
  const workspace = useRef<WorkspaceShellHandle>(null);
  const repository = useRepositoryTools(workspace, controls);
  return (
    <WorkspaceShell
      ref={workspace}
      status={
        <>
          <BranchPicker controls={controls} />
          {repository.status}
        </>
      }
      links={repository.links}
      name="Workspace chat"
      tools={[]}
      renderConversation={() => (
        <div className={styles.start}>
          {children}
          {chooseBranch && <BranchPicker controls={controls} label="Choose branch" />}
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
        onLayoutChange={hasAuthoring(candidate) ? undefined : setOpening}
        opening={{
          draft,
          activity,
          preparing: first.preparing,
          hasEdits: candidate.yopsDraft.operations.length > 0,
        }}
        render={({ inputRef, showing }) => (
          <OpeningConversation
            session={session}
            uploads={uploads}
            inputRef={inputRef}
            showing={showing}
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
  const sidebarPreference = useContext(LiveSidebar)!;
  // Where the list covers the chat, it opens only when asked and is not remembered.
  const drawer = useSidebarDrawer();
  const [drawerOpen, setDrawerOpen] = useState(false);
  function startChat(folder?: ChatFolder) {
    workspace.current?.showConversation();
    session.history.start(folder);
  }
  const { scope, current, conversations } = session;
  const { workspace, navigation } = useShellNavigation({
    current,
    create: startChat,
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
    sidebarPreference: drawer ? { open: drawerOpen, setOpen: setDrawerOpen } : sidebarPreference,
  });
  const open = conversations.find((thread) => thread.id === current);
  const share = open && (
    <ShareChat key={open.id} chat={open} history={session.history} projectId={controls.projectId} />
  );
  return { workspace, navigation, name: open?.name ?? 'Workspace chat', share };
}

function OpeningShell({
  controls,
  session,
  render,
  opening,
  onLayoutChange,
}: {
  opening: OpeningDraft;
  onLayoutChange?: (layout: Layout) => void;
  controls: EntryControls;
  session: ChatSession;
  render: (surface: ConversationSurface) => ReactNode;
}) {
  const { workspace, navigation, name, share } = useChatNavigation(controls, session);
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
    tools.find((tool) => tool.id === draftId)
  );
  return (
    <WorkspaceShell
      ref={workspace}
      navigation={navigation}
      status={
        <>
          <BranchPicker controls={controls} />
          {repository.status}
        </>
      }
      links={repository.links}
      name={name}
      share={share}
      draft={{
        id: draftId,
        count: 0,
        open: () => workspace.current?.openEntry(tools.find((tool) => tool.id === draftId)!),
      }}
      onLayoutChange={onLayoutChange}
      tools={tools}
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
}: {
  opening?: Layout;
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
  const { loadLatest } = activity;
  const followDraft = useCallback(
    () =>
      void loadLatest().catch(() => {
        // Activity owns its read error and offers to refresh.
      }),
    [loadLatest]
  );
  const adopt = useCallback(() => reconciliation.run('adopt'), [reconciliation]);
  const follow = useFollowBranch({
    activity,
    ready:
      context.canEdit &&
      !context.unavailable &&
      !activity.error &&
      !activity.loading &&
      !activity.awaitingPublishRefresh &&
      !reconciliation.blocked &&
      !edits.dirty &&
      !saving.busy &&
      !saving.frozen &&
      !session.proposal.busy &&
      !session.sources.busy &&
      !session.chat.isStreaming,
    adopt,
  });
  const schema = useSchemaProposals(
    session.scope.projectId,
    session.scope.workspaceId,
    JSON.stringify([session.revision, session.latest?.block]),
    followDraft
  );
  // Storing a Schema proposal gives the draft a new version. Its content stays the same.
  const stored =
    session.latest?.block?.kind === 'schema' &&
    !session.chat.isStreaming &&
    !edits.dirty &&
    !saving.frozen &&
    view.workspaceRevision < session.revision;
  useEffect(() => {
    if (stored) followDraft();
  }, [stored, followDraft]);
  const [request, setRequest] = useState(0);
  const askDraft = () => setRequest((count) => count + 1);
  const open = (target: string | Tool) => {
    const id = typeof target === 'string' ? target : target.id;
    if (id === 'brief' || id === draftId || id === 'save') askDraft();
    workspace.current?.openTool(target);
  };
  const user = useSessionUserId();
  const { current, scope, revision, proposal, latest } = session;
  const branches: BranchControls = {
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
  };
  const { workspace, navigation, name, share } = useChatNavigation(controls, session);
  const catalog = useMemo(
    () =>
      liveTools({
        scope,
        view,
        savedManual: saving.receipt,
        rows: session.fields,
        actions: activity.actions,
        cards: activity.cards,
      }),
    [scope, view, session.fields, activity.actions, activity.cards, saving.receipt]
  );
  const repository = useRepositoryTools(workspace, controls, {
    catalog,
    base: view.basis.refHead,
    workspaceId: scope.workspaceId,
    revision: view.workspaceRevision,
    schemaHash: view.currentSchema?.schemaHash,
  });
  // A reply that finishes here shows its proposal beside the chat, when the panel is already
  // open. Reopening an old chat does not.
  const { isStreaming } = session.chat;
  const awaited = useRef<string>(undefined);
  useEffect(() => {
    if (isStreaming) awaited.current = current;
    else if (awaited.current && awaited.current !== current) awaited.current = undefined;
  }, [isStreaming, current]);
  const proposed =
    session.active && latest?.block?.kind === 'proposal' && proposal.preview
      ? catalog.proposal(latest.block, proposal.preview)
      : undefined;
  const offered = proposal.canApply && !edits.dirty && !saving.frozen ? proposed : undefined;
  useEffect(() => {
    if (!offered || isStreaming || awaited.current !== current) return;
    awaited.current = undefined;
    workspace.current?.offerTool(offered);
  }, [offered, isStreaming, current, workspace]);
  const shell = (
    <WorkspaceShell
      ref={workspace}
      navigation={navigation}
      status={
        <>
          <BranchPicker controls={branches} />
          {repository.status}
        </>
      }
      links={repository.links}
      name={name}
      share={share}
      draft={{
        id: draftId,
        count: edits.inputs.size + edits.items.length + catalog.total,
        open: () => {
          askDraft();
          const brief = catalog.tools.find((tool) => tool.id === draftId);
          if (brief) workspace.current?.openEntry(brief);
        },
      }}
      session={{
        key: JSON.stringify([user, scope.projectId, controls.branch, scope.workspaceId]),
        restoreRead: catalog.restoreRead,
        initial: opening && resumeTools(opening, catalog),
      }}
      tools={[
        ...catalog.tools,
        // A reload finds the proposal it was showing here, once the preview is verified again.
        ...(proposed ? [proposed] : []),
        ...editTools(edits),
        ...(context.canEdit ? [manageTool()] : []),
        syncTool(),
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
          open={(tool, source) => {
            if (tool.id === draftId) askDraft();
            surface.open(tool, source);
          }}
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
            follow,
            needsPullRequest:
              controls.inventory.branchInfo[context.candidate.targetBranch]?.needsPullRequest ===
              true,
            commit: catalog.commit,
            history: catalog.history,
            changes: catalog.changes,
            schema,
            request,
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
