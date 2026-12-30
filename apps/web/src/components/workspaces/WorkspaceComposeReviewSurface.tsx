import {
  T3xApiError,
  type TransitionProtocolValue,
  type WorkspaceLocalChanges,
} from '@t3x-dev/api-client';
import type { SemanticContent } from '@t3x-dev/core';
import type { LucideIcon } from 'lucide-react';
import {
  Archive,
  ArrowLeft,
  Box as BoxIcon,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns2,
  Copy,
  ExternalLink,
  FileText,
  FileUp,
  Folder,
  FolderPlus,
  Globe2,
  Hash,
  Layers,
  ListTree,
  MessageSquare,
  Minus,
  MoreHorizontal,
  PanelLeftOpen,
  PanelRightOpen,
  Pencil,
  Percent,
  Pin,
  Plus,
  Settings,
  Sparkles,
  SquarePen,
  Trash2,
  Type,
} from 'lucide-react';
import NextLink from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ChangeEvent, CSSProperties, FormEvent, ReactNode, RefObject } from 'react';
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { WorkspaceChecksRedirect } from '@/components/checks/WorkspaceChecksRedirect';
import { DOCUMENT_SOURCE_ACCEPTED_TYPES } from '@/components/import/documentAcceptTypes';
import { balancedRailWidth } from '@/components/project/repositoryWorkbenchLayout';
import { StateBranchControls } from '@/components/project/StateBranchControls';
import { StateScrollArea } from '@/components/project/StateScrollArea';
import { SchemaContentPreparationDialog } from '@/components/schemas/SchemaContentPreparationDialog';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ComposeDraftChangeRow } from '@/components/workspaces/ComposeDraftChangeRow';
import { OutputTargetsTab } from '@/components/workspaces/OutputTargetsTab';
import { SourceArtifactRoleEditor } from '@/components/workspaces/SourceArtifactRoleEditor';
import { SourceTransitionTab } from '@/components/workspaces/SourceTransitionTab';
import { WorkspaceReconciliationResolver } from '@/components/workspaces/WorkspaceReconciliationResolver';
import type { WorkspaceYOpsFlowView } from '@/components/workspaces/YOpsDraftTab';
import { getSchemaRegistryPreview } from '@/data/schemaReleases';
import {
  activityOperation,
  type ComposeActivityMeta,
  type ComposeActivitySelection,
  composeEventCards,
  groupComposeActivity,
} from '@/domain/composeActivity';
import { buildStateYamlReview } from '@/domain/diff/stateYamlReview';
import {
  buildStructuredStateDiff,
  type StructuredDiffChange,
  type StructuredDiffKind,
} from '@/domain/diff/structuredStateDiff';
import { checksHref, checksReturnTo } from '@/domain/project/checks';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { stateAddress } from '@/domain/project/stateNodeHistory';
import {
  buildCanonicalStateYaml,
  buildStatePointRows,
  readStatePointValue,
  type StatePointRow,
  workspaceDraftOperationsToStateOperations,
} from '@/domain/project/stateViewModel';
import { isBranchDraft } from '@/domain/project/workspaceEntry';
import { mergePublishedSchemaVersions } from '@/domain/schemas/publishedSchemaVersions';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { buildAuthoringReviewProjection } from '@/domain/workspaces/authoringReview';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { changeCheckRows, EMPTY_WORKSPACE_REVIEW } from '@/domain/workspaces/changeDecision';
import type { OpenChatTarget, ReplyTarget } from '@/domain/workspaces/chatReferences';
import {
  composeCardsAtPath,
  composeDraftChangeCards,
  composeDraftValueAtPath,
} from '@/domain/workspaces/composeDraftChanges';
import { composeObjectPath, composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { operationFieldSelection } from '@/domain/workspaces/composeOperationStacks';
import {
  type DraftStructureNode,
  type DraftYOp,
  draftStructureRows,
} from '@/domain/workspaces/draftStructure';
import {
  draftValueAt,
  MANUAL_STAGING_EVENT_ID,
  type ManualStagingControls,
  stageDraftOps,
  stagedManualReason,
  stagedObjectGroups,
  UNGROUPED_MANUAL_HINT,
} from '@/domain/workspaces/manualStaging';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import {
  DEFAULT_WORKSPACE_SCHEMA_CHOICE_ID,
  hasUnappliedSchemaEdit,
  listWorkspaceSchemaChoices,
  workspaceSchemaChoiceId,
} from '@/domain/workspaces/schemaBindings';
import { hasAuthoring } from '@/domain/workspaces/selectors';
import { WorkspaceMaterialInventoryContext } from '@/hooks/materials/useProjectMaterials';
import { useAssistantSchemaSettings } from '@/hooks/schemas/useAssistantSchemaSettings';
import { useProjectYSchemaVersions } from '@/hooks/schemas/useProjectYSchemaVersions';
import type { PreparedSchemaDraft } from '@/hooks/schemas/useSchemaContentPreparation';
import { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import { useCompactViewport } from '@/hooks/shared/useChatCompactViewport';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import {
  forgetWorkspaceChatDraft,
  forgetWorkspaceConversation,
  useWorkspaceChatDraftSummary,
} from '@/hooks/sourceThreads/sourceThreadSession';
import { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import { useDraftSaveQueue } from '@/hooks/workspaces/useDraftSaveQueue';
import { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import {
  useWorkspaceChatNavigation,
  type WorkspaceChatDraft,
} from '@/hooks/workspaces/useWorkspaceChatNavigation';
import { useWorkspaceChatRevision } from '@/hooks/workspaces/useWorkspaceChatRevision';
import {
  REVIEW_DRAFT_CHANGED,
  type WorkspaceComposeReviewController,
} from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { useWorkspaceConversations } from '@/hooks/workspaces/useWorkspaceConversations';
import { validateWorkspaceCandidateYOps } from '@/hooks/workspaces/useWorkspaceYOps';
import { useChatStore } from '@/store/chatStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { ApiCommit, Conversation } from '@/types/api';
import type {
  SourceBundleItem,
  WorkspaceCandidate,
  WorkspaceSchemaCandidateField,
  WorkspaceYOpsDraftOperation,
} from '@/types/workspaces';
import type { WorkspaceYOpsValue } from '@/types/workspaceYops';
import { cn } from '@/utils/cn';
import { markInteraction } from '@/utils/interactionTiming';
import {
  AssistantSchemaSettingsDetails,
  AssistantSchemaSettingsTimeline,
} from './AssistantSchemaSettingsCard';
import { ComposeActivityChangeRow } from './ComposeActivityChangeRow';
import {
  ComposeActivityTimeline,
  type ComposeSchemaTimelineEvent,
} from './ComposeActivityTimeline';
import { ComposeAuthoringAssistant } from './ComposeAuthoringAssistant';
import { ComposeFieldDialog } from './ComposeFieldDialog';
import {
  ComposeChangeContext,
  ComposeChangeReason,
  ComposeNodeHistoryPanel,
} from './ComposeNodeHistoryPanel';
import {
  type DraftReviewInputs,
  type ReviewTarget,
  reviewTarget,
  useDraftReviewPreparation,
} from './useDraftReviewPreparation';
import { useWorkspaceContentNavigation } from './useWorkspaceContentNavigation';
import { WorkspaceChatPreview } from './WorkspaceChatPreview';
import {
  type CommitChangeInspection,
  WorkspaceCommitChangeDetails,
} from './WorkspaceCommitChangeDetails';
import { WorkspaceCommitGraph } from './WorkspaceCommitGraph';
import { WorkspaceCommitHistoryPanel } from './WorkspaceCommitHistoryPanel';
import composeStyles from './WorkspaceComposeSurface.module.css';
import { WorkspaceCurrentDraft } from './WorkspaceCurrentDraft';
import { WorkspaceDraftDetails } from './WorkspaceDraftDetails';
import {
  type DraftPage,
  type DraftTool,
  isRepositoryTool,
  WorkspaceDraftToolPanel,
} from './WorkspaceDraftToolPanel';
import headerStyles from './WorkspaceHeader.module.css';
import { WorkspacePendingSchemaReview } from './WorkspacePendingSchemaReview';
import { WorkspaceReplyTool } from './WorkspaceReplyTool';
import { WorkspaceReviewCodeView } from './WorkspaceReviewCodeView';
import diffStyles from './WorkspaceReviewDiff.module.css';
import {
  WorkspaceReviewBaseline,
  WorkspaceReviewContentPreview,
  WorkspaceReviewSchemaView,
  WorkspaceReviewYaml,
} from './WorkspaceReviewDocuments';
import { useReviewHistory, useWorkspaceLocation } from './WorkspaceReviewHistory';
import { WorkspaceReviewValidation } from './WorkspaceReviewValidation';
import {
  useWorkspaceReviewSubject,
  WorkspaceReviewWorkbench,
  workspaceReviewSubjectChanges,
} from './WorkspaceReviewWorkbench';
import workbenchStyles from './WorkspaceReviewWorkbench.module.css';
import { WorkspaceShareCard } from './WorkspaceShareCard';
import { WorkspaceSnapshotReview } from './WorkspaceSnapshotReview';
import { WorkspaceToolFrame } from './WorkspaceToolFrame';

type ReviewPane = 'rendered' | 'changes' | 'yaml' | 'checks';
type WorkspaceTool = 'source' | 'edit' | 'delivery';
type YamlMaterial = SourceBundleItem & { materialId: string };
type ComposeChangeFilter = 'all' | 'modified' | 'added' | 'attention';
const CONVERSATION_WIDTH_KEY = 't3x-compose-balanced-conversation-width';
const DISCUSSION_WIDTH_KEY = 't3x-compose-balanced-inspector-width';
const SPLIT_CHAT_WIDTH = 450; // 434px chat card plus two 8px gutters.
const REVIEW_VIEWS = ['changes', 'rendered', 'yaml'] as const;
const CHANGE_SCOPES = ['latest', 'all'] as const;

function parseReviewPane(value: string | null): ReviewPane {
  return value === 'rendered' || value === 'yaml' || value === 'checks' ? value : 'changes';
}

function parseWorkspaceTool(value: string | null): WorkspaceTool | null {
  return value === 'source' || value === 'edit' || value === 'delivery' ? value : null;
}

// Older Workspace URLs address tools. They never select a different page or create a Review.
function useDraftToolRoute(candidate: WorkspaceCandidate) {
  const { pathname, params } = useWorkspaceLocation();
  const router = useRouter();
  const query = params.toString();
  const rawPane = params.get('reviewPane');
  const legacyTool = parseWorkspaceTool(rawPane);
  const requested = parseWorkspaceTool(params.get('workspaceTool')) ?? legacyTool;
  const preview =
    params.get('workspaceMode') === 'review' ||
    (!params.has('workspaceMode') &&
      (rawPane === 'changes' ||
        rawPane === 'yaml' ||
        rawPane === 'rendered' ||
        rawPane === 'validation'));
  const entry: 'preview' | 'source' | 'delivery' | null =
    requested === 'edit' ? null : (requested ?? (preview ? 'preview' : null));
  const returnTo =
    entry === 'delivery'
      ? checksReturnTo(params.get('returnTo'), candidate.projectId, pathname)
      : null;
  const { value: preferred, select: remember } = useViewPreference({
    key: `t3x.workspace-view:${candidate.projectId}:${candidate.id}:review`,
    options: REVIEW_VIEWS,
    defaultValue: 'changes',
  });
  const [selected, setSelected] = useState<{ query: string; pane: typeof preferred }>();
  // A new history entry must take precedence even if an older URL is revisited.
  useEffect(() => {
    if (selected && selected.query !== query) setSelected(undefined);
  }, [query, selected]);
  const pane =
    selected?.query === query
      ? selected.pane
      : entry === 'preview' && rawPane
        ? parseReviewPane(rawPane)
        : preferred;

  const replace = useCallback(
    (tool?: 'delivery' | 'source' | 'preview', view?: string) => {
      const next = new URLSearchParams(query);
      next.delete('reviewPane');
      next.delete('workspaceTool');
      if (tool !== 'delivery') next.delete('returnTo');
      next.set('workspaceMode', tool === 'preview' || tool === 'delivery' ? 'review' : 'compose');
      if (tool && tool !== 'preview') next.set('workspaceTool', tool);
      if (view) next.set('reviewPane', view);
      router.replace(`${pathname}?${next}${window.location.hash}`, { scroll: false });
    },
    [pathname, query, router]
  );

  useEffect(() => {
    if (requested === 'edit') replace();
    else if (legacyTool && requested) replace(requested);
    else if (!requested && rawPane === 'validation') replace('preview', 'changes');
  }, [requested, legacyTool, rawPane, replace]);

  const choosePane = (view: typeof preferred) => {
    remember(view);
    if (entry === 'preview') {
      setSelected({ query, pane: view });
      replace('preview', view);
    }
  };
  return { entry, pane, choosePane, returnTo, replace, preview };
}

type NavigationGuard = ReturnType<typeof useWorkspaceContentNavigation>['requestNavigation'];

interface WorkspaceComposeReviewSurfaceProps {
  branchOptions?: string[];
  candidate: WorkspaceCandidate;
  controller: WorkspaceComposeReviewController;
  previewRequested?: boolean;
  onBranchChange?: (
    branch: string,
    requestNavigation?: (navigate: () => void) => void
  ) => Promise<void> | void;
  onCreateBranch?: (
    name: string,
    fromBranch: string,
    requestNavigation?: (navigate: () => void) => void
  ) => Promise<void>;
  onPreviewHandled?: () => void;
}

function BranchComparison({
  activity,
  local,
  onBack,
  onSynced,
}: {
  activity: ReturnType<typeof useComposeActivity>;
  local?: WorkspaceLocalChanges;
  onBack: () => void;
  onSynced: () => void;
}) {
  const preview = activity.reconciliationPreview;
  const busy = activity.reconciling || activity.reconciliationDeciding;
  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--surface-card)] text-[var(--text-primary)]',
        composeStyles.workspaceTheme
      )}
    >
      <main className="min-h-0 flex-1 overflow-y-auto bg-[var(--surface-panel)] px-4 py-5 lg:px-8">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-2">
              <Button size="sm" variant="ghost" disabled={busy} onClick={onBack}>
                <ArrowLeft aria-hidden="true" className="size-4" /> Back to Workspace
              </Button>
              <div>
                <h1 className="text-xl font-semibold">
                  {local ? 'Sync local edits with the branch' : 'Resolve branch conflicts'}
                </h1>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  {local
                    ? 'Preview includes your unsaved changes. Go back to keep editing, or confirm to save the result to your private Draft.'
                    : 'Compare only the fields changed by both sides, then choose one result for each conflict.'}
                </p>
              </div>
            </div>
            {preview ? (
              <div className="flex flex-wrap gap-2 text-xs text-[var(--text-tertiary)]">
                <span className="rounded-full border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-2 py-1">
                  Base {preview.baseHead?.slice(0, 12) ?? 'empty'}
                </span>
                <span className="rounded-full border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-2 py-1">
                  Latest {preview.currentRefHead?.slice(0, 12) ?? 'empty'}
                </span>
                <span className="rounded-full border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-2 py-1">
                  Draft revision {preview.workspaceRevision}
                </span>
              </div>
            ) : null}
          </header>

          {activity.reconciling ? (
            <div className="rounded-xl border border-[var(--stroke-divider)] bg-[var(--surface-card)] p-8 text-center text-sm text-[var(--text-secondary)]">
              Preparing three-way comparison…
            </div>
          ) : null}

          {activity.reconciliationError ? (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-error)]/30 bg-[var(--status-error-muted)] p-4 text-sm text-[var(--status-error)]"
              role="alert"
            >
              <span>{activity.reconciliationError}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void activity.prepareReconciliation(undefined, local)}
              >
                {preview?.conflicts.length ? 'Reload comparison and reset choices' : 'Retry'}
              </Button>
            </div>
          ) : null}

          {preview?.conflicts.length ? (
            <WorkspaceReconciliationResolver
              key={preview.preparationDigest}
              preparation={preview}
              disabled={activity.reconciliationDeciding}
              onResolve={(resolutions) => {
                void (
                  local
                    ? activity.decideReconciliation('resolve', resolutions, local)
                    : activity.decideReconciliation('resolve', resolutions)
                ).then((resolved) => {
                  if (resolved) onSynced();
                });
              }}
            />
          ) : preview ? (
            <section className="rounded-xl border border-[var(--stroke-divider)] bg-[var(--surface-card)] p-5">
              <h2 className="font-semibold">No overlapping changes</h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Your Draft can be replayed safely on the latest branch.
              </p>
              <Button
                className="mt-4"
                disabled={activity.reconciliationDeciding}
                onClick={() => {
                  void (
                    local
                      ? activity.decideReconciliation('adopt', undefined, local)
                      : activity.decideReconciliation('adopt')
                  ).then((resolved) => {
                    if (resolved) onSynced();
                  });
                }}
              >
                Keep my edits and sync
              </Button>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export function WorkspaceComposeReviewSurface({
  branchOptions = [],
  candidate,
  controller,
  previewRequested,
  onBranchChange,
  onCreateBranch,
  onPreviewHandled,
}: WorkspaceComposeReviewSurfaceProps) {
  const toolRoute = useDraftToolRoute(candidate);
  const reconciliationPreparationStarted = useRef(false);
  const { pathname, params: searchParams } = useWorkspaceLocation();
  const reviewHistory = useReviewHistory();
  const router = useRouter();
  const routeQuery = searchParams.toString();
  const routeParams = new URLSearchParams(routeQuery);
  const reconciliationPage = routeParams.get('workspaceReconcile') === '1';
  const authoringBootstrap = useWorkspaceAuthoringBootstrap(
    controller.candidate,
    controller.ensureSaved
  );
  // Compose publication and Review must observe the same current Draft projection.
  const activity = useComposeActivity(controller.candidate, authoringBootstrap.active);
  const selectedWorkspace =
    controller.candidate.id === candidate.id &&
    controller.candidate.projectId === candidate.projectId
      ? controller.candidate
      : candidate;
  const savedSchema = useStudioSchemaEditCandidate(
    selectedWorkspace.projectId,
    selectedWorkspace.id,
    selectedWorkspace.revision,
    selectedWorkspace.id === candidate.id &&
      selectedWorkspace.revision === candidate.revision &&
      (selectedWorkspace.revision === undefined ||
        candidate.schemaActivity?.hasEditCandidate === false),
    toolRoute.entry === 'preview' ? selectedWorkspace.targetBranch : undefined
  );
  const syncRequired = (activity.newActivity ?? activity.view)?.synchronization?.required;

  const setReconciliationPage = useCallback(
    (open: boolean) => {
      const params = new URLSearchParams(routeQuery);
      if (open) params.set('workspaceReconcile', '1');
      else params.delete('workspaceReconcile');
      const query = params.toString();
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, routeQuery, router]
  );

  const [reviewRequest, setReviewRequest] = useState<{ scope: string; target: ReviewTarget }>();
  const reviewScope = JSON.stringify([candidate.projectId, candidate.id, candidate.targetBranch]);
  const inline = reviewHistory?.inline;
  const inlineTarget =
    inline?.projectId === candidate.projectId &&
    inline.workspaceId === candidate.id &&
    inline.target.refName === (candidate.targetBranch || 'main')
      ? inline.target
      : undefined;
  const openSnapshot = (target: ReviewTarget) => {
    if (reviewHistory) {
      reviewHistory.open(candidate.projectId, candidate.id, target);
      return;
    }
    setReviewRequest({ scope: reviewScope, target });
    if (toolRoute.entry) toolRoute.replace();
  };

  useEffect(() => {
    if (!reconciliationPage) {
      reconciliationPreparationStarted.current = false;
      return;
    }
    if (
      reconciliationPreparationStarted.current ||
      !syncRequired ||
      activity.reconciliationPreview ||
      activity.reconciling ||
      activity.reconciliationError
    )
      return;
    reconciliationPreparationStarted.current = true;
    void activity.prepareReconciliation();
  }, [activity, reconciliationPage, syncRequired]);

  if (reconciliationPage) {
    const back = () => setReconciliationPage(false);
    return <BranchComparison activity={activity} onBack={back} onSynced={back} />;
  }

  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--surface-card)] text-[var(--text-primary)]',
        composeStyles.workspaceTheme
      )}
    >
      <div className={composeStyles.workspaceBody}>
        <div className={composeStyles.workspaceContent}>
          <ComposeSurface
            key={
              activity.ownerKey ??
              JSON.stringify([candidate.projectId, candidate.id, candidate.targetBranch])
            }
            candidate={controller.candidate ?? candidate}
            controller={controller}
            activity={activity}
            authoringBootstrap={authoringBootstrap}
            branchOptions={branchOptions}
            onBranchChange={onBranchChange}
            onCreateBranch={onCreateBranch}
            onReconcile={() => setReconciliationPage(true)}
            previewRequested={previewRequested}
            onPreviewHandled={onPreviewHandled}
            toolRoute={toolRoute}
            reviewRequest={
              inlineTarget ??
              (reviewRequest?.scope === reviewScope ? reviewRequest.target : undefined)
            }
            onSnapshot={openSnapshot}
            savedSchema={savedSchema}
          />
        </div>
      </div>
    </div>
  );
}

function WorkspaceSchemaSelect({
  candidate,
  controller,
  activity,
  onPrepared,
  requestNavigation,
}: {
  candidate: WorkspaceCandidate;
  controller: WorkspaceComposeReviewController;
  activity: ReturnType<typeof useComposeActivity>;
  onPrepared: (receipt: PreparedSchemaDraft) => Promise<void>;
  requestNavigation?: (navigate: () => void) => void;
}) {
  const { view } = activity;
  const unbound = view?.currentSchema?.status === 'unbound';
  const [inspected, setInspected] = useState<PreparedSchemaDraft>();
  const published = useProjectYSchemaVersions(candidate.projectId);
  const choices = useMemo(() => {
    const registry = mergePublishedSchemaVersions(
      getSchemaRegistryPreview(candidate.projectId),
      published.versions,
      candidate.projectId
    );
    return listWorkspaceSchemaChoices(
      registry.families.flatMap((family) => family.releases),
      candidate.schemaBindings[0]
    );
  }, [candidate.projectId, candidate.schemaBindings, published.versions]);
  const selectedId = unbound
    ? ''
    : candidate.schemaBindings[0]
      ? workspaceSchemaChoiceId(candidate.schemaBindings[0])
      : DEFAULT_WORKSPACE_SCHEMA_CHOICE_ID;

  return (
    <>
      <select
        aria-label="Workspace schema"
        className="w-full min-w-0 truncate rounded border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-2 py-1.5 text-xs text-[var(--text-secondary)]"
        title={choices.find((choice) => choice.id === selectedId)?.label}
        disabled={controller.isBusy || !controller.bindSchema}
        onChange={(event) => {
          const choice = choices.find((item) => item.id === event.target.value);
          if (choice) {
            const bind = () => {
              if (unbound && view && choice.id === DEFAULT_WORKSPACE_SCHEMA_CHOICE_ID) {
                setInspected({
                  workspaceRevision: view.workspaceRevision,
                  compositionRevision: view.compositionRevision,
                  refHead: view.basis.refHead,
                });
                return;
              }
              void controller.bindSchema(choice.binding);
            };
            if (requestNavigation) requestNavigation(bind);
            else bind();
          }
        }}
        value={selectedId}
      >
        {unbound ? (
          <option value="" disabled>
            Choose a Schema
          </option>
        ) : null}
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.label}
          </option>
        ))}
      </select>
      {inspected && (
        <SchemaContentPreparationDialog
          open
          projectId={candidate.projectId}
          workspaceId={candidate.id}
          revision={inspected.workspaceRevision}
          inspectedDraft={inspected}
          target={{ kind: 'builtin', canonicalName: 't3x/prd', version: 'v2' }}
          superseded={Boolean(
            activity.newActivity ||
              view?.synchronization?.required ||
              view?.workspaceRevision !== inspected.workspaceRevision ||
              view.compositionRevision !== inspected.compositionRevision ||
              view.basis.refHead !== inspected.refHead
          )}
          onOpenChange={(open) => {
            if (!open) setInspected(undefined);
          }}
          onPrepared={onPrepared}
        />
      )}
    </>
  );
}

function WorkspaceHeader({
  branchOptions = [],
  candidate,
  onBranchChange,
  onCreateBranch,
  requestNavigation,
  reviewAction,
}: Pick<
  WorkspaceComposeReviewSurfaceProps,
  'branchOptions' | 'candidate' | 'onBranchChange' | 'onCreateBranch'
> & {
  reviewAction: ReactNode;
  requestNavigation: NavigationGuard;
}) {
  const selectedBranch = candidate.targetBranch || 'main';
  const repositoryPath =
    getCanonicalRepositoryPath(usePathname()) ?? getProjectIdRepoPath(candidate.projectId);
  const userId = useSessionUserId();
  const availableBranches = Array.from(
    new Set([selectedBranch, ...branchOptions.map((branch) => branch.trim()).filter(Boolean)])
  );

  return (
    <header className={cn(headerStyles.header, headerStyles.scrollGutter)}>
      <div className={headerStyles.headerContent}>
        <div className={headerStyles.identity}>
          <BoxIcon aria-hidden="true" />
          <span className="text-[var(--text-secondary)]">Classic workspace</span>
          <span title={candidate.title}>{candidate.title}</span>
        </div>
        <div className={headerStyles.branch}>
          <StateBranchControls
            key={`${candidate.projectId}:${candidate.id}:${selectedBranch}`}
            branch={selectedBranch}
            branchOptions={availableBranches}
            disabled={!onBranchChange}
            headCommitHash={null}
            onBranchChange={(branch) => {
              const navigate = () => void onBranchChange?.(branch, requestNavigation);
              requestNavigation(navigate);
            }}
            onCreateBranch={
              onCreateBranch
                ? (name, fromBranch) => onCreateBranch(name, fromBranch, requestNavigation)
                : undefined
            }
            requestCreateNavigation={requestNavigation}
            showCreate={false}
          />
        </div>
        {isBranchDraft(candidate.id, selectedBranch, userId) && (
          <NextLink
            className="text-xs text-[var(--accent-commit)] underline decoration-1 underline-offset-[3px]"
            href={workspaceShellLocation(repositoryPath, selectedBranch)}
            prefetch={false}
          >
            Open Workspace
          </NextLink>
        )}
        <div className={headerStyles.meta}>{reviewAction}</div>
      </div>
    </header>
  );
}

function ComposeSurface({
  reviewRequest,
  onSnapshot,
  activity,
  authoringBootstrap,
  branchOptions,
  onBranchChange,
  onCreateBranch,
  onReconcile,
  previewRequested,
  onPreviewHandled,
  candidate,
  controller,
  toolRoute,
  savedSchema,
}: WorkspaceComposeReviewSurfaceProps & {
  activity: ReturnType<typeof useComposeActivity>;
  authoringBootstrap: ReturnType<typeof useWorkspaceAuthoringBootstrap>;
  reviewRequest?: ReviewTarget;
  onSnapshot: (target: ReviewTarget) => void;
  onReconcile: () => void;
  toolRoute: ReturnType<typeof useDraftToolRoute>;
  savedSchema: ReturnType<typeof useStudioSchemaEditCandidate>;
}) {
  const router = useRouter();
  const { pathname, params: routeParams } = useWorkspaceLocation();
  const syncRequired = (activity.newActivity ?? activity.view)?.synchronization?.required;
  const entry = toolRoute.entry;
  const [fieldDialog, setFieldDialog] = useState<'structure' | 'yaml' | 'schema' | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const dragOrigin = useRef<{ x: number; width: number } | null>(null);
  const draftDragOrigin = useRef<{ x: number; width: number } | null>(null);
  const [layout, setLayout] = useState<'chat' | 'page' | 'split' | 'merged' | 'chat-tab'>(
    entry ? 'split' : 'chat'
  );
  const merged = layout === 'merged' || layout === 'chat-tab';
  const chatTabActive = layout === 'chat-tab';
  const inspectorOpen = layout !== 'chat';
  const [inspectedStructure, setInspectedStructure] = useState(false);
  const compact = useCompactViewport('(max-width: 840px)');
  const [mobileChats, setMobileChats] = useState(false);
  const expandChatsButton = useRef<HTMLButtonElement>(null);
  const mobileChatsButton = useRef<HTMLButtonElement>(null);
  const collapseChatsButton = useRef<HTMLButtonElement>(null);
  const draftButton = useRef<HTMLButtonElement>(null);
  const [boardWidth, setBoardWidth] = useState(1440);
  const [customDraftWidth, setCustomDraftWidth] = useState<number | null>(null);
  const [customDiscussionWidth, setCustomDiscussionWidth] = useState<number | null>(null);
  const [collapsedPreference, setCollapsedPreference] = useState<boolean | null>(null);
  const [resizing, setResizing] = useState(false);
  const {
    value: draftSubject,
    select: chooseDraftSubject,
    show: setDraftSubject,
  } = useViewPreference({
    key: 't3x.workspace.draft-subject',
    scope: { projectId: candidate.projectId, workspaceId: candidate.id },
    options: ['content', 'schema'],
    defaultValue: 'content',
  });
  const [rightView, setActiveTool] = useState<DraftPage>(entry ?? 'new');
  const [structurePath, setStructurePath] = useState<string>();
  const splitStructure =
    rightView === 'structure' && draftSubject === 'content' && structurePath !== undefined;
  const balancedDraftWidth = balancedRailWidth('navigation', boardWidth);
  const balancedDiscussionWidth = balancedRailWidth('inspector', boardWidth);
  const draftCollapsed = collapsedPreference ?? (layout === 'split' || merged);
  const draftWidth = Math.max(
    180,
    Math.min(customDraftWidth ?? balancedDraftWidth, boardWidth - (layout === 'split' ? 640 : 320))
  );
  const railWidth = draftCollapsed ? 48 : draftWidth;
  const maxDiscussionWidth = Math.max(320, boardWidth - railWidth - SPLIT_CHAT_WIDTH);
  const discussionWidth = Math.min(
    customDiscussionWidth ??
      (splitStructure ? Math.max(640, balancedDiscussionWidth) : balancedDiscussionWidth),
    maxDiscussionWidth
  );
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const measure = () => {
      if (board.clientWidth) setBoardWidth(board.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    try {
      const stored = Number(localStorage.getItem(DISCUSSION_WIDTH_KEY));
      if (Number.isSafeInteger(stored) && stored >= 320) setCustomDiscussionWidth(stored);
      const draftStored = Number(localStorage.getItem(CONVERSATION_WIDTH_KEY));
      if (draftStored >= 180 && draftStored <= 560) setCustomDraftWidth(draftStored);
      if (localStorage.getItem('t3x-workspace-draft-collapsed') === 'true')
        setCollapsedPreference(true);
    } catch {
      /* Storage can be unavailable in private browser contexts. */
    }
  }, []);
  const toggleConversations = (open: boolean) => {
    if (compact) {
      setMobileChats(open);
    } else {
      const collapsed = !open;
      setCollapsedPreference(inspectorOpen || collapsed ? collapsed : null);
      try {
        localStorage.setItem('t3x-workspace-draft-collapsed', String(collapsed));
      } catch {
        /* Collapsing still works without storage. */
      }
    }
    const trigger = compact ? mobileChatsButton : expandChatsButton;
    requestAnimationFrame(() =>
      (open ? collapseChatsButton : trigger).current?.focus({ preventScroll: true })
    );
  };
  const resizeDiscussion = (width: number | null) => {
    const next =
      width === null ? null : Math.round(Math.max(320, Math.min(maxDiscussionWidth, width)));
    setCustomDiscussionWidth(next);
    try {
      if (next === null) localStorage.removeItem(DISCUSSION_WIDTH_KEY);
      else localStorage.setItem(DISCUSSION_WIDTH_KEY, String(next));
    } catch {
      /* Resizing still works without storage. */
    }
  };
  const resizeDraft = (width: number | null) => {
    const measuredDiscussionWidth = boardRef.current
      ?.querySelector('[data-compose-rail]')
      ?.getBoundingClientRect().width;
    const actualDiscussionWidth =
      layout === 'split' ? measuredDiscussionWidth || discussionWidth : 0;
    const maximum = Math.min(
      560,
      Math.max(180, (boardRef.current?.clientWidth || 1680) - actualDiscussionWidth - 320)
    );
    const next = width === null ? null : Math.round(Math.max(180, Math.min(maximum, width)));
    setCustomDraftWidth(next);
    try {
      if (next === null) localStorage.removeItem(CONVERSATION_WIDTH_KEY);
      else localStorage.setItem(CONVERSATION_WIDTH_KEY, String(next));
    } catch {
      /* Resizing still works without storage. */
    }
  };
  const preferenceKey = `t3x.workspace-view:${candidate.projectId}:${candidate.id}`;
  const [sidePanel, setSidePanel] = useState<'history' | 'chat'>('chat');
  const [focusSchemaPath, setFocusSchemaPath] = useState<string>();
  const [pinnedReview, setPinnedReview] = useState<ReviewTarget>();
  const [shareCommit, setShareCommit] = useState<string>();
  const [openedReply, setReply] = useState<{ scope: string; target: ReplyTarget }>();
  const chatOrigin = useRef<{ source: HTMLElement; messageId?: string } | null>(null);
  const [openTools, setOpenTools] = useState<DraftTool[]>(entry ? [entry] : []);
  // Closing a tab must not discard unsubmitted paths or an in-flight source selection.
  const [sourceOpened, setSourceOpened] = useState(entry === 'source');
  const [deliveryOrigin, setDeliveryOrigin] = useState<string | null>(null);
  useEffect(() => {
    if (entry === 'delivery') {
      setDeliveryOrigin(toolRoute.returnTo ?? (toolRoute.preview ? 'preview' : null));
    }
  }, [entry, toolRoute.returnTo, toolRoute.preview]);
  const setRightView = useCallback((view: DraftPage) => {
    if (view === 'source') setSourceOpened(true);
    setLayout((current) => (current === 'chat-tab' ? 'merged' : current));
    if (view !== 'new') setOpenTools((tabs) => (tabs.includes(view) ? tabs : [...tabs, view]));
    setActiveTool(view);
  }, []);
  // Only explicit links and workflow handoffs can select a tool on arrival.
  // Ordinary switches keep the conversation and each tool's local state mounted.
  const lastEntry = useRef(entry);
  useEffect(() => {
    if (!previewRequested) return;
    if (!entry) {
      setLayout('split');
      setRightView('preview');
    }
    onPreviewHandled?.();
  }, [entry, previewRequested, onPreviewHandled, setRightView]);
  useEffect(() => {
    const previous = lastEntry.current;
    lastEntry.current = entry;
    if (entry !== previous) {
      if (entry) {
        setLayout('split');
        setRightView(entry);
        setMobileChats(false);
      } else if (previous === rightView && !reviewRequest) setLayout('chat');
      return;
    }
    if (entry && !reviewRequest && (!inspectorOpen || rightView !== entry)) toolRoute.replace();
  }, [entry, inspectorOpen, rightView, reviewRequest, setRightView, toolRoute.replace]);
  useEffect(() => {
    if (entry === 'preview') markInteraction('review', 'route');
  }, [entry]);
  const reviewHistory = useReviewHistory();
  const lastReviewRequest = useRef<ReviewTarget | undefined>(undefined);
  const reviewArrivals = reviewHistory?.arrivals ?? 0;
  const lastReviewArrivals = useRef(reviewArrivals);
  const visibleReview = inspectorOpen && rightView === 'review' && !chatTabActive && !mobileChats;
  const wasViewingReview = useRef(false);
  useEffect(() => {
    const previous = lastReviewRequest.current;
    lastReviewRequest.current = reviewRequest;
    const arrived = lastReviewArrivals.current !== reviewArrivals;
    lastReviewArrivals.current = reviewArrivals;
    if (!reviewRequest) {
      // Back can restore an addressed preview or tool while the Review is still visible.
      if (previous && visibleReview && !entry) setLayout('chat');
      return;
    }
    // A quick Back can return here before React rendered the page without this Review.
    if (previous === reviewRequest && !arrived) return;
    setPinnedReview(reviewRequest);
    setLayout((current) => (current === 'chat' ? 'split' : current));
    setMobileChats(false);
    setRightView('review');
  }, [entry, reviewArrivals, reviewRequest, setRightView, visibleReview]);
  useEffect(() => {
    if (wasViewingReview.current === visibleReview) return;
    wasViewingReview.current = visibleReview;
    if (!reviewHistory) return;
    if (!visibleReview) reviewHistory.leave();
    else if (pinnedReview && !reviewHistory.inline)
      reviewHistory.open(candidate.projectId, candidate.id, pinnedReview);
  }, [visibleReview, reviewHistory, pinnedReview, candidate.projectId, candidate.id]);
  const closeTool = (tool: DraftTool) => {
    if (tool === 'changes' && nodeInput) {
      contentNavigation.requestNavigation(() => removeTool(tool));
      return;
    }
    removeTool(tool);
  };
  const removeTool = (tool: DraftTool) => {
    if (isRepositoryTool(tool)) {
      // Removing an iframe skips the editor's normal beforeunload prompt.
      const frame = boardRef.current?.querySelector<HTMLIFrameElement>(
        `iframe[data-repository-tool="${tool}"]`
      );
      const page = frame?.contentDocument?.defaultView;
      if (
        page &&
        !page.dispatchEvent(new Event('beforeunload', { cancelable: true })) &&
        !window.confirm('Close this tab and discard unsaved changes?')
      )
        return;
    }
    if (tool === 'structure') setStructurePath(undefined);
    if (tool === 'share') setShareCommit(undefined);
    if (tool === 'reply') setReply(undefined);
    if (tool === 'delivery') setDeliveryOrigin(null);
    if (tool === 'review') setPinnedReview(undefined);
    const remaining = openTools.filter((tab) => tab !== tool);
    setOpenTools(remaining);
    setActiveTool(remaining[Math.max(0, openTools.indexOf(tool) - 1)] ?? 'new');
  };
  const {
    value: changeScope,
    select: chooseChangeScope,
    show: setChangeScope,
  } = useViewPreference({
    key: `${preferenceKey}:scope`,
    options: CHANGE_SCOPES,
    defaultValue: 'latest',
  });
  const [commitSelection, setCommitSelection] = useState<{
    scope: string;
    commit: ApiCommit;
  } | null>(null);
  const commitScope = JSON.stringify([candidate.projectId, candidate.id, candidate.targetBranch]);
  const historicalCommit = commitSelection?.scope === commitScope ? commitSelection.commit : null;
  const [commitInspection, setCommitInspection] = useState<{
    scope: string;
    value: CommitChangeInspection;
  } | null>(null);
  const historicalInspection =
    commitInspection?.scope === commitScope &&
    commitInspection.value.commitDigest === historicalCommit?.hash
      ? commitInspection.value
      : null;
  useEffect(() => {
    setCommitSelection(null);
  }, [commitScope]);
  const [activitySelection, setActivitySelection] = useState<ComposeActivitySelection | null>(null);
  if (activitySelection && !activity.view) setActivitySelection(null);
  const [schemaSelection, setSchemaSelection] = useState<{
    workspaceId: string;
    settingsId: string;
  } | null>(null);
  const [schemaCandidateEpoch, setSchemaCandidateEpoch] = useState(0);
  const [schemaConversationId, setSchemaConversationId] = useState<string>();
  const [structureError, setStructureError] = useState<string | null>(null);
  const [dialogInput, setDialogInput] = useState(false);
  const [nodeInput, setNodeInput] = useState(false);
  const [contentResetOpen, setContentResetOpen] = useState(false);
  const [workspaceRefreshError, setWorkspaceRefreshError] = useState<string | null>(null);
  const [readingWorkspace, setReadingWorkspace] = useState(false);
  const [retryingRefresh, setRetryingRefresh] = useState(false);
  const confirmedSave = activity.savedWorkspaceRevision !== undefined;
  const contentRefreshError = confirmedSave ? activity.error : null;
  const metadataError = activity.view ? workspaceRefreshError : null;
  const refreshError = [contentRefreshError, metadataError].filter(Boolean).join(' ');
  const saveBlocked = Boolean(
    readingWorkspace || retryingRefresh || refreshError || activity.error
  );
  const refreshWorkspace = useCallback(
    async (minimumRevision?: number) => {
      setReadingWorkspace(true);
      try {
        await controller.refreshFromServer(minimumRevision);
        setWorkspaceRefreshError(null);
      } catch (cause) {
        if (cause instanceof T3xApiError && activity.clearDeniedAccess(cause)) {
          setWorkspaceRefreshError(null);
        } else {
          setWorkspaceRefreshError(
            cause instanceof Error ? cause.message : 'Could not read Workspace metadata.'
          );
        }
      } finally {
        setReadingWorkspace(false);
      }
    },
    [controller.refreshFromServer, activity.clearDeniedAccess]
  );
  // The routed comparison unmounts Compose. Keep the queue mounted for local previews.
  const [localComparison, setLocalComparison] = useState<WorkspaceLocalChanges>();
  const queue = useDraftSaveQueue(
    activity,
    saveBlocked || Boolean(localComparison),
    refreshWorkspace
  );
  const { items: staged, current: publishedCurrent, pending: structurePending, append } = queue;
  const workingCopy = queue.workingCopy;
  const workingCurrent = workingCopy.document;
  const stageManualOps = useCallback(
    async (operations: DraftYOp[], reason?: string) => {
      if (workingCurrent === undefined) {
        setStructureError(workingCopy.error ?? 'Draft activity is not ready');
        return false;
      }
      setStructureError(null);
      try {
        const next = stageDraftOps(workingCurrent, operations, reason);
        append(next.items);
        setLayout((current) => (current === 'chat' ? 'split' : current));
        setRightView('changes');
        setSidePanel('chat');
        setChangeScope('latest');
        return true;
      } catch (cause) {
        setStructureError(cause instanceof Error ? cause.message : 'Could not apply this change.');
        return false;
      }
    },
    [workingCurrent, workingCopy.error, setChangeScope, setRightView, append]
  );
  const canCompareLocal = Boolean(
    syncRequired &&
      staged.length &&
      !structurePending &&
      !queue.retryOriginal &&
      !queue.restoring &&
      !queue.offline &&
      !dialogInput &&
      !nodeInput &&
      !activity.awaitingPublishRefresh &&
      workingCurrent !== undefined &&
      activity.view
  );
  const contentNavigation = useWorkspaceContentNavigation({
    dirty: queue.dirty || dialogInput || nodeInput,
    unapplied: dialogInput || nodeInput,
    busy: structurePending || queue.restoring,
    retryOriginal: queue.retryOriginal,
    recoveryRequired: queue.recoveryRequired,
    inspectRecoveredDraft: () => openDraft('changes'),
    canSave: queue.canSave,
    error: queue.error ?? structureError,
    save: queue.save,
    discard: () => {
      if (!queue.discard()) return false;
      setFieldDialog(null);
      setActivitySelection(null);
      return true;
    },
  });
  const stagingControls: ManualStagingControls = { items: staged, current: publishedCurrent };
  const refreshSavedDraft = async (adoptNewer: boolean) => {
    if (retryingRefresh || readingWorkspace) return;
    setRetryingRefresh(true);
    try {
      // A retry can discover a newer version. Only Load latest adopts it.
      await activity.loadLatest(!adoptNewer);
      if (confirmedSave || metadataError) {
        await refreshWorkspace(
          (adoptNewer ? activity.newActivity?.workspaceRevision : undefined) ??
            activity.savedWorkspaceRevision
        );
      }
    } catch {
      // The authoring read retains its error. Retry metadata once Content is readable.
    } finally {
      setRetryingRefresh(false);
    }
  };
  const reconnectRead = useEffectEvent(() => {
    if (activity.view && (refreshError || activity.error)) void refreshSavedDraft(false);
  });
  useEffect(() => {
    const online = () => reconnectRead();
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, []);
  const compareView = activity.newActivity ?? (workingCopy.error ? activity.view : null);
  const needsComparison = Boolean(staged.length && compareView && !queue.retryOriginal);
  function draftStatus() {
    if (queue.offline && queue.dirty) return 'Offline · not confirmed';
    if (queue.restoring) return 'Checking session…';
    if (structurePending) return queue.retryOriginal ? 'Checking receipt…' : 'Saving…';
    if (needsComparison || canCompareLocal) return 'Compare changes';
    if (queue.error) return queue.retryOriginal ? 'Save unconfirmed' : 'Save failed';
    if (refreshError)
      return queue.dirty ? 'Save paused · refresh failed' : 'Saved · refresh failed';
    if (activity.newActivity || syncRequired) return 'New version';
    if (queue.dirty) return queue.canSave ? 'Waiting to save' : 'Save paused';
    if (!confirmedSave || !activity.view || dialogInput || nodeInput) return undefined;
    return activity.awaitingPublishRefresh || readingWorkspace ? 'Saved · refreshing…' : 'Saved';
  }
  const saveStatus = draftStatus();
  const unappliedLabel = dialogInput || nodeInput ? 'Unapplied input' : undefined;
  const refreshNotice =
    activity.awaitingPublishRefresh || activity.newActivity || refreshError ? (
      <div className={composeStyles.newActivity} role={refreshError ? 'alert' : 'status'}>
        <span>
          {activity.awaitingPublishRefresh || refreshError ? 'Save confirmed. ' : ''}
          {activity.newActivity
            ? `New activity · Workspace r${activity.newActivity.workspaceRevision} · Content r${activity.newActivity.compositionRevision}. `
            : activity.awaitingPublishRefresh && !contentRefreshError
              ? 'Reading the saved Draft… '
              : ''}
          {refreshError}
        </span>
        {activity.newActivity || refreshError ? (
          <button
            type="button"
            disabled={activity.loading || readingWorkspace || retryingRefresh}
            onClick={() => void refreshSavedDraft(Boolean(activity.newActivity))}
          >
            {activity.newActivity ? 'Load latest' : 'Retry refresh'}
          </button>
        ) : null}
      </div>
    ) : null;
  const refreshFeedback = (
    <>
      {refreshNotice}
      {needsComparison && compareView?.current !== undefined ? (
        <section aria-label="Compare local edits" className={composeStyles.draftComparison}>
          <strong>Compare changes</strong>
          <p>Check your edits against the latest Draft before continuing.</p>
          {staged.map(({ id, card }) => (
            <div key={id}>
              <code>{card.path}</code>
              <dl>
                <dt>Before</dt>
                <dd>{JSON.stringify(card.before) ?? 'Not present'}</dd>
                <dt>Your edit</dt>
                <dd>{JSON.stringify(card.after) ?? 'Removed'}</dd>
                <dt>Latest Draft</dt>
                <dd>
                  {JSON.stringify(
                    draftValueAt(compareView.current, card.beforePath ?? card.path)
                  ) ?? 'Not present'}
                </dd>
              </dl>
            </div>
          ))}
        </section>
      ) : null}
      {canCompareLocal ? (
        <output className={composeStyles.newActivity}>
          Preview branch changes to sync and save your local edits.
        </output>
      ) : queue.error && (!workingCopy.error || queue.retryOriginal) ? (
        <div className={composeStyles.newActivity} role="alert">
          <span>{queue.error}</span>
          <button type="button" disabled={!queue.canSave} onClick={() => void queue.save()}>
            {queue.retryOriginal ? 'Retry original save' : 'Retry save'}
          </button>
        </div>
      ) : staged.length && !workingCopy.error ? (
        <output className={composeStyles.newActivity}>
          {structurePending
            ? 'Saving to your Draft…'
            : queue.canSave
              ? 'Waiting to autosave…'
              : 'Autosave paused'}
        </output>
      ) : null}
    </>
  );
  const openStructure = (view: 'structure' | 'yaml' | 'schema') => {
    setStructureError(null);
    setDraftSubject(view === 'schema' ? 'schema' : 'content');
    setFieldDialog(view);
    if (!activity.enabled) void authoringBootstrap.start();
  };
  useEffect(() => {
    if (authoringBootstrap.error) setFieldDialog(null);
  }, [authoringBootstrap.error]);
  // The project, Workspace and branch key resets this subtree. Do not close a Review on mount.
  const selectActivity = useCallback(
    (selection: ComposeActivitySelection, panel: 'history' | 'chat' | 'preserve' = 'history') => {
      setActivitySelection(selection);
      if (panel !== 'preserve') {
        setRightView('changes');
        setSchemaSelection(null);
        setSidePanel(panel);
      }
    },
    [setRightView]
  );
  const openHistoryAction = useCallback(
    (actionId: string, nodeId: string, path?: string) => {
      void activity.selectActionNode(actionId, nodeId, path).then((selection) => {
        if (!selection) return;
        setChangeScope('latest');
        selectActivity(selection, 'history');
      });
    },
    [activity.selectActionNode, selectActivity, setChangeScope]
  );
  const navigation = useWorkspaceChatNavigation(candidate.projectId, candidate.id);
  const reply = openedReply?.scope === navigation.scope ? openedReply.target : undefined;
  const chatRevision = useWorkspaceChatRevision(
    navigation.scope,
    activity.view?.workspaceRevision ?? candidate.revision ?? 0
  );
  const activeConversationId =
    navigation.selected?.kind === 'conversation' ? navigation.selected.id : undefined;
  // A local starter already has an ID, but its chat archive exists only after persistence.
  const hasSavedWorkspace =
    candidate.revision !== undefined || Boolean(hasAuthoring(candidate) || activity.view);
  const conversationsQuery = useWorkspaceConversations(
    candidate.projectId,
    hasSavedWorkspace,
    candidate.id
  );
  const linkedConversationIds = useMemo(
    () =>
      new Set([
        ...(conversationsQuery.workspaceChatIds ?? []),
        ...candidate.sourceBundle.flatMap((source) =>
          source.type === 'chat' && source.conversationId ? [source.conversationId] : []
        ),
      ]),
    [candidate.sourceBundle, conversationsQuery.workspaceChatIds]
  );
  const isWorkspaceConversation = useCallback(
    (item: Conversation) =>
      item.project_id === candidate.projectId &&
      (linkedConversationIds.has(item.conversation_id) ||
        (!conversationsQuery.workspaceChatIds &&
          conversationMetadataValue(item, 'workspace_id') === candidate.id)),
    [candidate.id, candidate.projectId, conversationsQuery.workspaceChatIds, linkedConversationIds]
  );
  const conversations = useMemo(
    () =>
      (conversationsQuery.data?.conversations ?? [])
        .filter(isWorkspaceConversation)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [conversationsQuery.data?.conversations, isWorkspaceConversation]
  );
  const archivedIds = conversationsQuery.archivedIds;
  const recent = useMemo(
    () => conversations.filter((item) => !archivedIds?.includes(item.conversation_id)),
    [conversations, archivedIds]
  );
  const listedChat = recent.find((item) => item.conversation_id === activeConversationId);
  const [restored, setRestored] = useState<{ scope: string; chat: Conversation }>();
  const [chatLookupError, setChatLookupError] = useState<{
    scope: string;
    id: string;
    message: string;
  }>();
  const [chatLookupAttempt, setChatLookupAttempt] = useState(0);
  const restoredChat =
    restored?.scope === navigation.scope &&
    restored.chat.conversation_id === activeConversationId &&
    !archivedIds?.includes(restored.chat.conversation_id)
      ? restored.chat
      : undefined;
  useEffect(() => {
    if (
      !activeConversationId ||
      listedChat ||
      !conversationsQuery.data ||
      conversationsQuery.loading
    )
      return;
    let current = true;
    void Promise.resolve(conversationsQuery.get(activeConversationId))
      .then((item) => {
        if (!current || !item) return;
        setChatLookupError(undefined);
        if (isWorkspaceConversation(item)) {
          setRestored({ scope: navigation.scope, chat: item });
        } else {
          navigation.forget(
            { kind: 'conversation', id: activeConversationId },
            recent[0]?.conversation_id
          );
        }
      })
      .catch((cause: unknown) => {
        if (!current) return;
        if (cause instanceof Error && 'code' in cause && cause.code === 'NOT_FOUND') {
          navigation.forget(
            { kind: 'conversation', id: activeConversationId },
            recent[0]?.conversation_id
          );
        } else {
          setChatLookupError({
            scope: navigation.scope,
            id: activeConversationId,
            message: cause instanceof Error ? cause.message : 'Could not load chat details.',
          });
        }
      });
    return () => {
      current = false;
    };
  }, [
    activeConversationId,
    chatLookupAttempt,
    listedChat,
    conversationsQuery.data,
    conversationsQuery.get,
    conversationsQuery.loading,
    isWorkspaceConversation,
    navigation.forget,
    navigation.scope,
    recent,
  ]);
  const visibleConversations = useMemo(
    () => (restoredChat && !listedChat ? [...conversations, restoredChat] : conversations),
    [conversations, listedChat, restoredChat]
  );
  const activeConversationTitle = (listedChat ?? restoredChat)?.title ?? undefined;
  useEffect(() => {
    if (controller.assistantPrefill) navigation.initialize();
    else if (conversationsQuery.data) navigation.initialize(recent[0]?.conversation_id);
  }, [controller.assistantPrefill, conversationsQuery.data, navigation.initialize, recent]);
  useEffect(() => {
    if (activeConversationId && archivedIds?.includes(activeConversationId)) {
      navigation.forget(
        { kind: 'conversation', id: activeConversationId },
        recent[0]?.conversation_id
      );
    }
  }, [activeConversationId, archivedIds, navigation.forget, recent]);
  const schemaSettings = useAssistantSchemaSettings(
    candidate.projectId,
    candidate.id,
    schemaConversationId ?? activeConversationId,
    String(activity.view?.workspaceRevision ?? candidate.revision) + ':' + schemaCandidateEpoch
  );
  const hasSavedSchema = hasUnappliedSchemaEdit(
    savedSchema.candidate,
    candidate,
    activity.view?.currentSchema?.schemaHash
  );
  const schemaCandidateNotice = savedSchema.loading ? (
    <output className={composeStyles.savedSchemaNotice}>Checking saved Schema…</output>
  ) : savedSchema.error ? (
    <div className={composeStyles.savedSchemaNotice} role="alert">
      <strong>Saved Schema status unavailable</strong>
      <span>{savedSchema.error}</span>
      <button type="button" onClick={() => void savedSchema.refresh()}>
        Retry Schema status
      </button>
    </div>
  ) : hasSavedSchema ? (
    <section className={composeStyles.savedSchemaNotice} aria-label="Saved Schema candidate">
      <div>
        <strong>Schema candidate r{savedSchema.candidate!.revision}</strong>
        <span>Saved · not applied</span>
      </div>
      {rightView !== 'structure' || draftSubject !== 'schema' ? (
        <button
          type="button"
          onClick={() => {
            setActivitySelection(null);
            setRightView('structure');
            setSidePanel('chat');
            setDraftSubject('schema');
          }}
        >
          View Schema status
        </button>
      ) : null}
    </section>
  ) : null;
  const schemaCards = (
    schemaSettings.record?.cards ?? (schemaSettings.record ? [schemaSettings.record] : [])
  ).filter((card) => ['applied', 'generated'].includes(card.status));
  const selectedSchema =
    schemaSelection?.workspaceId === candidate.id
      ? schemaCards.find((card) => card.settingsId === schemaSelection.settingsId)
      : undefined;
  const inspectSchema = (record: { settingsId: string }) => {
    setActivitySelection(null);
    setSchemaSelection({ workspaceId: candidate.id, settingsId: record.settingsId });
    setSidePanel('history');
  };
  const sourceMaterialIds = controller.materialSources
    .filter((source) => source.included)
    .map((source) => source.materialId);
  const conversationRefreshKey = useChatStore((state) => state.refreshKey);
  const previousRefreshKeyRef = useRef(conversationRefreshKey);
  useEffect(() => {
    if (previousRefreshKeyRef.current === conversationRefreshKey) return;
    previousRefreshKeyRef.current = conversationRefreshKey;
    void conversationsQuery.refetch();
  }, [conversationRefreshKey, conversationsQuery.refetch]);
  const currentChatTitle = activeConversationTitle || 'Chat';
  const draftCards = useMemo(
    () =>
      activity.view
        ? composeDraftChangeCards(activity.view.netDiff, activity.view.base, activity.view.current)
        : [],
    [activity.view]
  );
  const contentChangeCount = activity.view
    ? draftCards.length
    : candidate.yopsDraft.operations.length;
  const countUnit = activity.view ? 'Content change' : 'Draft operation';
  const countLabel = `${contentChangeCount} ${countUnit}${contentChangeCount === 1 ? '' : 's'}`;
  const schemaLabel = hasSavedSchema
    ? `Schema candidate r${savedSchema.candidate!.revision}`
    : schemaSettings.record && schemaSettings.record.status !== 'cancelled'
      ? 'Schema proposal'
      : undefined;
  const unsavedLabel = staged.length ? `${staged.length} unsaved` : undefined;
  const draftDescription = [countLabel, schemaLabel, unsavedLabel, unappliedLabel, saveStatus]
    .filter(Boolean)
    .join(' · ');
  const openDraft = (view: DraftPage) => {
    if (!inspectorOpen) markInteraction('draft', 'click');
    if (!merged) setLayout('split');
    setMobileChats(false);
    setRightView(view);
    setChangeScope(staged.length ? undefined : 'all');
    setSidePanel('chat');
  };
  const returnToMessage = () => {
    const origin = chatOrigin.current;
    chatOrigin.current = null;
    requestAnimationFrame(() => {
      // The tool may outlive the original button (e.g. a preview becomes a receipt).
      let target = origin?.source;
      if (origin && !target?.isConnected) {
        const { replyId, workspaceReference } = origin.source.dataset;
        const controls = boardRef.current?.querySelectorAll<HTMLElement>(
          '[data-reply-id], [data-workspace-reference]'
        );
        target = Array.from(controls ?? []).find((element) =>
          replyId
            ? element.dataset.replyId === replyId
            : workspaceReference &&
              element.dataset.workspaceReference === workspaceReference &&
              element.closest<HTMLElement>('[data-chat-message]')?.dataset.chatMessage ===
                origin.messageId
        );
      }
      (target ?? draftButton.current)?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest' });
    });
  };
  const closeInspector = () => {
    setLayout('chat');
    returnToMessage();
  };
  const openAllChanges = () => {
    openDraft('changes');
    setChangeScope('all');
  };
  const openFromChat: OpenChatTarget = (target, source) => {
    chatOrigin.current = {
      source,
      messageId: source.closest<HTMLElement>('[data-chat-message]')?.dataset.chatMessage,
    };
    const inspect = (detail: ReplyTarget) => {
      setReply({ scope: navigation.scope, target: detail });
      if (!merged) setLayout('split');
      setMobileChats(false);
      setRightView('reply');
    };
    if (target.kind === 'changes') {
      if (nodeInput) contentNavigation.requestNavigation(openAllChanges);
      else openAllChanges();
      return;
    }
    if (target.kind === 'field') {
      const matches = draftStructureRows(workingCurrent).filter(
        (node) => node.path === target.path || authoringSemanticPath(node.path) === target.path
      );
      if (matches.length !== 1) {
        inspect({
          kind: 'unavailable',
          message:
            'The field ' +
            target.path +
            ' could not be located in this Draft. Check its path in Structure.',
        });
        return;
      }
      const locate = () => {
        setDraftSubject('content');
        setStructurePath(matches[0]!.path);
        openDraft('structure');
      };
      if (nodeInput) contentNavigation.requestNavigation(locate);
      else locate();
      return;
    }
    if (target.kind === 'review') {
      const view = activity.view;
      const fixed = view?.fixedReview ? reviewTarget(view, view.fixedReview) : undefined;
      const selected =
        target.snapshotId && target.snapshotId === pinnedReview?.snapshotId ? pinnedReview : fixed;
      if (target.snapshotId && target.snapshotId !== selected?.snapshotId) {
        inspect({ kind: 'snapshot', snapshotId: target.snapshotId });
        return;
      }
      contentNavigation.requestNavigation(() => {
        setPinnedReview(selected);
        openDraft('review');
      });
      return;
    }
    inspect(target);
  };
  useEffect(() => {
    if (!inspectorOpen) return;
    markInteraction('draft', 'mount');
  }, [inspectorOpen]);
  useEffect(() => {
    if (inspectorOpen && !activity.loading && !activity.error) markInteraction('draft', 'ready');
  }, [inspectorOpen, activity.loading, activity.error]);
  const showDraftStructure = inspectorOpen && !chatTabActive && rightView === 'structure';
  useEffect(() => {
    if (showDraftStructure) setInspectedStructure(true);
  }, [showDraftStructure]);
  const openChat = () => {
    setLayout(merged ? 'chat-tab' : 'chat');
    setSidePanel('chat');
    requestAnimationFrame(() =>
      boardRef.current
        ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Workspace instruction"]')
        ?.focus()
    );
  };
  const renderStructureDetails = (node: DraftStructureNode) => {
    if (activity.view?.current === undefined || workingCurrent === undefined) return null;
    const path = composeObjectPath(node.path, workingCurrent);
    // Unsaved edits belong to the working tree and must not borrow an older action's value.
    const savedValue = composeDraftValueAtPath(activity.view.current, path);
    if (
      savedValue === undefined ||
      (staged.length &&
        !composeValuesEqual(savedValue, composeDraftValueAtPath(workingCurrent, path)))
    )
      return null;
    let selection: ComposeActivitySelection | undefined;
    const items = [...(activity.operationItems ?? [])].sort(
      (a, b) => b.sequence - a.sequence || b.index - a.index
    );
    for (const item of items) {
      const field = item.fields.find((field) => field.path === path);
      if (field) {
        selection = operationFieldSelection(item, field, activity.actions, activity.cards);
        break;
      }
    }
    if (!selection) {
      const card = composeCardsAtPath(activity.view.netDiff, path)[0];
      if (!card) return null;
      selection = {
        operation: activityOperation(card),
        meta: { eventId: 'all', comparison: 'draft' },
      };
    }
    return (
      <ComposeNodeHistoryPanel
        key={node.path}
        activity={activity}
        selection={selection}
        workingCurrent={workingCurrent}
        onSubmit={stageManualOps}
        onEditingChange={setNodeInput}
        onOpenAction={openHistoryAction}
        onOpenStructure={setFieldDialog}
        onDiscuss={() => {
          controller.prefillAssistant(`修改 Content ${node.path}：`);
          openChat();
        }}
      />
    );
  };
  const changesBody = useRef<HTMLDivElement>(null);
  const showingDetails = Boolean(activitySelection || selectedSchema) && sidePanel === 'history';
  const showSelectedChat = () => {
    setLayout(merged ? 'chat-tab' : 'chat');
    setMobileChats(false);
    setSidePanel('chat');
    setSchemaConversationId(undefined);
  };
  const refreshSchema = async () => {
    await controller.refreshFromServer();
    await activity.loadLatest();
    setSchemaCandidateEpoch((value) => value + 1);
  };
  const refreshBinding = async (receipt: PreparedSchemaDraft) => {
    // Updating candidate.revision starts another activity read. Finish the
    // requested read first so that background refresh cannot cancel it.
    const latest = await activity.loadLatest();
    if (
      !latest ||
      latest.workspaceRevision < receipt.workspaceRevision ||
      (latest.workspaceRevision === receipt.workspaceRevision &&
        (latest.compositionRevision !== receipt.compositionRevision ||
          latest.basis.refHead !== receipt.refHead ||
          latest.currentSchema?.status !== 'bound'))
    )
      throw new Error(REVIEW_DRAFT_CHANGED);
    await controller.refreshFromServer(receipt.workspaceRevision);
    setSchemaCandidateEpoch((value) => value + 1);
  };
  const hasLocalContent = queue.dirty || dialogInput || nodeInput || structurePending;
  const requestNavigation: NavigationGuard = (navigate, afterSave) =>
    contentNavigation.requestNavigation(() => {
      setCommitSelection(null);
      navigate();
    }, afterSave);
  const previewBranchChanges = () => {
    if (!canCompareLocal || !activity.view) return requestNavigation(onReconcile);
    const local = {
      expected_revision: activity.view.compositionRevision,
      expected_ref_head: activity.view.basis.refHead,
      operations: staged.map((item) => item.operation),
      reason: stagedManualReason(staged),
    };
    setLocalComparison(local);
    void activity.prepareReconciliation(undefined, local);
  };
  const openRun = () => {
    if (entry !== 'preview') {
      setRightView('checks');
      return;
    }
    const source = new URLSearchParams(routeParams.toString());
    source.set('workspaceMode', 'review');
    source.set('reviewPane', toolRoute.pane);
    const snapshotId = controller.review?.reviewSnapshot?.snapshotId;
    requestNavigation(() =>
      router.push(
        checksHref(candidate.projectId, {
          recordId: snapshotId ? 'review:' + snapshotId : undefined,
          workspace: snapshotId ? undefined : candidate.id,
          returnTo: pathname + '?' + source,
        })
      )
    );
  };
  const yamlSources = candidate.sourceBundle.filter(
    (source): source is YamlMaterial =>
      Boolean(source.materialId) &&
      (source.format === 'yaml' || /\.ya?ml$/i.test(source.fileName ?? ''))
  );
  const previewVisible = inspectorOpen && rightView === 'preview' && !chatTabActive && !mobileChats;
  const selectedChange = rightView === 'changes' && !selectedSchema ? activitySelection : null;
  const selectedPath = splitStructure ? structurePath : selectedChange?.operation.path;
  const chat = (
    <main
      className={composeStyles.composeMain}
      hidden={layout === 'page' || layout === 'merged'}
      inert={
        layout === 'page' ||
        layout === 'merged' ||
        (compact && (mobileChats || (inspectorOpen && !chatTabActive)))
      }
    >
      <section className={composeStyles.chatPanel} aria-label="Workspace AI chat">
        <header className={composeStyles.discussionHeader} hidden={merged}>
          {(compact || draftCollapsed) && (
            <button
              type="button"
              aria-label="Show conversations"
              ref={mobileChatsButton}
              className={composeStyles.showChatsButton}
              onClick={() => toggleConversations(true)}
            >
              <PanelLeftOpen aria-hidden="true" />
            </button>
          )}
          <MessageSquare aria-hidden="true" />
          <h2 title={currentChatTitle}>{currentChatTitle}</h2>
          <div className={composeStyles.draftControls}>
            <button
              type="button"
              className={composeStyles.draftToggle}
              aria-label="Open Draft"
              aria-description={draftDescription}
              aria-expanded={inspectorOpen}
              ref={draftButton}
              onClick={() => openDraft('new')}
              title={draftDescription}
            >
              <PanelRightOpen aria-hidden="true" /> My Draft
              {candidate.targetBranch && (
                <span className={composeStyles.draftBranch} title={candidate.targetBranch}>
                  · {candidate.targetBranch}
                </span>
              )}
              {contentChangeCount > 0 ? (
                <span className={composeStyles.draftCount}>{contentChangeCount}</span>
              ) : null}
              {schemaLabel ? <small>{schemaLabel}</small> : null}
              {unsavedLabel ? <small>{unsavedLabel}</small> : null}
              <span
                className={composeStyles.saveState}
                aria-live="polite"
                aria-atomic="true"
                data-warning={Boolean(
                  queue.error || queue.offline || refreshError || needsComparison
                )}
                data-saved={saveStatus === 'Saved'}
              >
                {[unappliedLabel, saveStatus].filter(Boolean).join(' · ')}
              </span>
            </button>
            <WorkspaceDraftDetails candidate={candidate} pathname={pathname} />
          </div>
        </header>
        {!listedChat &&
        chatLookupError?.scope === navigation.scope &&
        chatLookupError.id === activeConversationId ? (
          <div role="alert" className={composeStyles.savedSchemaNotice}>
            <span>{chatLookupError.message}</span>
            <button
              type="button"
              onClick={() => {
                setChatLookupError(undefined);
                setChatLookupAttempt((attempt) => attempt + 1);
              }}
            >
              Retry chat details
            </button>
          </div>
        ) : null}
        <ComposeAuthoringAssistant
          key={JSON.stringify([navigation.scope, activeConversationId, navigation.draftKey])}
          draftPreparation={
            !activity.view
              ? {
                  start: () => {
                    if (!activity.enabled) void authoringBootstrap.start();
                    else if (!activity.loading) activity.refresh();
                  },
                  busy: authoringBootstrap.busy || activity.loading,
                  error: authoringBootstrap.error ?? activity.error,
                  importing: authoringBootstrap.importSnapshot !== undefined,
                  cancel: () => {
                    setFieldDialog(null);
                    authoringBootstrap.cancel();
                  },
                }
              : undefined
          }
          allowProposal={
            !hasLocalContent &&
            (!activity.newActivity ||
              activity.newActivity.workspaceRevision === chatRevision.revision) &&
            !activity.awaitingPublishRefresh &&
            !activity.error
          }
          context={{
            workspaceId: candidate.id,
            workspaceRevision: chatRevision.revision,
            onChatRevision: chatRevision.acknowledge,
            sourceMaterialIds,
            selectedActionId: selectedChange?.meta.actionId,
            selectedNodeId: selectedChange?.operation.id,
            selectedPath,
          }}
          conversationId={activeConversationId}
          title={activeConversationTitle}
          draftKey={navigation.draftKey}
          folder={navigation.folder}
          onDraftEdit={navigation.selected ? undefined : navigation.initialize}
          onConversationCreated={(id) => {
            if (navigation.draftKey) navigation.bindDraft(navigation.draftKey, id);
            void conversationsQuery.refetch();
            activity.refresh(true);
          }}
          onConversationChange={() => {
            if (activeConversationId)
              navigation.forget(
                { kind: 'conversation', id: activeConversationId },
                recent.find((item) => item.conversation_id !== activeConversationId)
                  ?.conversation_id
              );
            setSchemaConversationId(undefined);
          }}
          onPublishCandidate={activity.publishCandidate}
          onPreviewCandidate={activity.previewCandidate}
          pendingCandidates={activity.view?.pendingCandidates}
          schemaReceipt={
            schemaSettings.record && schemaSettings.record.status !== 'cancelled'
              ? {
                  settingsIds: (schemaSettings.record.cards ?? [schemaSettings.record]).map(
                    (card) => card.settingsId
                  ),
                  open: () => openDraft('changes'),
                }
              : undefined
          }
          onOpenTurn={openFromChat}
          activityActions={activity.actions}
          activityCards={activity.cards}
          projectId={candidate.projectId}
          onSchemaCandidateChange={(id) => {
            if (id) setSchemaConversationId(id);
            setSchemaCandidateEpoch((value) => value + 1);
          }}
          prefill={controller.assistantPrefill}
          onPrefillApplied={controller.clearAssistantPrefill}
          proposalBlockedHint={
            staged.length
              ? UNGROUPED_MANUAL_HINT
              : hasLocalContent
                ? 'Finish editing before asking for a Draft change.'
                : 'Refresh the saved Draft before asking for changes.'
          }
          sourcesControl={<WorkspaceSourcesMenu candidate={candidate} controller={controller} />}
          contextLabel={
            activity.view
              ? `Content r${activity.compositionRevision ?? '—'} · Workspace r${chatRevision.revision}`
              : undefined
          }
        />
      </section>
    </main>
  );

  if (localComparison && activity.view) {
    return (
      <BranchComparison
        activity={activity}
        local={localComparison}
        onBack={() => {
          activity.closeComparison();
          setLocalComparison(undefined);
        }}
        onSynced={() => {
          queue.discard();
          setLocalComparison(undefined);
          void refreshWorkspace();
        }}
      />
    );
  }
  return (
    <>
      <WorkspaceHeader
        candidate={candidate}
        branchOptions={branchOptions}
        onBranchChange={onBranchChange}
        onCreateBranch={onCreateBranch}
        requestNavigation={requestNavigation}
        reviewAction={
          <ComposeReviewAction
            controller={controller}
            chatRevision={chatRevision.revision}
            activity={activity}
            savedSchema={savedSchema}
            requestNavigation={requestNavigation}
            onSnapshot={onSnapshot}
            openReviewId={visibleReview ? pinnedReview?.snapshotId : undefined}
            previewVisible={previewVisible}
            inspectDraft={() => openDraft('preview')}
          />
        }
      />
      {syncRequired ? (
        <Alert
          label="Workspace synchronization"
          layout="banner"
          tone="warning"
          title={
            activity.reconciliationPreview?.conflicts.length
              ? 'Branch changes overlap with your Draft'
              : 'The branch has new commits'
          }
          actions={
            <Button
              size="sm"
              variant="outline"
              disabled={activity.reconciling}
              onClick={previewBranchChanges}
            >
              {activity.reconciliationPreview ? 'Review branch changes' : 'Preview branch changes'}
            </Button>
          }
        >
          <p>
            Preview Base, your Draft and the latest branch on a separate comparison page. Nothing is
            changed automatically.
          </p>
          {activity.reconciliationError ? <p role="alert">{activity.reconciliationError}</p> : null}
        </Alert>
      ) : null}

      <div
        ref={boardRef}
        style={
          {
            '--draft-width': `${draftWidth}px`,
            '--discussion-width': `${discussionWidth}px`,
          } as CSSProperties
        }
        data-details-open={showingDetails || undefined}
        data-inspector-open={inspectorOpen || undefined}
        data-tool-page={layout === 'page' || merged || undefined}
        data-mobile-chats={mobileChats || undefined}
        data-resizing={resizing || undefined}
        data-draft-collapsed={draftCollapsed || undefined}
        className={composeStyles.composeBoard}
      >
        <ComposeFeedback controller={controller} publishError={structureError} />

        {/* biome-ignore lint/a11y/useSemanticElements: This is an interactive window splitter, not a thematic break. */}
        <div
          role="separator"
          hidden={layout !== 'split'}
          aria-label="Resize discussion panel"
          aria-orientation="vertical"
          aria-valuemin={320}
          aria-valuemax={maxDiscussionWidth}
          aria-valuenow={discussionWidth}
          tabIndex={0}
          className={composeStyles.discussionResize}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            const sidebar = boardRef.current?.querySelector('[data-compose-rail]');
            dragOrigin.current = {
              x: event.clientX,
              width: sidebar?.getBoundingClientRect().width || discussionWidth,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
            setResizing(true);
          }}
          onPointerMove={(event) => {
            const origin = dragOrigin.current;
            if (!origin) return;
            const width = origin.width + origin.x - event.clientX;
            resizeDiscussion(width);
            if (width <= maxDiscussionWidth) return;
            // Project the chat midpoint at the limit even if a fast drag skips over it.
            const board = boardRef.current;
            if (!board) return;
            const midpoint = (railWidth + boardWidth - maxDiscussionWidth) / 2;
            if (event.clientX - board.getBoundingClientRect().left + board.scrollLeft >= midpoint)
              return;
            dragOrigin.current = null;
            setResizing(false);
            setLayout('merged');
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerUp={(event) => {
            dragOrigin.current = null;
            setResizing(false);
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onLostPointerCapture={() => {
            dragOrigin.current = null;
            setResizing(false);
          }}
          onPointerCancel={() => {
            dragOrigin.current = null;
            setResizing(false);
          }}
          title="Drag to resize · double-click to restore balanced width"
          onDoubleClick={() => resizeDiscussion(null)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              resizeDiscussion(discussionWidth + (event.key === 'ArrowLeft' ? 20 : -20));
            }
          }}
        />
        {draftCollapsed ? null : (
          // biome-ignore lint/a11y/useSemanticElements: This is an interactive window splitter, not a thematic break.
          <div
            role="separator"
            aria-label="Resize conversation panel"
            aria-orientation="vertical"
            aria-valuemin={180}
            aria-valuemax={560}
            aria-valuenow={draftWidth}
            tabIndex={0}
            className={`${composeStyles.discussionResize} ${composeStyles.draftResize}`}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              const sidebar = boardRef.current?.querySelector(
                '[aria-label="Workspace conversations"]'
              );
              draftDragOrigin.current = {
                x: event.clientX,
                width: sidebar?.getBoundingClientRect().width || draftWidth,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
              setResizing(true);
            }}
            onPointerMove={(event) => {
              if (draftDragOrigin.current)
                resizeDraft(
                  draftDragOrigin.current.width + event.clientX - draftDragOrigin.current.x
                );
            }}
            onPointerUp={(event) => {
              draftDragOrigin.current = null;
              setResizing(false);
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onLostPointerCapture={() => {
              draftDragOrigin.current = null;
              setResizing(false);
            }}
            onPointerCancel={() => {
              draftDragOrigin.current = null;
              setResizing(false);
            }}
            title="Drag to resize · double-click to restore balanced width"
            onDoubleClick={() => resizeDraft(null)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                resizeDraft(draftWidth + (event.key === 'ArrowRight' ? 20 : -20));
              } else if (event.key === 'Home' || event.key === 'End') {
                event.preventDefault();
                resizeDraft(event.key === 'Home' ? 180 : 560);
              }
            }}
          />
        )}
        <aside
          aria-label="Workspace conversations"
          className={composeStyles.currentDraftSidebar}
          inert={compact && !mobileChats}
        >
          {draftCollapsed && !compact && (
            <button
              type="button"
              aria-label="Expand conversation panel"
              ref={expandChatsButton}
              title="Expand conversations"
              className={composeStyles.currentDraftRail}
              onClick={() => toggleConversations(true)}
            >
              <PanelLeftOpen aria-hidden="true" />
              <MessageSquare aria-hidden="true" />
              <span>Chats</span>
            </button>
          )}
          <WorkspaceConversationSidebar
            key={navigation.scope}
            hidden={compact ? !mobileChats : draftCollapsed}
            collapseButton={collapseChatsButton}
            candidate={candidate}
            conversationsQuery={conversationsQuery}
            conversations={visibleConversations}
            navigation={navigation}
            onCollapse={() => toggleConversations(false)}
            onSelect={showSelectedChat}
            onDeleted={chatRevision.acknowledge}
          />
        </aside>
        <WorkspaceDraftToolPanel
          candidate={candidate}
          draftSearch={{
            content: draftCards,
            schema: schemaCards,
            onContent: (card) => {
              setChangeScope('all');
              selectActivity({
                operation: activityOperation(card),
                meta: { eventId: 'all', comparison: 'draft' },
              });
            },
            onSchema: (record) => {
              setRightView('changes');
              inspectSchema(record);
            },
          }}
          active={rightView}
          opened={openTools}
          visible={inspectorOpen && !mobileChats}
          hasYamlSource={yamlSources.length > 0}
          onEditDraft={() => {
            setFocusSchemaPath(undefined);
            openStructure(draftSubject === 'schema' ? 'schema' : 'structure');
          }}
          onResetContent={
            !syncRequired && activity.actions.length
              ? () => {
                  setContentResetOpen(true);
                  if (!hasLocalContent) void activity.prepareReconciliation('reset_content');
                }
              : undefined
          }
          details={showingDetails && rightView === 'changes'}
          onSelect={(tool) => {
            if (tool === 'preview' && rightView !== 'preview') markInteraction('review', 'click');
            if (tool === 'review' && !openTools.includes('review')) {
              contentNavigation.requestNavigation(
                () => setRightView('review'),
                () => openDraft('preview')
              );
            } else setRightView(tool);
          }}
          onCloseTab={closeTool}
          onClose={closeInspector}
          expanded={layout === 'page' || merged}
          onToggleExpand={
            compact ? undefined : () => setLayout(layout === 'split' ? 'page' : 'split')
          }
          mergedChat={
            merged
              ? {
                  title: currentChatTitle,
                  selected: chatTabActive,
                  onSelect: () => {
                    setLayout('chat-tab');
                    if (chatOrigin.current) returnToMessage();
                  },
                }
              : undefined
          }
          chat={chat}
        >
          {reply && openTools.includes('reply') && (
            <WorkspaceReplyTool
              key={JSON.stringify([
                navigation.scope,
                reply.kind,
                reply.kind === 'turn'
                  ? (reply.actionId ?? reply.operationId)
                  : reply.kind === 'candidate'
                    ? reply.transitionId
                    : reply.kind === 'snapshot'
                      ? reply.snapshotId
                      : reply.message,
              ])}
              target={reply}
              projectId={candidate.projectId}
              workspaceId={candidate.id}
              currentRevision={activity.compositionRevision}
              hidden={rightView !== 'reply'}
              onAll={() =>
                nodeInput ? contentNavigation.requestNavigation(openAllChanges) : openAllChanges()
              }
              onReturn={() => {
                setLayout(merged ? 'chat-tab' : 'chat');
                returnToMessage();
              }}
            />
          )}
          {openTools.includes('review') && (
            <WorkspaceReviewTool
              hidden={rightView !== 'review'}
              pinned={pinnedReview}
              onPin={reviewHistory ? onSnapshot : setPinnedReview}
              onEdit={() => openDraft('changes')}
              onLocate={(path) => {
                const nodes = draftStructureRows(workingCurrent);
                let nearest = path;
                let target: DraftStructureNode | undefined;
                while (nearest && !target) {
                  target = nodes.find(
                    (node) => node.path === nearest || authoringSemanticPath(node.path) === nearest
                  );
                  nearest = nearest.includes('/') ? nearest.slice(0, nearest.lastIndexOf('/')) : '';
                }
                setDraftSubject('content');
                setStructurePath(target?.path);
                openDraft('structure');
              }}
              activity={activity}
              controller={controller}
              savedSchema={savedSchema}
              dirty={hasLocalContent}
            />
          )}
          {openTools.includes('share') && (
            <WorkspaceShareCard
              key={shareCommit ?? 'base'}
              projectId={candidate.projectId}
              branch={candidate.targetBranch}
              historyDigest={shareCommit}
              baseDigest={
                activity.enabled ? activity.view?.basis.refHead : candidate.baseCommitHash
              }
              loading={activity.loading}
              error={activity.error}
              hidden={rightView !== 'share'}
              onHistory={() => {
                setCommitSelection(null);
                setRightView('history');
              }}
              onRetry={() => activity.refresh()}
            />
          )}
          {sourceOpened && (
            <WorkspaceToolFrame
              title="Source configuration"
              identity={candidate.targetBranch}
              hidden={rightView !== 'source'}
            >
              <WorkspaceSourceTools
                controller={controller}
                yamlSources={yamlSources}
                rolesReadOnly={authoringBootstrap.active}
              />
            </WorkspaceToolFrame>
          )}
          {openTools.includes('delivery') && (
            <WorkspaceToolFrame
              title="Delivery"
              identity="Committed State"
              hidden={rightView !== 'delivery'}
              headerActions={
                deliveryOrigin ? (
                  <Button
                    variant="canvas-outline"
                    size="sm"
                    onClick={() => {
                      if (deliveryOrigin === 'preview') toolRoute.replace('preview', 'changes');
                      else requestNavigation(() => router.push(deliveryOrigin));
                    }}
                  >
                    <ArrowLeft aria-hidden="true" />
                    {deliveryOrigin === 'preview'
                      ? 'Back to Draft preview'
                      : 'Back to Review snapshot'}
                  </Button>
                ) : undefined
              }
            >
              <div className="p-3">
                <OutputTargetsTab candidate={candidate} />
              </div>
            </WorkspaceToolFrame>
          )}
          {openTools.includes('preview') && (
            <div className={composeStyles.draftPreview} hidden={rightView !== 'preview'}>
              <WorkspaceDraftPreview
                onSnapshot={onSnapshot}
                activity={activity}
                compareScenarioId=""
                controller={controller}
                pane={toolRoute.pane}
                savedSchema={savedSchema}
                setPane={(pane) => (pane === 'checks' ? openRun() : toolRoute.choosePane(pane))}
                onReturnToChat={openChat}
                requestNavigation={contentNavigation.requestNavigation}
                hasLocalContent={hasLocalContent}
              />
            </div>
          )}
          <div className={composeStyles.structurePanel} hidden={rightView !== 'structure'}>
            {showDraftStructure || inspectedStructure ? (
              <WorkspaceCurrentDraft
                key={candidate.id}
                candidate={candidate}
                current={activity.awaitingPublishRefresh ? undefined : workingCurrent}
                revision={
                  activity.awaitingPublishRefresh ? undefined : activity.compositionRevision
                }
                loading={activity.loading}
                awaitingRefresh={activity.awaitingPublishRefresh}
                refreshFeedback={
                  showDraftStructure && draftSubject === 'content' ? refreshFeedback : null
                }
                error={workingCopy.error ?? (contentRefreshError ? null : activity.error)}
                enabled={activity.enabled}
                stagedCount={staged.length}
                contentSelection={{ path: structurePath, onChange: setStructurePath }}
                renderContentDetails={renderStructureDetails}
                authoring={activity.view}
                subject={draftSubject}
                visible={showDraftStructure}
                savedSchema={savedSchema}
                schemaCandidateNotice={schemaCandidateNotice}
                onSubjectChange={chooseDraftSubject}
                schemaControl={
                  showDraftStructure && draftSubject === 'schema' ? (
                    <WorkspaceSchemaSelect
                      candidate={candidate}
                      controller={controller}
                      key={JSON.stringify([candidate.projectId, candidate.id])}
                      activity={activity}
                      onPrepared={refreshBinding}
                      requestNavigation={contentNavigation.requestNavigation}
                    />
                  ) : undefined
                }
                onEdit={(subject, path) => {
                  setFocusSchemaPath(path);
                  void openStructure(subject === 'schema' ? 'schema' : 'structure');
                }}
                onDiscuss={(subject, path) => {
                  controller.prefillAssistant(
                    `修改 ${subject === 'schema' ? 'Schema 定义' : 'Content'} ${path}：`
                  );
                  openChat();
                }}
              />
            ) : null}
          </div>
          {openTools.includes('changes') && showingDetails ? (
            <section
              className={composeStyles.changeDetailsPanel}
              hidden={rightView !== 'changes'}
              aria-label="Selected change details"
            >
              <header className={composeStyles.discussionHeader}>
                <Layers aria-hidden="true" />
                <h2>Details</h2>
                <button
                  type="button"
                  aria-label="Back to changes"
                  onClick={() => {
                    setSidePanel('chat');
                    requestAnimationFrame(() =>
                      changesBody.current
                        ?.querySelector<HTMLElement>('button[aria-pressed="true"]')
                        ?.focus({ preventScroll: true })
                    );
                  }}
                >
                  <ArrowLeft aria-hidden="true" />
                </button>
              </header>
              {selectedSchema ? (
                <AssistantSchemaSettingsDetails
                  key={candidate.id + ':' + selectedSchema.settingsId}
                  record={selectedSchema}
                  projectId={candidate.projectId}
                  workspaceId={candidate.id}
                  onEdit={() => {
                    const settings = selectedSchema.settings;
                    setFocusSchemaPath(
                      [
                        settings.targetNodePath ?? settings.nodePath,
                        settings.newName ?? settings.name,
                      ]
                        .filter(Boolean)
                        .join('/')
                    );
                    void openStructure('schema');
                  }}
                  onDiscuss={() => {
                    const settings = selectedSchema.settings;
                    const path = [
                      settings.targetNodePath ?? settings.nodePath,
                      settings.newName ?? settings.name,
                    ]
                      .filter(Boolean)
                      .join('/');
                    setActivitySelection(null);
                    controller.prefillAssistant(`修改 Schema 结构 ${path}：`);
                    openChat();
                  }}
                />
              ) : (
                <ComposeNodeHistoryPanel
                  activity={activity}
                  selection={activitySelection}
                  onOpenAction={openHistoryAction}
                  onDiscuss={openChat}
                  onOpenStructure={setFieldDialog}
                  onSubmit={stageManualOps}
                  onEditingChange={setNodeInput}
                  workingCurrent={workingCurrent}
                />
              )}
            </section>
          ) : null}
          {rightView === 'history' ? (
            historicalCommit ? (
              historicalInspection ? (
                <section
                  className={composeStyles.changeDetailsPanel}
                  aria-label="Committed change details"
                >
                  <header className={composeStyles.discussionHeader}>
                    <button
                      type="button"
                      aria-label="Back to committed changes"
                      onClick={() => setCommitInspection(null)}
                    >
                      <ArrowLeft aria-hidden="true" />
                    </button>
                    <h2>Commit details</h2>
                  </header>
                  <WorkspaceCommitChangeDetails inspection={historicalInspection} />
                </section>
              ) : (
                <WorkspaceCommitHistoryPanel
                  key={`${commitScope}:${historicalCommit.hash}`}
                  projectId={candidate.projectId}
                  commit={historicalCommit}
                  onShare={() => {
                    setShareCommit(historicalCommit.hash);
                    setRightView('share');
                  }}
                  onReturn={() => setCommitSelection(null)}
                  onInspect={(value) => setCommitInspection({ scope: commitScope, value })}
                />
              )
            ) : (
              <WorkspaceCommitGraph
                key={`graph:${candidate.id}`}
                projectId={candidate.projectId}
                branch={candidate.targetBranch}
                refreshKey={candidate.baseCommitHash ?? undefined}
                onSelectCommit={(commit) => {
                  if (commit.project_id === candidate.projectId) {
                    setCommitInspection(null);
                    setCommitSelection({ scope: commitScope, commit });
                  }
                }}
              />
            )
          ) : null}
          {openTools.includes('changes') ? (
            <div
              ref={changesBody}
              className={composeStyles.changesBody}
              hidden={showingDetails || rightView !== 'changes'}
            >
              <ChangesToolbar
                countUnit={countUnit}
                proposedChangeCount={
                  activity.view
                    ? changeScope === 'all'
                      ? contentChangeCount
                      : groupComposeActivity(activity.actions).reduce(
                          (count, event) => count + composeEventCards(event, activity.cards).length,
                          0
                        ) + stagedObjectGroups(staged, publishedCurrent).length
                    : candidate.yopsDraft.operations.length
                }
                changeScope={changeScope}
                onChangeScope={chooseChangeScope}
              />
              {schemaCandidateNotice}
              {schemaSettings.error && !schemaSettings.record ? (
                <p role="alert">{schemaSettings.error}</p>
              ) : null}
              {workingCopy.error ? <p role="alert">{workingCopy.error}</p> : null}
              {refreshFeedback}
              {!queue.dirty &&
              activity.notice &&
              !activity.awaitingPublishRefresh &&
              !workspaceRefreshError ? (
                <output className={composeStyles.newActivity}>{activity.notice}</output>
              ) : null}
              <ProposedDraftPanel
                activity={activity}
                activitySelection={activitySelection}
                schemaSelected={Boolean(showingDetails && selectedSchema)}
                onActivitySelect={selectActivity}
                candidate={candidate}
                changeFilter="all"
                changeScope={changeScope}
                staging={stagingControls}
                schemaEvent={
                  schemaSettings.record
                    ? {
                        id:
                          schemaSettings.record.cards?.[0]?.settingsId ??
                          schemaSettings.record.settingsId,
                        timestamp:
                          schemaSettings.record.cards?.[0]?.createdAt ??
                          schemaSettings.record.createdAt ??
                          candidate.updatedAt,
                        content: (
                          <AssistantSchemaSettingsTimeline
                            projectId={candidate.projectId}
                            workspaceId={candidate.id}
                            state={schemaSettings}
                            selectedId={showingDetails ? selectedSchema?.settingsId : undefined}
                            onInspect={inspectSchema}
                            disabled={queue.dirty}
                            onChanged={() => {
                              setSchemaCandidateEpoch((value) => value + 1);
                              activity.refresh();
                            }}
                          />
                        ),
                      }
                    : undefined
                }
              />
            </div>
          ) : null}
        </WorkspaceDraftToolPanel>
        {contentNavigation.dialog}
        <Dialog
          open={contentResetOpen}
          onOpenChange={(open) => {
            if (!activity.reconciliationDeciding) setContentResetOpen(open);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reset Draft Content?</DialogTitle>
              <DialogDescription>
                Restore Content to the Draft Base. Sources, the Schema draft, and recorded Reviews
                are kept.
              </DialogDescription>
            </DialogHeader>
            {hasLocalContent ? (
              <output>Save or discard local Content edits before resetting.</output>
            ) : activity.reconciling ? (
              <output>Preparing Content reset…</output>
            ) : activity.reconciliationError ? (
              <p role="alert">{activity.reconciliationError}</p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={activity.reconciliationDeciding}
                onClick={() => setContentResetOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={
                  hasLocalContent ||
                  activity.reconciling ||
                  activity.reconciliationDeciding ||
                  !activity.reconciliationPreview
                }
                onClick={() => {
                  void activity.decideReconciliation('reset_content').then((reset) => {
                    if (!reset) return;
                    setActivitySelection(null);
                    setContentResetOpen(false);
                  });
                }}
              >
                {activity.reconciliationDeciding ? 'Resetting…' : 'Reset Content'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {fieldDialog && activity.enabled ? (
          <ComposeFieldDialog
            key={candidate.id}
            activity={activity}
            title={candidate.title}
            initialView={fieldDialog === 'yaml' ? 'yaml' : undefined}
            candidate={candidate}
            focusSchemaPath={focusSchemaPath}
            initialSubject={fieldDialog === 'schema' ? 'schema' : 'content'}
            onSubjectChange={chooseDraftSubject}
            schemaBlocked={
              queue.dirty ? 'Wait for Content changes to save before saving Schema.' : undefined
            }
            unsavedContent={
              queue.dirty ? 'Wait for your other changes to save before adding files.' : undefined
            }
            onSchemaChanged={refreshSchema}
            current={workingCurrent}
            workingCopyError={workingCopy.error}
            onContentInputChange={setDialogInput}
            saveStatus={saveStatus}
            error={structureError}
            pending={!activity.view}
            onSubmit={stageManualOps}
            onClose={() => setFieldDialog(null)}
            onDiscuss={() => {
              setFieldDialog(null);
              controller.prefillAssistant(
                draftSubject === 'schema' ? '修改 Schema：' : '修改 Content：'
              );
              openChat();
            }}
          />
        ) : null}
      </div>
    </>
  );
}

interface WorkspaceConversationFolder {
  id: string;
  name: string;
  pinned?: boolean;
}

type WorkspaceFolderDialog =
  | { mode: 'create' }
  | { mode: 'rename'; folder: WorkspaceConversationFolder };

const NEW_WORKSPACE_CONVERSATION_TITLE = 'New conversation';

function conversationMetadataValue(conversation: Conversation, key: string): string | undefined {
  const value = conversation.metadata?.[key];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function WorkspaceChatDraftRow({
  projectId,
  workspaceId,
  draftKey,
  selected,
  onSelect,
  onDiscard,
}: {
  projectId: string;
  workspaceId: string;
  draftKey: string;
  selected: boolean;
  onSelect: () => void;
  onDiscard: () => void;
}) {
  const summary = useWorkspaceChatDraftSummary(projectId, workspaceId, draftKey);
  const title = summary.title || NEW_WORKSPACE_CONVERSATION_TITLE;
  return (
    <div className={composeStyles.conversationRow}>
      <button
        type="button"
        title={title}
        aria-current={selected ? 'page' : undefined}
        onClick={onSelect}
      >
        <SquarePen aria-hidden="true" />
        <span>{title}</span>
      </button>
      <button
        type="button"
        aria-label={`Discard draft ${title}`}
        disabled={summary.sending}
        onClick={() => {
          if (window.confirm('Discard this unsent chat draft?')) onDiscard();
        }}
      >
        <Trash2 aria-hidden="true" />
      </button>
    </div>
  );
}

function WorkspaceConversationSidebar({
  collapseButton,
  hidden,
  conversationsQuery,
  conversations: pageConversations,
  navigation,
  candidate,
  onCollapse,
  onSelect,
  onDeleted,
}: {
  collapseButton: RefObject<HTMLButtonElement | null>;
  hidden: boolean;
  conversationsQuery: ReturnType<typeof useWorkspaceConversations>;
  conversations: Conversation[];
  navigation: ReturnType<typeof useWorkspaceChatNavigation>;
  candidate: WorkspaceCandidate;
  onCollapse: () => void;
  onSelect: () => void;
  onDeleted: ReturnType<typeof useWorkspaceChatRevision>['acknowledge'];
}) {
  const activeConversationId =
    navigation.selected?.kind === 'conversation' ? navigation.selected.id : undefined;
  const storageKey = `t3x-workspace-chat-folders:${candidate.projectId}:${candidate.id}`;
  const [folders, setFolders] = useState<WorkspaceConversationFolder[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(stored)
        ? stored
            .filter(
              (item): item is WorkspaceConversationFolder =>
                Boolean(item) && typeof item.id === 'string' && typeof item.name === 'string'
            )
            .map((item) => ({ ...item, pinned: item.pinned === true }))
        : [];
    } catch {
      return [];
    }
  });
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [folderDialog, setFolderDialog] = useState<WorkspaceFolderDialog | null>(null);
  const [folderName, setFolderName] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderDialogError, setFolderDialogError] = useState<string | null>(null);
  const [folderToRemove, setFolderToRemove] = useState<WorkspaceConversationFolder | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [olderChats, setOlderChats] = useState<Conversation[]>([]);
  const conversations = useMemo(() => {
    const ids = new Set(pageConversations.map((chat) => chat.conversation_id));
    return [
      ...pageConversations,
      ...olderChats.filter(
        (item) =>
          !ids.has(item.conversation_id) &&
          conversationsQuery.workspaceChatIds?.includes(item.conversation_id) !== false
      ),
    ].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [pageConversations, olderChats, conversationsQuery.workspaceChatIds]);
  const archived = conversations.filter((item) =>
    conversationsQuery.archivedIds?.includes(item.conversation_id)
  );
  const recent = conversations.filter(
    (item) => !conversationsQuery.archivedIds?.includes(item.conversation_id)
  );
  useEffect(() => {
    if (hidden || !archivedOpen || !conversationsQuery.archivedIds?.length) return;
    const listed = new Set(conversations.map((chat) => chat.conversation_id));
    const missing = conversationsQuery.archivedIds.filter((id) => !listed.has(id));
    if (!missing.length) return;
    let current = true;
    void Promise.allSettled(missing.map((id) => conversationsQuery.get(id))).then((results) => {
      if (!current) return;
      const found = results.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []));
      if (found.length) setOlderChats((previous) => [...previous, ...found]);
      const failure = results.find((item) => item.status === 'rejected');
      if (failure)
        setError(
          failure.reason instanceof Error
            ? failure.reason.message
            : 'Could not load archived chats.'
        );
    });
    return () => {
      current = false;
    };
  }, [hidden, archivedOpen, conversations, conversationsQuery.archivedIds, conversationsQuery.get]);
  const [error, setError] = useState<string | null>(null);
  const removedFolderIdsRef = useRef(new Set<string>());
  const latestRecent = useRef(recent);
  latestRecent.current = recent;
  const orderedFolders = useMemo(
    () =>
      [...folders].sort(
        (left, right) => Number(Boolean(right.pinned)) - Number(Boolean(left.pinned))
      ),
    [folders]
  );

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(folders));
    } catch {
      /* Folder organization remains available for the current session. */
    }
  }, [folders, storageKey]);
  useEffect(() => {
    const known = new Set(folders.map((folder) => folder.id));
    const inferred = conversations.flatMap((conversation) => {
      const id = conversationMetadataValue(conversation, 'workspace_folder_id');
      if (!id || known.has(id) || removedFolderIdsRef.current.has(id)) return [];
      known.add(id);
      return [
        {
          id,
          name: conversationMetadataValue(conversation, 'workspace_folder_name') ?? 'Folder',
        },
      ];
    });
    if (inferred.length) setFolders((current) => [...current, ...inferred]);
  }, [conversations, folders]);

  const createFolder = () => {
    setFolderName('');
    setFolderDialogError(null);
    setFolderDialog({ mode: 'create' });
  };
  const editFolder = (folder: WorkspaceConversationFolder) => {
    setFolderName(folder.name);
    setFolderDialogError(null);
    setFolderDialog({ mode: 'rename', folder });
  };
  const submitFolder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = folderName.trim();
    if (!name || !folderDialog) return;
    if (folderDialog.mode === 'create') {
      setFolders((current) => [...current, { id: `folder:${crypto.randomUUID()}`, name }]);
      setFolderName('');
      setFolderDialog(null);
      return;
    }
    const folder = folderDialog.folder;
    if (name === folder.name) {
      setFolderName('');
      setFolderDialog(null);
      return;
    }
    setFolderBusy(true);
    setFolderDialogError(null);
    try {
      await Promise.all(
        conversations
          .filter(
            (conversation) =>
              conversationMetadataValue(conversation, 'workspace_folder_id') === folder.id
          )
          .map((conversation) =>
            conversationsQuery.update(conversation.conversation_id, {
              metadata: {
                ...(conversation.metadata ?? {}),
                workspace_id: candidate.id,
                workspace_folder_id: folder.id,
                workspace_folder_name: name,
              },
            })
          )
      );
      navigation.changeFolder(folder.id, { id: folder.id, name });
      setFolders((current) =>
        current.map((item) => (item.id === folder.id ? { ...item, name } : item))
      );
      setFolderName('');
      setFolderDialog(null);
    } catch (cause) {
      setFolderDialogError(cause instanceof Error ? cause.message : 'Could not rename the folder.');
    } finally {
      setFolderBusy(false);
    }
  };
  const toggleFolderPinned = (folder: WorkspaceConversationFolder) => {
    setFolders((current) =>
      current.map((item) => (item.id === folder.id ? { ...item, pinned: !item.pinned } : item))
    );
  };
  const removeFolder = async () => {
    if (!folderToRemove || folderBusy) return;
    const folder = folderToRemove;
    setFolderBusy(true);
    setFolderDialogError(null);
    removedFolderIdsRef.current.add(folder.id);
    try {
      await Promise.all(
        conversations
          .filter(
            (conversation) =>
              conversationMetadataValue(conversation, 'workspace_folder_id') === folder.id
          )
          .map((conversation) => {
            const metadata: Record<string, unknown> = {
              ...(conversation.metadata ?? {}),
              workspace_id: candidate.id,
            };
            delete metadata.workspace_folder_id;
            delete metadata.workspace_folder_name;
            return conversationsQuery.update(conversation.conversation_id, { metadata });
          })
      );
      navigation.changeFolder(folder.id);
      setFolders((current) => current.filter((item) => item.id !== folder.id));
      setCollapsedFolders((current) => {
        const next = new Set(current);
        next.delete(folder.id);
        return next;
      });
      setFolderToRemove(null);
    } catch (cause) {
      removedFolderIdsRef.current.delete(folder.id);
      setFolderDialogError(cause instanceof Error ? cause.message : 'Could not remove the folder.');
    } finally {
      setFolderBusy(false);
    }
  };
  const createChat = (folder?: WorkspaceConversationFolder) => {
    navigation.openDraft(folder);
    onSelect();
  };
  const selectConversation = (id: string) => {
    navigation.select({ kind: 'conversation', id });
    onSelect();
  };
  const leaveConversation = (id: string) =>
    navigation.forget(
      { kind: 'conversation', id },
      latestRecent.current.find((item) => item.conversation_id !== id)?.conversation_id
    );
  const archiveConversation = async (conversation: Conversation, archived: boolean) => {
    setError(null);
    try {
      await conversationsQuery.setArchived(conversation.conversation_id, archived);
      if (archived) leaveConversation(conversation.conversation_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update archived chats.');
    }
  };
  const renameConversation = async (conversation: Conversation) => {
    const title = window
      .prompt('Rename conversation', conversation.title ?? 'New conversation')
      ?.trim();
    if (!title || title === conversation.title) return;
    setError(null);
    try {
      await conversationsQuery.update(conversation.conversation_id, { title });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not rename the conversation.');
    }
  };
  const moveConversation = async (
    conversation: Conversation,
    folder?: WorkspaceConversationFolder
  ) => {
    const metadata: Record<string, unknown> = {
      ...(conversation.metadata ?? {}),
      workspace_id: candidate.id,
    };
    if (folder) {
      metadata.workspace_folder_id = folder.id;
      metadata.workspace_folder_name = folder.name;
    } else {
      delete metadata.workspace_folder_id;
      delete metadata.workspace_folder_name;
    }
    setError(null);
    try {
      await conversationsQuery.update(conversation.conversation_id, { metadata });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not move the conversation.');
    }
  };
  const deleteConversation = async (conversation: Conversation) => {
    const title = conversation.title?.trim() || NEW_WORKSPACE_CONVERSATION_TITLE;
    if (!window.confirm(`Delete “${title}”? This cannot be undone.`)) return;
    setError(null);
    try {
      await conversationsQuery.remove(conversation.conversation_id, onDeleted);
      setOlderChats((current) =>
        current.filter((chat) => chat.conversation_id !== conversation.conversation_id)
      );
      forgetWorkspaceConversation(candidate.projectId, candidate.id, conversation.conversation_id);
      leaveConversation(conversation.conversation_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete the conversation.');
    }
  };
  const renderConversation = (conversation: Conversation) => {
    const title = conversation.title?.trim() || 'New conversation';
    const selected = conversation.conversation_id === activeConversationId;
    return (
      <div className={composeStyles.conversationRow} key={conversation.conversation_id}>
        <WorkspaceChatPreview chat={conversation}>
          <button
            type="button"
            aria-current={selected ? 'page' : undefined}
            onClick={() => selectConversation(conversation.conversation_id)}
          >
            <MessageSquare aria-hidden="true" />
            <span>{title}</span>
          </button>
        </WorkspaceChatPreview>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`Actions for ${title}`}>
              <MoreHorizontal aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => void archiveConversation(conversation, true)}>
              Archive
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void renameConversation(conversation)}>
              Rename
            </DropdownMenuItem>
            {folders.map((folder) => (
              <DropdownMenuItem
                key={folder.id}
                onSelect={() => void moveConversation(conversation, folder)}
              >
                Move to {folder.name}
              </DropdownMenuItem>
            ))}
            {conversationMetadataValue(conversation, 'workspace_folder_id') ? (
              <DropdownMenuItem onSelect={() => void moveConversation(conversation)}>
                Move out of folder
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-[var(--status-error)] focus:text-[var(--status-error)]"
              onSelect={() => void deleteConversation(conversation)}
            >
              <Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };
  const renderDraft = (draft: WorkspaceChatDraft) => (
    <WorkspaceChatDraftRow
      key={draft.key}
      projectId={candidate.projectId}
      workspaceId={candidate.id}
      draftKey={draft.key}
      selected={navigation.draftKey === draft.key}
      onSelect={() => {
        navigation.select({ kind: 'draft', id: draft.key });
        onSelect();
      }}
      onDiscard={() => {
        forgetWorkspaceChatDraft(candidate.projectId, candidate.id, draft.key);
        navigation.forget(
          { kind: 'draft', id: draft.key },
          latestRecent.current[0]?.conversation_id
        );
      }}
    />
  );
  const unfiled = recent.filter(
    (conversation) => !conversationMetadataValue(conversation, 'workspace_folder_id')
  );
  const unfiledDrafts = navigation.drafts.filter((draft) => !draft.folder);
  const noConversations =
    !conversationsQuery.loading &&
    !conversationsQuery.hasMore &&
    !recent.length &&
    !navigation.drafts.length;

  return (
    <section
      className={composeStyles.conversationSidebar}
      aria-label="Workspace chat list"
      hidden={hidden}
      inert={hidden}
    >
      <header>
        <button
          type="button"
          aria-label="New chat"
          className={composeStyles.newChatButton}
          onClick={() => void createChat()}
        >
          <SquarePen aria-hidden="true" />
          <span>New chat</span>
        </button>
        <button
          type="button"
          aria-label="Collapse conversation panel"
          ref={collapseButton}
          title="Collapse conversations"
          onClick={onCollapse}
        >
          <PanelLeftOpen aria-hidden="true" />
        </button>
      </header>
      <div className={composeStyles.conversationList}>
        <div className={composeStyles.conversationSectionLabel}>
          <h2>Folders</h2>
          <button type="button" aria-label="New folder" title="New folder" onClick={createFolder}>
            <FolderPlus aria-hidden="true" />
          </button>
        </div>
        {folders.length === 0 ? <p>No folders yet.</p> : null}
        {orderedFolders.map((folder) => {
          const collapsed = collapsedFolders.has(folder.id);
          const folderConversations = recent.filter(
            (conversation) =>
              conversationMetadataValue(conversation, 'workspace_folder_id') === folder.id
          );
          return (
            <section className={composeStyles.conversationFolder} key={folder.id}>
              <header>
                <button
                  type="button"
                  aria-expanded={!collapsed}
                  onClick={() =>
                    setCollapsedFolders((current) => {
                      const next = new Set(current);
                      if (next.has(folder.id)) next.delete(folder.id);
                      else next.add(folder.id);
                      return next;
                    })
                  }
                >
                  {collapsed ? (
                    <ChevronRight aria-hidden="true" />
                  ) : (
                    <ChevronDown aria-hidden="true" />
                  )}
                  <Folder aria-hidden="true" />
                  <span>{folder.name}</span>
                </button>
                <button
                  type="button"
                  aria-label={`New conversation in ${folder.name}`}
                  title={`New conversation in ${folder.name}`}
                  onClick={() => void createChat(folder)}
                >
                  <Plus aria-hidden="true" />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`Actions for folder ${folder.name}`}>
                      <MoreHorizontal aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => toggleFolderPinned(folder)}>
                      <Pin aria-hidden="true" className="mr-2 h-4 w-4" />
                      {folder.pinned ? 'Unpin' : 'Pin'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => editFolder(folder)}>
                      <Pencil aria-hidden="true" className="mr-2 h-4 w-4" />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-[var(--status-error)] focus:text-[var(--status-error)]"
                      onSelect={() => {
                        setFolderDialogError(null);
                        setFolderToRemove(folder);
                      }}
                    >
                      <Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />
                      Remove folder
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </header>
              {!collapsed
                ? navigation.drafts
                    .filter((draft) => draft.folder?.id === folder.id)
                    .map(renderDraft)
                : null}
              {!collapsed ? folderConversations.map(renderConversation) : null}
            </section>
          );
        })}
        {unfiledDrafts.length > 0 || unfiled.length > 0 || noConversations ? (
          <div className={composeStyles.conversationSectionLabel}>
            <h2>Recent</h2>
          </div>
        ) : null}
        {unfiledDrafts.map(renderDraft)}
        {unfiled.map(renderConversation)}
        {conversationsQuery.archivedIds?.length ? (
          <section className={composeStyles.conversationFolder} aria-label="Archived conversations">
            <header>
              <button
                type="button"
                aria-expanded={archivedOpen}
                onClick={() => {
                  setError(null);
                  setArchivedOpen(!archivedOpen);
                }}
              >
                {archivedOpen ? (
                  <ChevronDown aria-hidden="true" />
                ) : (
                  <ChevronRight aria-hidden="true" />
                )}
                <Archive aria-hidden="true" />
                <span>Archived chats</span>
              </button>
            </header>
            {archivedOpen
              ? archived.map((item) => {
                  const title = item.title?.trim() || NEW_WORKSPACE_CONVERSATION_TITLE;
                  return (
                    <div key={item.conversation_id} className={composeStyles.conversationRow}>
                      <span className={composeStyles.archivedConversationTitle} title={title}>
                        {title}
                      </span>
                      <button
                        className={composeStyles.restoreChat}
                        type="button"
                        aria-label={`Restore ${title}`}
                        onClick={() => void archiveConversation(item, false)}
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${title}`}
                        onClick={() => void deleteConversation(item)}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                  );
                })
              : null}
          </section>
        ) : null}
        {noConversations ? (
          <p>No conversations yet. Create one to start with a blank chat.</p>
        ) : null}
        {conversationsQuery.hasMore ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={conversationsQuery.loading}
            onClick={conversationsQuery.loadMore}
          >
            Load more conversations
          </Button>
        ) : null}
        {conversationsQuery.loading ? <p>Loading conversations…</p> : null}
        {error || conversationsQuery.error ? (
          <p role="alert">{error ?? conversationsQuery.error?.message}</p>
        ) : null}
      </div>
      <Dialog
        open={folderDialog !== null}
        onOpenChange={(open) => {
          if (!open && !folderBusy) {
            setFolderDialog(null);
            setFolderDialogError(null);
            setFolderName('');
          }
        }}
      >
        <DialogContent className="overflow-hidden rounded-2xl p-0 sm:max-w-[520px]">
          <form className="p-6" onSubmit={submitFolder}>
            <DialogHeader>
              <DialogTitle className="text-xl">
                {folderDialog?.mode === 'rename' ? 'Rename folder' : 'Create folder'}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {folderDialog?.mode === 'rename'
                  ? 'Enter a new name for this folder.'
                  : 'Enter a name for the new folder.'}
              </DialogDescription>
            </DialogHeader>
            <label className="sr-only" htmlFor="workspace-folder-name">
              Folder name
            </label>
            <div className="relative mt-5">
              <Folder
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-secondary)]"
              />
              <Input
                autoFocus
                className="h-11 rounded-xl pl-10"
                id="workspace-folder-name"
                onChange={(event) => setFolderName(event.target.value)}
                placeholder="Folder name"
                value={folderName}
              />
            </div>
            {folderDialogError ? (
              <p className="mt-3 text-sm text-[var(--status-error)]" role="alert">
                {folderDialogError}
              </p>
            ) : null}
            <DialogFooter className="mt-8 flex-row justify-end">
              <Button
                disabled={folderBusy}
                onClick={() => setFolderDialog(null)}
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
              <Button disabled={!folderName.trim() || folderBusy} type="submit">
                {folderBusy
                  ? 'Saving…'
                  : folderDialog?.mode === 'rename'
                    ? 'Save changes'
                    : 'Create folder'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={folderToRemove !== null}
        onOpenChange={(open) => {
          if (!open && !folderBusy) {
            setFolderToRemove(null);
            setFolderDialogError(null);
          }
        }}
      >
        <DialogContent className="overflow-hidden rounded-2xl p-0 sm:max-w-[480px]">
          <div className="p-6">
            <DialogHeader>
              <DialogTitle>Remove “{folderToRemove?.name}”?</DialogTitle>
              <DialogDescription>
                Conversations inside this folder will move to Recent. They will not be deleted.
              </DialogDescription>
            </DialogHeader>
            {folderDialogError ? (
              <p className="mt-3 text-sm text-[var(--status-error)]" role="alert">
                {folderDialogError}
              </p>
            ) : null}
            <DialogFooter className="mt-8 flex-row justify-end">
              <Button
                disabled={folderBusy}
                onClick={() => setFolderToRemove(null)}
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
              <Button
                disabled={folderBusy}
                onClick={() => void removeFolder()}
                type="button"
                variant="destructive"
              >
                {folderBusy ? 'Removing…' : 'Remove folder'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function WorkspaceSourcesMenu({
  candidate,
  controller,
}: {
  candidate: WorkspaceCandidate;
  controller: WorkspaceComposeReviewController;
}) {
  const inventory = useContext(WorkspaceMaterialInventoryContext);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const included = controller.materialSources.filter((material) => material.included);
  const tokenEstimate = (materialId: string) =>
    candidate.sourceBundle.find((item) => item.materialId === materialId)?.tokenEstimate;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void controller.uploadFile(file);
  };

  return (
    <>
      <input
        accept={DOCUMENT_SOURCE_ACCEPTED_TYPES}
        aria-label="Upload source material"
        className="hidden"
        onChange={handleFileChange}
        ref={fileInputRef}
        type="file"
      />
      <DropdownMenu onOpenChange={(open) => open && inventory?.open()}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label={`Workspace sources (${included.length} included)`}
                className={composeStyles.sourcesButton}
                disabled={controller.sourceBusy}
                type="button"
              >
                <Plus aria-hidden="true" />
                {controller.sourceBusy ? (
                  <span>Updating sources…</span>
                ) : (
                  <>
                    <span>Add source</span>
                    {included.length > 0 ? <small>{included.length}</small> : null}
                  </>
                )}
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>
            {included.length > 0 ? (
              <ul className={composeStyles.sourcesTooltip}>
                {included.map((material) => (
                  <li key={material.id}>{material.title}</li>
                ))}
              </ul>
            ) : (
              'No sources included. Click to add one.'
            )}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className={composeStyles.sourceMaterialMenu} side="top">
          <DropdownMenuLabel>Workspace sources</DropdownMenuLabel>
          {inventory?.loading ? <DropdownMenuLabel>Loading sources…</DropdownMenuLabel> : null}
          {inventory?.error ? (
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                void inventory.retry();
              }}
            >
              Retry loading sources
            </DropdownMenuItem>
          ) : null}
          {controller.materialSources.map((material) => {
            const tokens = tokenEstimate(material.materialId);
            return (
              <DropdownMenuCheckboxItem
                checked={material.included}
                disabled={controller.sourceBusy}
                key={material.id}
                onCheckedChange={() => void controller.toggleMaterialSource(material.materialId)}
              >
                <span className={composeStyles.sourceMaterialName}>{material.title}</span>
                {tokens ? <small>{tokens} tokens</small> : null}
              </DropdownMenuCheckboxItem>
            );
          })}
          {controller.materialSources.length > 0 ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
            <FileUp aria-hidden="true" className="size-4" /> Add source
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function ChangesToolbar({
  countUnit,
  proposedChangeCount,
  changeScope,
  onChangeScope,
}: {
  countUnit: 'Content change' | 'Draft operation';
  proposedChangeCount: number;
  changeScope: 'latest' | 'all';
  onChangeScope: (scope: 'latest' | 'all') => void;
}) {
  return (
    <div className={composeStyles.changesToolbar}>
      <div className={composeStyles.changeScope} role="tablist" aria-label="Change scope">
        {(['latest', 'all'] as const).map((scope) => (
          <button
            key={scope}
            aria-selected={changeScope === scope}
            onClick={() => onChangeScope(scope)}
            role="tab"
            type="button"
          >
            {scope === 'latest' ? 'Latest' : 'All changes'}
          </button>
        ))}
      </div>
      <span className={composeStyles.changeCount} title="Proposed changes">
        {proposedChangeCount} {countUnit}
        {proposedChangeCount === 1 ? '' : 's'}
      </span>
    </div>
  );
}

function ComposeFeedback({
  controller,
  publishError,
}: {
  controller: WorkspaceComposeReviewController;
  publishError?: string | null;
}) {
  if (!controller.error && !controller.notice && !publishError) return null;
  return (
    <div
      className={composeStyles.composeFeedback}
      role={controller.error || publishError ? 'alert' : 'status'}
    >
      {publishError ?? controller.error ?? controller.notice}
      {controller.hasCollaborationConflict ? (
        <button
          className={composeStyles.addManually}
          disabled={controller.isBusy}
          onClick={() => void controller.resolveCollaborationConflict()}
          type="button"
        >
          Refresh and apply mine
        </button>
      ) : null}
    </div>
  );
}

function ProposedDraftPanel({
  activity,
  activitySelection,
  schemaSelected,
  onActivitySelect,
  candidate,
  changeFilter,
  changeScope,
  staging,
  schemaEvent,
}: {
  activity: ReturnType<typeof useComposeActivity>;
  activitySelection: ComposeActivitySelection | null;
  schemaSelected: boolean;
  onActivitySelect: (
    selection: ComposeActivitySelection,
    panel?: 'history' | 'chat' | 'preserve'
  ) => void;
  candidate: WorkspaceCandidate;
  changeFilter: ComposeChangeFilter;
  changeScope: 'latest' | 'all';
  staging?: ManualStagingControls;
  schemaEvent?: ComposeSchemaTimelineEvent;
}) {
  const operations = candidate.yopsDraft.operations;
  const editRequest = useRef(0);
  useEffect(() => {
    if (!activity.view || !activitySelection || schemaSelected) return;
    if (activitySelection.meta.operationIndex !== undefined) return;
    if (changeScope === 'all' && activitySelection.meta.eventId !== MANUAL_STAGING_EVENT_ID) {
      if (activitySelection.meta.comparison === 'draft') return;
      const changes = composeDraftChangeCards(
        activity.view.netDiff,
        activity.view.base,
        activity.view.current
      );
      const card =
        changes.find(
          (item) =>
            item.nodeId === activitySelection?.operation.id &&
            item.path === activitySelection.operation.path
        ) ?? changes[0];
      if (card)
        onActivitySelect(
          {
            operation: activityOperation(card),
            meta: { eventId: 'all', comparison: 'draft' },
          },
          'preserve'
        );
      return;
    }
    const stagingSelected =
      activitySelection?.meta.eventId === MANUAL_STAGING_EVENT_ID &&
      Boolean(
        staging?.items.some(
          (item) =>
            (
              activitySelection.operation.objectChange?.sources ??
              activitySelection.operation.sourceCards
            )?.includes(item.card) ||
            (item.card.nodeId === activitySelection.operation.id &&
              item.card.path === activitySelection.operation.path)
        )
      );
    if (staging?.items.length) {
      if (
        activitySelection?.meta.comparison === 'event' &&
        activitySelection.meta.eventId !== MANUAL_STAGING_EVENT_ID
      )
        return;
      const groups = stagedObjectGroups(staging.items, staging.current);
      const group =
        (stagingSelected
          ? groups.find((entry) => entry.card.path === activitySelection?.operation.path)
          : undefined) ?? groups[0]!;
      if (
        stagingSelected &&
        composeValuesEqual(activitySelection?.operation.beforeValue, group.card.before) &&
        composeValuesEqual(activitySelection?.operation.afterValue, group.card.after) &&
        activitySelection?.operation.objectChange?.sources.length ===
          group.card.objectChange?.sources.length
      )
        return;
      const item = group.items[0]!;
      onActivitySelect({
        operation: activityOperation(group.card, item.reason),
        meta: {
          eventId: MANUAL_STAGING_EVENT_ID,
          actor: 'You',
          channel: 'manual',
          timestamp: item.createdAt,
          comparison: 'event',
        },
      });
      return;
    }
    if (
      activitySelection?.meta.comparison === 'event' &&
      activitySelection.meta.eventId !== MANUAL_STAGING_EVENT_ID
    )
      return;
    const event = groupComposeActivity(activity.actions)[0];
    if (!event) return;
    const card = composeEventCards(event, activity.cards)[0];
    if (!card) return;
    const action = event.actions.findLast((entry) =>
      activity.cards[entry.actionId]?.some((item) => item.nodeId === card.nodeId)
    )!;
    onActivitySelect(
      {
        operation: activityOperation(card, action.reason),
        meta: {
          eventId: event.id,
          actionId: action.actionId,
          actor: action.actor.id === 'human:local-user' ? 'You' : action.actor.id,
          channel: action.channel,
          timestamp: action.publishedAt,
          comparison: 'event',
        },
      },
      'preserve'
    );
  }, [
    activity.view,
    schemaSelected,
    activity.actions,
    activity.cards,
    activitySelection,
    onActivitySelect,
    changeScope,
    staging?.items,
    staging?.current,
  ]);
  const renderChangeRow = (operation: WorkspaceYOpsDraftOperation, meta?: ComposeActivityMeta) => {
    const selected = Boolean(
      !schemaSelected &&
        meta &&
        activitySelection?.meta.eventId === meta.eventId &&
        activitySelection.operation.id === operation.id &&
        activitySelection.operation.path === operation.path
    );
    const onSelect = () => {
      if (meta) onActivitySelect({ operation, meta }, 'history');
    };
    if (meta?.comparison === 'draft') {
      return (
        <ComposeDraftChangeRow
          key={`${operation.id}:${operation.path}`}
          operation={operation}
          Icon={composeFieldPresentation(candidate, operation).icon}
          selected={selected}
          onSelect={onSelect}
          onEdit={() =>
            onActivitySelect(
              { operation, meta: { ...meta, editRequest: ++editRequest.current } },
              'history'
            )
          }
        />
      );
    }
    return (
      <ComposeActivityChangeRow
        key={`${meta?.eventId ?? 'proposal'}:${operation.id}:${operation.path}`}
        operation={operation}
        selected={selected}
        applied={Boolean(meta?.actionId)}
        disabled={!meta}
        onSelect={onSelect}
      />
    );
  };

  return (
    <div className={composeStyles.panel} data-change-scope={changeScope}>
      <ComposeActivityTimeline
        key={candidate.id}
        activity={activity}
        selection={activitySelection}
        onSelectOperationField={(selection) => onActivitySelect(selection, 'history')}
        filter={changeFilter}
        scope={changeScope}
        staging={staging}
        schemaEvent={schemaEvent}
        updatedAt={candidate.updatedAt}
        renderRow={renderChangeRow}
        fallback={
          <div className={composeStyles.changeList}>
            {operations.length ? (
              operations.map((operation) => renderChangeRow(operation))
            ) : (
              <p className={composeStyles.activityStatus}>
                Add context in Chat, then describe the change you want to make.
              </p>
            )}
          </div>
        }
      />
    </div>
  );
}

function composeFieldPresentation(
  candidate: WorkspaceCandidate,
  operation: WorkspaceYOpsDraftOperation | null
): { label: string; icon: LucideIcon } {
  if (!operation) return { label: 'Change', icon: ListTree };
  const normalize = (path: string) => path.replace(/^\//, '').replace(/\./g, '/');
  const findField = (
    fields: WorkspaceSchemaCandidateField[]
  ): WorkspaceSchemaCandidateField | undefined => {
    for (const field of fields) {
      if (normalize(field.path) === normalize(operation.path)) return field;
      const match = field.children ? findField(field.children) : undefined;
      if (match) return match;
    }
    return undefined;
  };
  const field = findField(candidate.schemaCandidate.fields);
  const value = operation.afterValue ?? operation.beforeValue;
  const type = field?.type.toLowerCase() ?? (Array.isArray(value) ? 'array' : typeof value);
  if (/\[key=requirements\]/.test(operation.path) && type === 'object')
    return { label: 'Requirement', icon: BoxIcon };
  if (type === 'percentage' || type === 'percent') return { label: 'Percentage', icon: Percent };
  if (type === 'boolean') return { label: 'Yes / No', icon: Settings };
  if (type === 'array') return { label: 'List', icon: Globe2 };
  if (type === 'number' || type === 'integer') return { label: 'Number', icon: Hash };
  if (type === 'object') return { label: 'Structured field', icon: BoxIcon };
  return { label: type === 'string' ? 'Text' : (field?.type ?? 'Value'), icon: Type };
}

function getProposalSourceRefs(candidate: WorkspaceCandidate): string[] {
  if (candidate.sourceBundle.length > 0) {
    return candidate.sourceBundle.map((source) => source.id);
  }
  return Array.from(
    new Set(candidate.yopsDraft.operations.flatMap((operation) => operation.sourceRefs ?? []))
  );
}

function formatRelativeTime(value: string | undefined): string {
  if (!value) return '—';
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '—';
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (elapsedMinutes < 1) return 'just now';
  if (elapsedMinutes < 60) return `${String(elapsedMinutes)}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${String(elapsedHours)}h ago`;
  return `${String(Math.floor(elapsedHours / 24))}d ago`;
}

type DraftSnapshotStatus = 'none' | 'unknown' | 'outdated' | 'matching';

function WorkspaceReviewTool({
  activity,
  controller,
  savedSchema,
  pinned,
  onPin,
  onEdit,
  onLocate,
  hidden,
  dirty,
}: DraftReviewInputs & {
  pinned?: ReviewTarget;
  onPin: (target: ReviewTarget) => void;
  onLocate: (path: string) => void;
  onEdit: () => void;
  hidden: boolean;
  dirty: boolean;
}) {
  const { candidate } = controller;
  const view = activity.view;
  const schemaPending = hasUnappliedSchemaEdit(
    savedSchema.candidate,
    candidate,
    view?.currentSchema?.schemaHash
  );
  const branchChanged = Boolean(
    view?.synchronization &&
      (view.synchronization.required || view.synchronization.currentRefHead !== view.basis.refHead)
  );
  const draftChanged = Boolean(
    activity.newActivity || (view && (candidate.revision ?? -1) > view.workspaceRevision)
  );
  const ready =
    !activity.loading &&
    !activity.error &&
    !activity.awaitingPublishRefresh &&
    !savedSchema.loading &&
    !savedSchema.error &&
    !schemaPending &&
    !dirty &&
    !draftChanged &&
    !branchChanged;
  useEffect(() => {
    if (!hidden && !pinned && ready && view?.fixedReview && view.hasChanges !== false)
      onPin(reviewTarget(view, view.fixedReview));
  }, [hidden, pinned, ready, view, onPin]);
  if (pinned)
    return (
      <WorkspaceSnapshotReview
        key={pinned.snapshotId}
        projectId={candidate.projectId}
        workspaceId={candidate.id}
        snapshotId={pinned.snapshotId}
        reviewNumber={pinned.number}
        tool={{
          hidden,
          onEdit,
          target: pinned,
          syncRequired: Boolean((activity.newActivity ?? view)?.synchronization?.required),
          refreshDraft: activity.loadLatest,
          onResolved: controller.resolveSnapshot,
          onLocate,
          staleReason:
            branchChanged ||
            (view &&
              (view.basis.refName !== pinned.refName || view.basis.refHead !== pinned.refHead))
              ? 'The target branch has moved.'
              : dirty
                ? 'Unsaved edits are outside this snapshot.'
                : schemaPending
                  ? 'The saved Schema has changed.'
                  : draftChanged ||
                      (view &&
                        (view.workspaceRevision !== pinned.workspaceRevision ||
                          view.compositionRevision !== pinned.compositionRevision ||
                          view.currentSchema?.schemaHash !== pinned.schemaHash ||
                          view.basis.baseDigest !== pinned.baseDigest ||
                          (view.fixedReview &&
                            view.fixedReview.snapshotId !== pinned.snapshotId &&
                            view.fixedReview.snapshotId !== pinned.previousSnapshotId)))
                    ? 'A newer draft or review is available.'
                    : !ready || !view
                      ? 'Draft and Schema freshness could not be confirmed.'
                      : undefined,
        }}
      />
    );
  return (
    <WorkspaceToolFrame title="Review" identity={candidate.targetBranch} hidden={hidden}>
      <div className="p-4">
        {activity.loading || savedSchema.loading ? (
          <output>Loading saved Draft…</output>
        ) : activity.error || savedSchema.error ? (
          <p role="alert">{activity.error || savedSchema.error}</p>
        ) : !view ? (
          <p>Saved Draft unavailable.</p>
        ) : !schemaPending && !view.hasChanges && !view.netDiff.length && !view.schemaHasChanges ? (
          <p>{EMPTY_WORKSPACE_REVIEW}</p>
        ) : (
          <p>
            {branchChanged
              ? 'The target branch has moved. Inspect the draft to check synchronization.'
              : draftChanged
                ? 'Inspect the latest saved Draft before preparing Review.'
                : dirty || activity.awaitingPublishRefresh
                  ? 'Save and confirm the latest changes before preparing Review.'
                  : 'Choose Review changes above to prepare the saved Draft for review.'}
          </p>
        )}
      </div>
    </WorkspaceToolFrame>
  );
}

function ComposeReviewAction({
  activity,
  controller,
  chatRevision,
  savedSchema,
  requestNavigation,
  inspectDraft,
  onSnapshot,
  openReviewId,
  previewVisible,
}: DraftReviewInputs & {
  openReviewId?: string;
  chatRevision: number;
  previewVisible: boolean;
  onSnapshot: (target: ReviewTarget) => void;
  requestNavigation: NavigationGuard;
  inspectDraft: () => void;
}) {
  const reasonId = useId();
  const guard = (open: () => void) => requestNavigation(open, inspectDraft);
  const {
    prepareReview,
    preparationError,
    preparingSchema,
    newerDraft,
    hasSavedSchema,
    schemaPreparation,
  } = useDraftReviewPreparation({
    activity,
    controller,
    savedSchema,
    onSnapshot,
    guardNavigation: guard,
  });
  const view = activity.view;
  const sync = (activity.newActivity ?? view)?.synchronization;
  if (previewVisible && !schemaPreparation) return null;
  // Keep the inspected version intact for local edits. A clean renewal at
  // this Workspace's own commit does not need branch reconciliation.
  const latest = activity.newActivity;
  if (
    controller.confirmedCommit &&
    latest &&
    view &&
    !sync?.required &&
    sync?.currentRefHead === controller.confirmedCommit &&
    view.basis.refHead !== controller.confirmedCommit &&
    latest.basis.refHead === controller.confirmedCommit &&
    latest.workspaceRevision === view.workspaceRevision + 1 &&
    latest.hasChanges === false &&
    !hasSavedSchema &&
    !schemaPreparation &&
    !preparationError &&
    !activity.error &&
    !savedSchema.error
  )
    return null;
  let inspectionReason = preparationError;
  if (sync && (sync.required || sync.currentRefHead !== view?.basis.refHead))
    inspectionReason = 'The target branch has changed.';
  else if (activity.awaitingPublishRefresh && !activity.newActivity)
    inspectionReason = 'The saved changes need to be reloaded.';
  else if (newerDraft)
    inspectionReason =
      view &&
      chatRevision > view.workspaceRevision &&
      (activity.newActivity?.workspaceRevision ?? controller.candidate.revision) === chatRevision
        ? 'Workspace chats changed. Inspect the Draft before Review.'
        : 'A newer draft is available.';
  else if (activity.error)
    inspectionReason = view
      ? 'The saved draft could not be refreshed.'
      : 'The saved draft could not be loaded.';
  else if (savedSchema.error) inspectionReason = 'The saved Schema could not be checked.';
  else if (controller.error === REVIEW_DRAFT_CHANGED) inspectionReason = controller.error;
  if (
    openReviewId &&
    openReviewId === view?.fixedReview?.snapshotId &&
    !hasSavedSchema &&
    !schemaPreparation &&
    !inspectionReason
  )
    return null;
  if (
    !schemaPreparation &&
    !inspectionReason &&
    !(
      hasSavedSchema ||
      view?.schemaHasChanges ||
      view?.hasChanges ||
      view?.netDiff.length ||
      (view?.fixedReview && view.hasChanges !== false)
    )
  )
    return null;
  const busy = preparingSchema || controller.busyAction === 'review.prepare';
  return (
    <>
      {inspectionReason ? (
        <output id={reasonId} className="text-xs text-[var(--text-secondary)]">
          {inspectionReason}
        </output>
      ) : null}
      <Button
        size="sm"
        variant={inspectionReason || openReviewId ? 'canvas-outline' : 'default'}
        aria-describedby={inspectionReason ? reasonId : undefined}
        disabled={
          busy ||
          controller.isBusy ||
          activity.loading ||
          savedSchema.loading ||
          Boolean(schemaPreparation)
        }
        onClick={() => {
          if (inspectionReason) requestNavigation(inspectDraft);
          else guard(() => void prepareReview());
        }}
      >
        {busy
          ? 'Preparing…'
          : inspectionReason
            ? 'Inspect draft'
            : view?.fixedReview && !hasSavedSchema
              ? 'Open review'
              : 'Review changes'}
      </Button>
      {schemaPreparation}
    </>
  );
}

function WorkspaceDraftPreview({
  onSnapshot,
  activity,
  compareScenarioId,
  controller,
  onReturnToChat,
  pane,
  requestNavigation,
  hasLocalContent,
  savedSchema,
  setPane,
}: {
  activity: ReturnType<typeof useComposeActivity>;
  compareScenarioId: string;
  onSnapshot: (target: ReviewTarget) => void;
  controller: WorkspaceComposeReviewController;
  onReturnToChat: () => void;
  pane: ReviewPane;
  requestNavigation: NavigationGuard;
  hasLocalContent: boolean;
  savedSchema: ReturnType<typeof useStudioSchemaEditCandidate>;
  setPane: (pane: ReviewPane) => void;
}) {
  const isDesign1 = useSettingsStore((state) => state.designVariant === 'design1');
  const { value: showFullYaml, select: setShowFullYaml } = useViewPreference({
    key: 't3x.workspace.review-full-yaml',
    options: [true, false],
    defaultValue: false,
  });
  const authoring = activity.view;
  const {
    newerRevision,
    newerDraft,
    hasSavedSchema,
    preparingSchema,
    schemaPreparation,
    preparationError,
    setPreparationError,
    prepareReview,
  } = useDraftReviewPreparation({
    activity,
    controller,
    savedSchema,
    onSnapshot,
    guardNavigation: requestNavigation,
  });
  const snapshot = controller.review.reviewSnapshot;
  const repositoryPath = getCanonicalRepositoryPath(usePathname());
  const snapshotBasis = snapshot?.review?.precondition;
  const inspectedRevision = authoring?.workspaceRevision ?? controller.candidate.revision;
  const inspectedRefHead = authoring
    ? authoring.basis.refHead
    : controller.candidate.baseCommitHash;
  const snapshotMatchesDraft =
    snapshotBasis !== undefined &&
    snapshot?.projectId === controller.candidate.projectId &&
    snapshot?.workspaceId === controller.candidate.id &&
    snapshotBasis.workspaceRevision === inspectedRevision &&
    snapshotBasis.refHead === inspectedRefHead &&
    snapshotBasis.refName === (authoring?.basis.refName ?? controller.candidate.targetBranch);
  const schemaReview = !authoring || snapshotMatchesDraft ? controller.review.schemaReview : null;
  const authoringReview = useMemo(
    () =>
      buildAuthoringReviewProjection(
        controller.candidate,
        authoring ? { ...authoring, selected: null } : null,
        controller.review
      ),
    [authoring, controller.candidate, controller.review]
  );
  const candidate = authoringReview?.candidate ?? controller.candidate;
  const operations = candidate.yopsDraft.operations;
  const [comparison, setComparison] = useState<{
    candidate: WorkspaceCandidate;
    result?: Awaited<ReturnType<typeof validateWorkspaceCandidateYOps>>;
    error?: string;
  } | null>(null);
  const exactValidation =
    authoringReview?.review.deterministicValidation ?? controller.review.deterministicValidation;
  useEffect(() => {
    if (exactValidation || operations.length === 0) return;
    let cancelled = false;
    void validateWorkspaceCandidateYOps(candidate).then(
      (result) => {
        if (!cancelled) setComparison({ candidate, result });
      },
      () => {
        if (!cancelled)
          setComparison({ candidate, error: 'Unable to load the comparison baseline.' });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [candidate, exactValidation, operations.length]);
  const comparisonResult = comparison?.candidate === candidate ? comparison.result : undefined;
  const comparisonError = comparison?.candidate === candidate ? comparison.error : undefined;
  useEffect(() => {
    markInteraction('review', 'mount');
  }, []);
  useEffect(() => {
    const needsComparison = operations.length > 0 && !authoringReview && !exactValidation;
    if (
      !controller.isBusy &&
      !activity.loading &&
      !activity.error &&
      !comparisonError &&
      (!needsComparison || comparisonResult)
    )
      markInteraction('review', 'ready');
  }, [
    activity.loading,
    activity.error,
    authoringReview,
    comparisonError,
    comparisonResult,
    controller.isBusy,
    exactValidation,
    operations.length,
  ]);
  const comparisonReview = useMemo(
    () =>
      authoringReview
        ? authoringReview.review
        : exactValidation
          ? controller.review
          : {
              ...controller.review,
              deterministicValidation: comparisonResult ?? null,
            },
    [authoringReview, controller.review, exactValidation, comparisonResult]
  );
  const structureModel = useMemo(
    () => buildWorkspaceReviewStructureModel(candidate, comparisonReview),
    [candidate, comparisonReview]
  );
  const subjectChanges = workspaceReviewSubjectChanges(schemaReview);
  if (authoring) {
    subjectChanges.content = !composeValuesEqual(authoring.base, authoring.current);
    subjectChanges.schema = authoring.schemaHasChanges === true;
  } else if (!schemaReview) {
    subjectChanges.content = structureModel.rows.some((row) => row.diff?.exact);
  }
  subjectChanges.schema ||= hasSavedSchema;
  const [subject, setSubject] = useWorkspaceReviewSubject(
    candidate.projectId,
    candidate.id,
    subjectChanges
  );
  const [selectedStructureRowId, setSelectedStructureRowId] = useState<string | null>(null);
  const selectedStructureRow = selectedStructureRowId
    ? (structureModel.rows.find((row) => row.id === selectedStructureRowId) ?? null)
    : null;
  const view = controller.review.view;
  const preparing = controller.busyAction === 'review.prepare';
  const draftLoading = activity.enabled && !authoring && activity.loading;
  const draftUnavailable = activity.enabled && !draftLoading && (!authoring || !authoringReview);
  const fixedReview = authoring?.fixedReview;
  const snapshotStatus: DraftSnapshotStatus =
    !snapshot && !fixedReview
      ? 'none'
      : newerDraft || hasSavedSchema
        ? 'outdated'
        : (!snapshotBasis && !fixedReview) ||
            preparing ||
            preparingSchema ||
            savedSchema.loading ||
            savedSchema.error ||
            activity.error ||
            draftUnavailable ||
            draftLoading ||
            activity.awaitingPublishRefresh
          ? 'unknown'
          : fixedReview || snapshotMatchesDraft
            ? 'matching'
            : 'outdated';
  const matchingSnapshot =
    fixedReview ??
    (snapshotMatchesDraft && snapshot
      ? { snapshotId: snapshot.snapshotId, number: undefined }
      : undefined);
  const checks =
    snapshotStatus === 'matching' &&
    matchingSnapshot &&
    matchingSnapshot.snapshotId === snapshot?.snapshotId &&
    snapshot?.transition?.mode === 'transition'
      ? changeCheckRows(snapshot.transition, controller.review.schemaReview?.contentValidation)
      : [];
  const fixedReviewHref =
    snapshotStatus === 'matching' && matchingSnapshot && authoring?.hasChanges !== false
      ? workspaceReviewHref(candidate.projectId, candidate.id, {
          snapshotId: matchingSnapshot.snapshotId,
          snapshotNumber: matchingSnapshot.number,
          repositoryPath: matchingSnapshot.number ? repositoryPath : undefined,
          branch: authoring?.basis.refName ?? candidate.targetBranch,
          pane,
        })
      : undefined;
  const viewCommit = () => {
    requestNavigation(controller.viewCommit);
  };
  const committedId =
    committedReviewId(view) ??
    (controller.candidate.status === 'committed'
      ? (controller.candidate.lastCommitHash ?? null)
      : null);
  const comparisonScenario = controller.scenarios.options.find(
    (scenario) => scenario.id === compareScenarioId
  );
  const scenarioComparison = comparisonScenario
    ? compareScenarioOperations(operations, comparisonScenario.operations)
    : null;
  const changedStructureRows = useMemo(
    () => structureModel.rows.filter((row) => row.diff?.exact),
    [structureModel.rows]
  );
  const sourceRefs = getProposalSourceRefs(controller.candidate);
  const sourceLabel =
    controller.candidate.sourceBundle[0]?.id ?? sourceRefs[0] ?? 'Source not recorded';
  const materialLabel = sourceLabel.length > 36 ? `${sourceLabel.slice(0, 33)}…` : sourceLabel;
  const activeStructureRow =
    selectedStructureRow ?? changedStructureRows[0] ?? structureModel.rows[0] ?? null;

  if (pane === 'checks') {
    return <WorkspaceChecksRedirect projectId={candidate.projectId} workspaceId={candidate.id} />;
  }
  const emptyDraft = authoring
    ? !draftUnavailable && authoring.hasChanges === false
    : !activity.enabled && candidate.revision === undefined && operations.length === 0;
  const showEmptyWorkbench =
    emptyDraft &&
    !subjectChanges.content &&
    !subjectChanges.schema &&
    !hasSavedSchema &&
    !controller.review.reviewSnapshot &&
    !view &&
    !committedId &&
    !controller.isBusy &&
    !preparingSchema &&
    !schemaPreparation &&
    !preparationError &&
    !controller.error &&
    !savedSchema.error &&
    !activity.error;
  const comparisonStatus =
    operations.length > 0 && !structureModel.hasReplayContent ? (
      <div className="p-5 text-sm text-[var(--text-secondary)]">
        <output>
          {comparisonError ||
            comparisonResult?.error?.message ||
            'Loading the exact before and after values…'}
        </output>
        {(comparisonError || comparisonResult?.error) && (
          <button
            type="button"
            className="mt-3 underline"
            disabled={hasLocalContent || controller.isBusy || authoring?.hasChanges === false}
            onClick={() => void prepareReview()}
          >
            Prepare exact review
          </button>
        )}
      </div>
    ) : null;
  const hasFieldDiff =
    structureModel.rows.length > 0 && (operations.length > 0 || structureModel.hasReplayContent);
  const fullContentYaml =
    pane === 'yaml' && subject === 'content' && authoringReview && authoring ? (
      <WorkspaceReviewYaml
        singleCard={isDesign1}
        base={authoring.base}
        result={authoring.current}
        branch={candidate.targetBranch}
        subject="Content"
        versionLabel={`workspace-r${authoring.workspaceRevision}`}
      />
    ) : null;
  const inspectedSchema = (
    <WorkspaceReviewSchemaView
      pane={pane}
      branch={candidate.targetBranch}
      review={schemaReview}
      current={authoring?.currentSchema}
      versionLabel={
        candidate.revision === undefined ? undefined : `workspace-r${candidate.revision}`
      }
    />
  );
  return (
    <>
      <WorkspaceReviewWorkbench
        embedded
        showStatus
        title={
          <>
            Workspace draft{candidate.revision !== undefined ? ` r${candidate.revision}` : ''} →{' '}
            {candidate.targetBranch || 'main'}
            {authoring ? ` · Content r${authoring.compositionRevision}` : ''}
          </>
        }
        status={
          fixedReviewHref
            ? 'A review is available for this saved draft.'
            : 'Content and Schema changes relative to the draft base.'
        }
        notice={
          hasLocalContent ||
          newerDraft ||
          preparationError ||
          controller.error ||
          activity.error ||
          draftUnavailable ||
          activity.awaitingPublishRefresh ? (
            <div>
              {hasLocalContent && <p>Unsaved edits are not included in this preview.</p>}
              {newerDraft ? (
                <p>
                  {newerRevision === undefined
                    ? REVIEW_DRAFT_CHANGED
                    : `Workspace r${newerRevision} is available. The inspected Draft is unchanged.`}
                </p>
              ) : null}
              {activity.awaitingPublishRefresh ? (
                <p>Changes saved. Refresh the Draft before preparing Review.</p>
              ) : null}
              {activity.error && authoring && !draftUnavailable ? (
                <p role="alert">
                  Refresh failed. Still showing Workspace r{authoring.workspaceRevision}.
                </p>
              ) : null}
              {!hasLocalContent && activity.enabled ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={activity.loading || preparing || preparingSchema}
                  onClick={() =>
                    void Promise.all([activity.loadLatest(), savedSchema.refresh()]).then(
                      () => {
                        controller.clearPreparationError?.();
                        setPreparationError(undefined);
                      },
                      () => setPreparationError('The Draft could not refresh. Retry loading it.')
                    )
                  }
                >
                  Load latest Draft
                </Button>
              ) : null}
            </div>
          ) : null
        }
        pane={showEmptyWorkbench ? 'changes' : pane}
        hideNavigation={showEmptyWorkbench}
        viewAction={
          isDesign1 &&
          fullContentYaml &&
          hasFieldDiff &&
          subjectChanges.content &&
          !comparisonStatus ? (
            <Button
              size="sm"
              variant="canvas-outline"
              className="ms-auto"
              onClick={() => setShowFullYaml(!showFullYaml)}
            >
              {showFullYaml ? <ListTree aria-hidden="true" /> : <Columns2 aria-hidden="true" />}
              {showFullYaml ? 'Show field diff' : 'Compare full YAML'}
            </Button>
          ) : undefined
        }
        onPaneChange={setPane}
        subject={subject}
        subjectChanges={subjectChanges}
        loading={!authoring && activity.loading}
        onSubjectChange={setSubject}
        contentStatus={
          subject === 'schema' && hasSavedSchema ? undefined : draftLoading ? (
            <output>Loading the saved Draft…</output>
          ) : draftUnavailable ? (
            <p role="alert">The saved Draft or its exact comparison baseline is unavailable.</p>
          ) : authoring &&
            authoring.hasChanges === undefined &&
            !subjectChanges.content &&
            !subjectChanges.schema ? (
            <p>The change status of this saved Draft is unavailable.</p>
          ) : undefined
        }
        emptyState={
          showEmptyWorkbench ? (
            <section className={workbenchStyles.emptyReview} aria-label="Draft changes">
              <h2>{savedSchema.loading ? 'Checking for changes…' : 'Nothing to review'}</h2>
              <output>
                {savedSchema.loading
                  ? 'Checking for saved changes…'
                  : 'This draft has no Content or Schema changes to review.'}
              </output>
              {!savedSchema.loading ? (
                <Button size="sm" variant="outline" onClick={onReturnToChat}>
                  <MessageSquare aria-hidden="true" /> Back to chat
                </Button>
              ) : null}
            </section>
          ) : hasSavedSchema ? (
            <p className="text-sm text-[var(--text-secondary)]">
              Review changes to inspect the saved Schema candidate and its impact on this Draft.
            </p>
          ) : comparisonStatus ? (
            comparisonStatus
          ) : committedId && !draftLoading && !draftUnavailable ? (
            <div className="text-sm text-[var(--text-secondary)]">
              <p>No Content or Schema changes available to review.</p>
              <Button className="mt-4" size="sm" onClick={viewCommit}>
                View in State
              </Button>
            </div>
          ) : undefined
        }
        actions={
          !showEmptyWorkbench && (
            <Button size="sm" variant="canvas-outline" onClick={onReturnToChat}>
              <MessageSquare aria-hidden="true" /> Back to chat
            </Button>
          )
        }
        readinessBelowDetails={isDesign1}
        readiness={
          showEmptyWorkbench ? null : (
            <WorkspaceReviewSummary
              controller={controller}
              snapshotStatus={snapshotStatus}
              fixedReviewHref={fixedReviewHref}
              checks={checks}
              hasChanges={hasSavedSchema ? true : authoring?.hasChanges}
              preparingSchema={preparingSchema || Boolean(schemaPreparation)}
              schemaLoading={Boolean(
                hasLocalContent ||
                  savedSchema.loading ||
                  savedSchema.error ||
                  activity.loading ||
                  (activity.enabled && !authoring) ||
                  newerDraft
              )}
              hasSavedSchema={hasSavedSchema}
              draftUnavailable={Boolean(draftLoading || draftUnavailable)}
              preparationError={
                preparationError ?? savedSchema.error ?? controller.error ?? undefined
              }
              onEdit={onReturnToChat}
              onOpenChecks={() => setPane('checks')}
              onOpen={
                authoring && matchingSnapshot
                  ? () => void prepareReview(matchingSnapshot.snapshotId)
                  : undefined
              }
              onPrepare={() => void prepareReview(false)}
            />
          )
        }
        sidebar={
          !showEmptyWorkbench &&
          subject === 'content' &&
          activeStructureRow &&
          (pane !== 'yaml' || isDesign1) ? (
            <WorkspaceReviewSelectedDetails
              activity={activity}
              candidate={candidate}
              model={structureModel}
              row={activeStructureRow}
              onRevise={() => {
                controller.prefillAssistant(`Revise ${activeStructureRow.path}: `);
                onReturnToChat();
              }}
            />
          ) : undefined
        }
      >
        {comparisonScenario ? (
          <p className={workbenchStyles.notice}>
            Compared with {comparisonScenario.label}: {comparisonScenario.operationCount} operations
            · {scenarioComparison?.differentValueCount ?? 0} value differences ·{' '}
            {scenarioComparison?.currentOnlyCount ?? 0} current-only paths ·{' '}
            {scenarioComparison?.comparisonOnlyCount ?? 0} comparison-only paths.
          </p>
        ) : null}
        {!isDesign1 && fullContentYaml ? (
          <details className={workbenchStyles.notice}>
            <summary>Complete Content YAML · Workspace r{authoring?.workspaceRevision}</summary>
            {fullContentYaml}
          </details>
        ) : null}
        {subject !== 'schema' &&
        pane === 'changes' &&
        authoringReview &&
        (structureModel.baseline.relations.length > 0 ||
          structureModel.head.relations.length > 0) ? (
          <details className={workbenchStyles.notice}>
            <summary>Base and Draft relations</summary>
            <WorkspaceReviewYaml
              base={{ relations: structureModel.baseline.relations }}
              result={{ relations: structureModel.head.relations }}
              branch={candidate.targetBranch}
              subject="Content"
              versionLabel={`workspace-r${authoring?.workspaceRevision}-relations`}
            />
          </details>
        ) : null}
        {subject === 'schema' && hasSavedSchema && savedSchema.candidate ? (
          <WorkspacePendingSchemaReview
            projectId={candidate.projectId}
            workspaceId={candidate.id}
            revision={candidate.revision}
            candidate={savedSchema.candidate}
            branch={candidate.targetBranch}
            pane={pane}
            inspectedSchema={authoring?.currentSchema ? inspectedSchema : undefined}
          />
        ) : subject === 'schema' ? (
          inspectedSchema
        ) : pane === 'rendered' ? (
          <WorkspaceRenderedReview
            model={structureModel}
            onSelectRow={setSelectedStructureRowId}
            controller={controller}
          />
        ) : comparisonStatus ? (
          comparisonStatus
        ) : isDesign1 && fullContentYaml && (showFullYaml || !hasFieldDiff) ? (
          fullContentYaml
        ) : hasFieldDiff ? (
          <WorkspaceReviewStructureView
            activeRowId={activeStructureRow?.id ?? null}
            candidate={candidate}
            checks={checks}
            modifiedLabel={formatRelativeTime(controller.candidate.updatedAt)}
            modifiedOnly={false}
            onSelectRow={setSelectedStructureRowId}
            preparing={preparing}
            query=""
            rows={structureModel.rows}
            sourceLabel={materialLabel}
            model={structureModel}
            baselineStateDigest={authoring?.basis.baseDigest}
            showYaml={pane === 'yaml'}
            snapshotStatus={snapshotStatus}
          />
        ) : (
          <div className="py-12 text-center text-sm">
            <h2>
              {authoringReview
                ? 'No field-tree changes to display'
                : 'No structured changes are prepared yet'}
            </h2>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              {authoringReview
                ? 'Use YAML or Preview to inspect the saved Content.'
                : 'Add source evidence in chat, then prepare Review to inspect the structure tree.'}
            </p>
            {committedId ? (
              <Button className="mt-4" size="sm" onClick={viewCommit}>
                View in State
              </Button>
            ) : null}
          </div>
        )}
      </WorkspaceReviewWorkbench>
      {schemaPreparation}
    </>
  );
}

function WorkspaceReviewSummary({
  controller,
  snapshotStatus,
  fixedReviewHref,
  checks,
  hasChanges,
  preparingSchema,
  schemaLoading,
  hasSavedSchema,
  draftUnavailable,
  preparationError,
  onEdit,
  onOpenChecks,
  onOpen,
  onPrepare,
}: {
  controller: WorkspaceComposeReviewController;
  snapshotStatus: DraftSnapshotStatus;
  fixedReviewHref?: string;
  checks: ReturnType<typeof changeCheckRows>;
  hasChanges: boolean | undefined;
  preparingSchema: boolean;
  schemaLoading: boolean;
  hasSavedSchema: boolean;
  draftUnavailable: boolean;
  preparationError?: string;
  onEdit: () => void;
  onOpenChecks: () => void;
  onOpen?: () => void;
  onPrepare: () => void;
}) {
  const snapshotCurrent = snapshotStatus === 'matching';
  const preparing = preparingSchema || controller.busyAction === 'review.prepare';
  const status = preparing
    ? 'Preparing review…'
    : draftUnavailable
      ? 'Waiting for the saved Draft and its comparison baseline.'
      : hasChanges === false
        ? EMPTY_WORKSPACE_REVIEW
        : snapshotStatus === 'outdated'
          ? 'The previous snapshot does not cover the current Draft, branch base, or saved Schema.'
          : snapshotStatus === 'unknown'
            ? 'The previous snapshot could not yet be matched to this Draft.'
            : snapshotCurrent
              ? 'Open the review to see its checks and decision.'
              : 'Review this draft to see its checks and decide whether to commit.';
  return (
    <section aria-label="Review readiness" className={workbenchStyles.draftChecks}>
      <div>
        <h2>
          {preparing ? (
            'Preparing review'
          ) : snapshotCurrent ? (
            'Review available'
          ) : snapshotStatus === 'outdated' ? (
            <>
              <Clock aria-hidden="true" size={15} className="inline" /> Previous snapshot outdated
            </>
          ) : snapshotStatus === 'unknown' ? (
            'Snapshot freshness unconfirmed'
          ) : (
            'Draft preview'
          )}
        </h2>
        <p aria-live="polite">{status}</p>
      </div>
      {hasSavedSchema ? (
        <p>
          Review the saved Schema candidate and any Content adjustments before adopting it into the
          draft.
        </p>
      ) : null}
      <WorkspaceReviewValidation
        checks={checks}
        running={preparing}
        prepared={snapshotCurrent}
        actions={
          <Button size="sm" variant="canvas-outline" onClick={onOpenChecks}>
            Open Run <ExternalLink aria-hidden="true" />
          </Button>
        }
      />
      {preparationError ? (
        <div role="alert">
          <p>{preparationError}</p>
          <button type="button" className="underline" onClick={onEdit}>
            Continue editing
          </button>
        </div>
      ) : null}
      <div className={workbenchStyles.draftActions}>
        {fixedReviewHref ? (
          <Button asChild size="sm">
            <NextLink
              href={fixedReviewHref}
              onClick={(event) => {
                if (
                  onOpen &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey
                ) {
                  event.preventDefault();
                  onOpen();
                }
              }}
            >
              Open review
            </NextLink>
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={fixedReviewHref ? 'canvas-outline' : 'default'}
          disabled={
            controller.isBusy ||
            preparing ||
            schemaLoading ||
            draftUnavailable ||
            hasChanges === false
          }
          onClick={onPrepare}
          type="button"
        >
          {preparing ? 'Preparing…' : fixedReviewHref ? 'Prepare new review' : 'Review changes'}
        </Button>
      </div>
    </section>
  );
}

function WorkspaceSourceTools({
  controller,
  yamlSources,
  rolesReadOnly,
}: {
  controller: WorkspaceComposeReviewController;
  rolesReadOnly: boolean;
  yamlSources: YamlMaterial[];
}) {
  const candidate = controller.candidate;
  const [view, setView] = useState<WorkspaceYOpsFlowView>('ops');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const updateArtifact = async (artifact: WorkspaceCandidate['sourceArtifact']) => {
    setSaving(true);
    setError(null);
    try {
      await controller.updateSourceArtifact(artifact);
      setView('ops');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save source selection.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--surface-app)]">
      {rolesReadOnly && yamlSources.length > 0 && (
        <p className="border-b border-[var(--stroke-divider)] bg-[var(--surface-card)] px-4 py-3 text-sm text-[var(--text-secondary)]">
          Source roles and paths are read-only for this Draft. You can still add source evidence in
          chat.
        </p>
      )}
      {yamlSources.map((source) => {
        const artifact = candidate.sourceArtifact;
        const savedPath =
          artifact?.root?.materialId === source.materialId
            ? artifact.rootPath
            : artifact?.resources.find((item) => item.materialId === source.materialId)?.path;
        return (
          <SourceArtifactRoleEditor
            artifact={artifact}
            key={JSON.stringify([source.materialId, savedPath])}
            materialId={source.materialId}
            onChange={saving || rolesReadOnly ? undefined : updateArtifact}
            source={source}
          />
        );
      })}
      {saving ? (
        <output className="px-4 py-2 text-xs text-[var(--text-secondary)]">
          Saving source selection…
        </output>
      ) : null}
      {error ? (
        <p className="px-4 py-2 text-xs text-[var(--status-error)]" role="alert">
          {error}
        </p>
      ) : null}
      {candidate.sourceArtifact?.root ? (
        <SourceTransitionTab
          active
          candidate={candidate}
          key={`${candidate.id}:${candidate.revision ?? 0}`}
          onViewChange={setView}
          view={view}
        />
      ) : rolesReadOnly && yamlSources.length ? null : (
        <output className="px-4 py-3 text-xs text-[var(--text-secondary)]">
          {yamlSources.length
            ? 'Choose a YAML material as the root configuration to review exact source changes.'
            : 'Add a YAML source in chat to configure it here.'}
        </output>
      )}
    </div>
  );
}

function ResultYamlPane({
  model,
  revision,
  changeCounts,
  branch,
  selectedRow,
  onSelectRow,
  preparing,
  snapshotStatus,
  validationReady,
}: {
  model: WorkspaceReviewStructureModel;
  revision?: number;
  changeCounts: { added: number; modified: number; removed: number };
  branch: string;
  selectedRow: WorkspaceReviewStructureRow | null;
  onSelectRow: (id: string) => void;
  preparing: boolean;
  snapshotStatus: DraftSnapshotStatus;
  validationReady: boolean;
}) {
  const lines = useMemo(() => buildStateYamlReview(model.baseline, model.head), [model]);
  const yamlText = useMemo(() => buildCanonicalStateYaml(model.head), [model.head]);
  const selectPath = useCallback(
    (path: string) => {
      const row = findWorkspaceReviewRow(model.rows, path);
      if (row) onSelectRow(row.id);
    },
    [model.rows, onSelectRow]
  );
  const statusLabel = preparing
    ? 'Preparing fixed review…'
    : !model.hasReplayContent
      ? 'Base not verified'
      : {
          matching: 'Matches the prepared snapshot',
          outdated: 'Previous snapshot applies to a different version',
          unknown: 'Snapshot freshness unconfirmed',
          none: 'Draft preview',
        }[snapshotStatus];

  return (
    <WorkspaceReviewCodeView
      changeCounts={changeCounts}
      branch={branch}
      rootKey={revision === undefined ? 'workspace-draft' : `workspace-draft-r${revision}`}
      validationReady={validationReady}
      yamlText={yamlText}
      review={{
        lines,
        selectedPath: selectedRow?.path,
        onSelectPath: selectPath,
        statusLabel: `Saved Draft · ${statusLabel} · Field-tree projection`,
      }}
    />
  );
}

interface WorkspaceReviewStructureModel {
  baseline: SemanticContent;
  head: SemanticContent;
  hasReplayContent: boolean;
  rootKey: string;
  rows: WorkspaceReviewStructureRow[];
}

function findWorkspaceReviewRow(rows: WorkspaceReviewStructureRow[], path: string) {
  return (
    rows.find((row) => row.path === path) ??
    rows.reduce<WorkspaceReviewStructureRow | null>((nearest, row) => {
      if (!path.startsWith(`${row.path}/`)) return nearest;
      return !nearest || row.path.length > nearest.path.length ? row : nearest;
    }, null)
  );
}

function WorkspaceReviewSelectedDetails({
  onRevise,
  activity,
  candidate,
  model,
  row,
}: {
  activity: ReturnType<typeof useComposeActivity>;
  candidate: WorkspaceCandidate;
  model: WorkspaceReviewStructureModel;
  row: WorkspaceReviewStructureRow;
  onRevise: () => void;
}) {
  const before = readStatePointValue(model.baseline, row.path);
  const after = readStatePointValue(model.head, row.path);
  const current = after.exists ? (after.value as TransitionProtocolValue) : undefined;
  const previous = before.exists ? (before.value as TransitionProtocolValue) : undefined;
  const matchesBase = before.exists === after.exists && composeValuesEqual(previous, current);
  const matchingAuthoring =
    activity.view?.workspaceRevision === candidate.revision ? activity.view : null;
  const action = matchingAuthoring
    ? activity.actions?.find((entry) =>
        (activity.cards?.[entry.actionId] ?? []).some((card) => {
          const path = authoringSemanticPath(card.path) ?? card.path;
          return (
            row.path === path ||
            (!matchesBase &&
              (path === 'content' ||
                row.path.startsWith(`${path}/`) ||
                path.startsWith(`${row.path}/`)))
          );
        })
      )
    : undefined;
  const title =
    current &&
    typeof current === 'object' &&
    !Array.isArray(current) &&
    typeof current.title === 'string' &&
    current.title.trim()
      ? current.title
      : row.key;
  const version = matchingAuthoring
    ? `Content r${matchingAuthoring.compositionRevision}`
    : `Workspace r${candidate.revision ?? '—'}`;

  return (
    <section aria-label="Selected review Details" className={workbenchStyles.selectedDetails}>
      <header className={workbenchStyles.selectedDetailsHeader}>
        <h2>Details</h2>
      </header>
      <ComposeChangeContext
        title={title}
        path={row.path}
        revisionLabel={version}
        current={current}
        showCurrentValue={matchesBase}
        unknown={false}
        comparison={{ before: previous, after: current }}
        comparisonLabel={`Whole draft · Base → ${version}`}
        matchesBase={matchesBase}
      />
      {action ? (
        <details className={workbenchStyles.selectedDetailsReason}>
          <summary>Latest action · A{action.sequence}</summary>
          <ComposeChangeReason
            reason={action.reason ?? ''}
            actor={action.actor.id}
            channel={action.channel}
            timestamp={action.publishedAt}
            action={action}
            contextLabel={`Latest saved action affecting this path · A${action.sequence}. YOps describes the whole action.`}
          />
        </details>
      ) : (
        <p className={workbenchStyles.selectedDetailsUnavailable}>
          {matchesBase
            ? 'This path matches Base; no saved action is attributed to it.'
            : 'Saved action details are unavailable for this path in the loaded history.'}
        </p>
      )}
      <div className={workbenchStyles.fieldActions}>
        <Button size="sm" variant="canvas-outline" onClick={onRevise}>
          <Sparkles aria-hidden="true" /> Ask AI to revise
        </Button>
      </div>
    </section>
  );
}

export interface WorkspaceReviewStructureRow extends StatePointRow {
  childCount?: number;
  collapseByDefault?: boolean;
  diff?: WorkspaceReviewDiffMeta;
  parentPath: string | null;
  removedFromParent?: boolean;
}

interface WorkspaceReviewDiffMeta {
  afterValue: string;
  beforeValue: string;
  count: number;
  evidence?: string;
  evidenceSource?: string;
  exact: boolean;
  kind: StructuredDiffKind;
  op: string;
  reason: string;
  summary: string;
}

type WorkspaceReviewDiffChange = StructuredDiffChange & { path: string };

function WorkspaceRenderedReview({
  model,
  onSelectRow,
  controller,
}: {
  model: WorkspaceReviewStructureModel;
  onSelectRow: (id: string) => void;
  controller: WorkspaceComposeReviewController;
}) {
  return (
    <section aria-label="Rendered result">
      {controller.error ? <p role="alert">{controller.error}</p> : null}
      <WorkspaceReviewContentPreview
        value={{ domain: 't3x.dev/semantic-content', version: 1, content: model.head }}
        onSelect={(path) => {
          const row = findWorkspaceReviewRow(model.rows, authoringSemanticPath(path) ?? path);
          if (row) onSelectRow(row.id);
        }}
      />
    </section>
  );
}

function WorkspaceReviewStructureView({
  activeRowId,
  candidate,
  checks,
  modifiedLabel,
  modifiedOnly,
  onSelectRow,
  preparing,
  query,
  rows,
  sourceLabel,
  showYaml,
  model,
  snapshotStatus,
  baselineStateDigest,
}: {
  activeRowId: string | null;
  candidate: WorkspaceCandidate;
  checks: ReturnType<typeof changeCheckRows>;
  modifiedLabel: string;
  modifiedOnly: boolean;
  onSelectRow: (rowId: string) => void;
  preparing: boolean;
  query: string;
  rows: WorkspaceReviewStructureRow[];
  sourceLabel: string;
  showYaml: boolean;
  model: WorkspaceReviewStructureModel;
  snapshotStatus: DraftSnapshotStatus;
  baselineStateDigest?: string;
}) {
  const changedRows = useMemo(() => rows.filter((row) => row.diff?.exact), [rows]);
  const selectedRow =
    (activeRowId ? rows.find((row) => row.id === activeRowId) : null) ??
    rows.find((row) => row.diff?.exact) ??
    rows.find((row) => row.diff) ??
    rows[0] ??
    null;
  const changeCounts = { added: 0, modified: 0, removed: 0 };
  for (const row of changedRows) changeCounts[row.diff!.kind] += 1;

  return (
    <section
      aria-label="Workspace review structure"
      className={cn(diffStyles.surface, diffStyles.reference)}
    >
      <div className={diffStyles.reviewBody}>
        <div className={diffStyles.mainColumn}>
          {!showYaml ? (
            <header className={diffStyles.toolbar}>
              <div className={diffStyles.diffHeading}>
                <h1>Structure diff</h1>
                <p>
                  <WorkspaceReviewBaseline
                    commitHash={candidate.baseCommitHash}
                    stateDigest={baselineStateDigest}
                    available={model.hasReplayContent}
                    empty={
                      model.baseline.trees.length === 0 && model.baseline.relations?.length === 0
                    }
                  />{' '}
                  compared with Workspace draft{' '}
                  <code>
                    {candidate.revision === undefined
                      ? 'revision unknown'
                      : `r${candidate.revision}`}
                  </code>
                </p>
              </div>
              <div className={diffStyles.counts}>
                <span className={diffStyles.added}>
                  <Plus aria-hidden="true" />
                  {changeCounts.added} added
                </span>
                <span className={diffStyles.modified}>
                  <svg aria-hidden="true" viewBox="0 0 24 24">
                    <path d="M4 12c4-4 4 4 8 0s4 4 8 0" />
                  </svg>
                  {changeCounts.modified} modified
                </span>
                <span className={diffStyles.removed}>
                  <Minus aria-hidden="true" />
                  {changeCounts.removed} removed
                </span>
              </div>
            </header>
          ) : null}
          {showYaml ? (
            <ResultYamlPane
              changeCounts={changeCounts}
              branch={candidate.targetBranch}
              model={model}
              revision={candidate.revision}
              onSelectRow={onSelectRow}
              preparing={preparing}
              selectedRow={selectedRow}
              snapshotStatus={snapshotStatus}
              validationReady={
                snapshotStatus === 'matching' &&
                checks.some((check) => check.id === 'validation' && check.status === 'passed')
              }
            />
          ) : (
            <WorkspaceReviewStructureTree
              reference
              activeRowId={selectedRow?.id ?? null}
              modifiedLabel={modifiedLabel}
              modifiedOnly={modifiedOnly}
              onSelectRow={onSelectRow}
              query={query}
              rows={rows}
            />
          )}
          <details className={workbenchStyles.selection}>
            <summary>Selected change · source and actions</summary>
            <WorkspaceReviewNodeInspector
              candidate={candidate}
              selectedRow={selectedRow}
              sourceLabel={sourceLabel}
            />
          </details>
        </div>
      </div>
    </section>
  );
}

function ReviewDiffColumns() {
  return (
    <>
      <colgroup>
        <col style={{ width: '40%' }} />
        <col style={{ width: '30%' }} />
        <col style={{ width: '30%' }} />
      </colgroup>
      <thead>
        <tr>
          <th>Field</th>
          <th>Before</th>
          <th>After</th>
        </tr>
      </thead>
    </>
  );
}

export function WorkspaceReviewStructureTree({
  reference = false,
  activeRowId,
  expansionRequest,
  modifiedLabel,
  modifiedOnly = false,
  onSelectRow,
  query = '',
  rows,
}: {
  reference?: boolean;
  activeRowId: string | null;
  expansionRequest?: { id: number; mode: 'all' | 'none' } | null;
  modifiedLabel: string;
  modifiedOnly?: boolean;
  onSelectRow: (rowId: string) => void;
  query?: string;
  rows: WorkspaceReviewStructureRow[];
}) {
  const [expansionOverrides, setExpansionOverrides] = useState<Record<string, boolean>>({});
  const filtering = query.trim().length > 0 || modifiedOnly;
  const visibleRows = useMemo(() => {
    if (filtering) return filterWorkspaceReviewStructureRows(rows, query, modifiedOnly);
    return filterCollapsedWorkspaceReviewRows(rows, (row) =>
      isWorkspaceReviewRowExpanded(row, expansionOverrides)
    );
  }, [expansionOverrides, filtering, modifiedOnly, query, rows]);
  const toggleRow = useCallback((row: WorkspaceReviewStructureRow) => {
    setExpansionOverrides((current) => ({
      ...current,
      [row.id]: !isWorkspaceReviewRowExpanded(row, current),
    }));
  }, []);
  useEffect(() => {
    if (!expansionRequest) return;
    setExpansionOverrides(
      Object.fromEntries(
        rows.filter((row) => row.expandable).map((row) => [row.id, expansionRequest.mode === 'all'])
      )
    );
  }, [expansionRequest, rows]);

  const table = (
    <table
      className={cn(diffStyles.tree, reference ? diffStyles.referenceTree : diffStyles.historyTree)}
    >
      {reference ? (
        <ReviewDiffColumns />
      ) : (
        <>
          <colgroup>
            <col className="w-[29%]" />
            <col className="w-[34%]" />
            <col />
            <col className="w-[108px]" />
          </colgroup>
          <thead className={diffStyles.treeHeader}>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Value</th>
              <th scope="col">Auto-generated summary</th>
              <th scope="col">Commit date</th>
            </tr>
          </thead>
        </>
      )}
      <tbody>
        {visibleRows.map((row) => (
          <WorkspaceReviewStructureTableRow
            reference={reference}
            expanded={filtering || isWorkspaceReviewRowExpanded(row, expansionOverrides)}
            key={row.id}
            modifiedLabel={modifiedLabel}
            onSelect={() => onSelectRow(row.id)}
            onToggle={() => toggleRow(row)}
            row={row}
            selected={activeRowId === row.id}
          />
        ))}
      </tbody>
    </table>
  );
  return reference ? (
    <section className={diffStyles.treePane} aria-label="Workspace structure rows">
      {table}
    </section>
  ) : (
    <StateScrollArea horizontal className={diffStyles.treePane} label="Structure diff rows">
      {table}
    </StateScrollArea>
  );
}

function WorkspaceReviewStructureTableRow({
  reference,
  expanded,
  modifiedLabel,
  onSelect,
  onToggle,
  row,
  selected,
}: {
  reference?: boolean;
  expanded: boolean;
  modifiedLabel: string;
  onSelect: () => void;
  onToggle: () => void;
  row: WorkspaceReviewStructureRow;
  selected: boolean;
}) {
  return (
    <tr
      aria-selected={selected}
      className={cn(
        'group cursor-pointer text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]/45',
        diffStyles.treeRow,
        row.expandable && diffStyles.parentRow,
        row.diff?.exact && row.diff.kind === 'modified' && diffStyles.modifiedRow,
        selected && diffStyles.selectedRow
      )}
      data-parent={row.expandable ? 'true' : undefined}
      data-diff-exact={row.diff?.exact ? 'true' : undefined}
      data-diff-kind={row.diff?.kind}
      data-selected={selected ? 'true' : undefined}
      onClick={() => {
        onSelect();
        if (row.expandable) onToggle();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onSelect();
        if (row.expandable) onToggle();
      }}
      tabIndex={0}
    >
      <td className="sticky left-0 z-10 border-b border-[var(--stroke-divider)] bg-inherit py-0 pl-[18px] pr-4">
        <span
          className={diffStyles.fieldCell}
          style={{
            backgroundImage:
              row.depth > 0 && !reference
                ? 'repeating-linear-gradient(to right, transparent 0 9px, var(--stroke-default) 9px 10px, transparent 10px 28px)'
                : undefined,
            backgroundRepeat: 'no-repeat',
            backgroundSize: `${String(row.depth * (reference ? 20 : 28))}px 100%`,
            paddingLeft: row.depth * (reference ? 20 : 28),
          }}
        >
          {row.depth > 0 ? (
            <span
              aria-hidden="true"
              className={diffStyles.treeElbow}
              style={{ left: row.depth * (reference ? 20 : 28) - 18 }}
            />
          ) : null}
          {row.expandable ? (
            <button
              aria-expanded={expanded}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${row.key}`}
              className="-m-1 inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40"
              onClick={(event) => {
                event.stopPropagation();
                onSelect();
                onToggle();
              }}
              type="button"
            >
              {expanded ? (
                <ChevronDown aria-hidden="true" className="size-4" />
              ) : (
                <ChevronRight aria-hidden="true" className="size-4" />
              )}
            </button>
          ) : null}
          {reference && !row.expandable ? (
            <FileText aria-hidden="true" className={diffStyles.scalarIcon} />
          ) : null}
          {row.expandable ? (
            <BoxIcon
              aria-hidden="true"
              className={cn('size-4 shrink-0', diffStyles.objectIcon)}
              strokeWidth={2}
            />
          ) : null}
          <span
            className={cn(
              diffStyles.fieldKey,
              row.expandable && diffStyles.parentKey,
              workspaceReviewMachineKey(row.key) && diffStyles.machineKey
            )}
            title={row.path}
          >
            {row.key}
          </span>
        </span>
      </td>
      {reference &&
      row.diff?.exact &&
      (row.diff.kind === 'added' || row.diff.kind === 'removed') ? (
        <td className={diffStyles.referenceValue} colSpan={2}>
          <small>{row.diff.kind === 'added' ? '+ Added' : '− Removed'}</small>{' '}
          {row.diff.kind === 'added' ? (
            <ins>{row.diff.afterValue}</ins>
          ) : (
            <del>{row.diff.beforeValue}</del>
          )}
        </td>
      ) : reference ? (
        <>
          <td className={diffStyles.referenceValue}>
            {row.diff?.exact && row.diff.kind === 'added' ? (
              <span className={diffStyles.empty}>—</span>
            ) : row.expandable && !row.diff?.exact ? (
              ''
            ) : row.diff?.exact ? (
              <del>{row.diff.beforeValue}</del>
            ) : row.value === '-' ? (
              <span className={diffStyles.empty}>empty</span>
            ) : (
              row.value
            )}
          </td>
          <td className={diffStyles.referenceValue}>
            {row.diff?.exact && row.diff.kind === 'removed' ? (
              <span className={diffStyles.empty}>—</span>
            ) : row.expandable && !row.diff?.exact ? (
              ''
            ) : row.diff?.exact ? (
              <ins>{row.diff.afterValue}</ins>
            ) : row.value === '-' ? (
              <span className={diffStyles.empty}>empty</span>
            ) : (
              row.value
            )}
          </td>
        </>
      ) : (
        <>
          <td className={diffStyles.valueCell}>
            <WorkspaceReviewValueCell row={row} />
          </td>
          <td className={diffStyles.summaryCell}>{row.diff?.summary ?? '—'}</td>
          <td className={diffStyles.changedCell}>{row.diff?.exact ? modifiedLabel : '—'}</td>
        </>
      )}
    </tr>
  );
}

function WorkspaceReviewValueCell({ row }: { row: WorkspaceReviewStructureRow }) {
  if (row.diff?.exact && row.diff.kind === 'modified') {
    return (
      <span className={diffStyles.changedValue}>
        <WorkspaceReviewDiffMarker kind={row.diff.kind} />
        <span className={diffStyles.valueStack}>
          <span className={cn(diffStyles.valueLine, diffStyles.before)}>
            {row.diff.beforeValue}
          </span>
          <span className={cn(diffStyles.valueLine, diffStyles.after)}>{row.diff.afterValue}</span>
        </span>
      </span>
    );
  }
  if (row.diff?.exact && row.diff.kind === 'removed') {
    return (
      <span className={diffStyles.changedValue}>
        <WorkspaceReviewDiffMarker kind={row.diff.kind} />
        <span className={cn(diffStyles.valueLine, diffStyles.before)}>{row.diff.beforeValue}</span>
      </span>
    );
  }
  if (row.diff?.exact && row.diff.kind === 'added') {
    return (
      <span className={diffStyles.changedValue}>
        <WorkspaceReviewDiffMarker kind={row.diff.kind} />
        <span className={cn(diffStyles.valueLine, diffStyles.after)}>{row.diff.afterValue}</span>
      </span>
    );
  }
  return (
    <span className={diffStyles.plainValue} title={row.value}>
      {row.value === '-' ? '' : row.value}
    </span>
  );
}

function WorkspaceReviewDiffMarker({ kind }: { kind: StructuredDiffKind }) {
  return (
    <span aria-hidden="true" className={cn(diffStyles.diffMarker, diffStyles[kind])}>
      {kind === 'modified' ? (
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M4 12c4-4 4 4 8 0s4 4 8 0" />
        </svg>
      ) : kind === 'added' ? (
        <Plus />
      ) : (
        <Minus />
      )}
    </span>
  );
}

function WorkspaceReviewNodeInspector({
  candidate,
  selectedRow,
  sourceLabel,
}: {
  candidate: WorkspaceCandidate;
  selectedRow: WorkspaceReviewStructureRow | null;
  sourceLabel: string;
}) {
  const source = selectedRow
    ? workspaceReviewSourceDisplay(candidate, selectedRow, sourceLabel)
    : { href: null, label: sourceLabel };
  return (
    <aside aria-label="Workspace selected change" className={diffStyles.inspector}>
      <WorkspaceReviewChangeReviewPanel row={selectedRow} source={source} />
    </aside>
  );
}

function WorkspaceReviewChangeReviewPanel({
  row,
  source,
}: {
  row: WorkspaceReviewStructureRow | null;
  source: { href: string | null; label: string };
}) {
  if (!row) {
    return <div className={diffStyles.card}>No state point selected.</div>;
  }
  const beforeValue = workspaceReviewBeforeValue(row);
  const resultValue = workspaceReviewResultValue(row);
  const copyPath = () => {
    if (navigator.clipboard) void navigator.clipboard.writeText(row.path);
  };

  return (
    <section className={diffStyles.card} aria-label="Selected change">
      <header className={diffStyles.cardHeader}>
        <h2>Selected change</h2>
        <button className={diffStyles.copyButton} onClick={copyPath} type="button">
          <Copy aria-hidden="true" className="size-3.5" /> Copy path
        </button>
      </header>
      <div className={diffStyles.changeContent}>
        <code className={diffStyles.path} title={row.path}>
          {row.path.split('/').filter(Boolean).join('.')}
        </code>
        <span
          className={cn(
            diffStyles.badge,
            workspaceReviewDiffBadgeClass(row.diff?.kind ?? 'modified')
          )}
        >
          {workspaceReviewDiffSymbol(row.diff?.kind ?? 'modified')} {workspaceReviewKindLabel(row)}
        </span>
        <div className={diffStyles.field}>
          <span className={diffStyles.fieldLabel}>Before</span>
          <div className={cn(diffStyles.fieldValue, diffStyles.before)}>{beforeValue}</div>
        </div>
        <div className={diffStyles.field}>
          <span className={diffStyles.fieldLabel}>After</span>
          <div className={cn(diffStyles.fieldValue, diffStyles.after)}>{resultValue}</div>
        </div>
        <p className={diffStyles.why}>
          <strong>Why</strong>
          {workspaceReviewEffectText(row)}
        </p>
        <span className={diffStyles.fieldLabel}>Source</span>
        {source.href ? (
          <NextLink className={diffStyles.source} href={source.href}>
            <FileText aria-hidden="true" className="size-4 shrink-0 text-[var(--source)]" />
            <span>{source.label}</span>
          </NextLink>
        ) : (
          <div className={diffStyles.source}>
            <FileText aria-hidden="true" className="size-4 shrink-0 text-[var(--source)]" />
            <span>{source.label}</span>
          </div>
        )}
      </div>
    </section>
  );
}

function buildWorkspaceReviewStructureModel(
  candidate: WorkspaceCandidate,
  review: WorkspaceComposeReviewController['review']
): WorkspaceReviewStructureModel {
  const content = buildWorkspaceReviewContent(candidate, review);
  const operations = workspaceDraftOperationsToStateOperations(candidate.yopsDraft.operations);
  const rows = buildStatePointRows(content.head, {
    gaps: candidate.schemaReview.gaps.map((path) => ({ path })),
    operations,
  });
  const hasReplayContent = Boolean(
    review.deterministicValidation?.baselineTrees &&
      (review.content?.trees || review.deterministicValidation?.previewTrees)
  );
  const diffChanges = hasReplayContent
    ? buildStructuredStateDiff({
        baseline: content.baseline,
        head: content.head,
        includeEmptyArrayParent: true,
        workspace: candidate,
      })
    : [];

  return {
    baseline: content.baseline,
    head: content.head,
    hasReplayContent: Boolean(
      review.deterministicValidation?.baselineTrees &&
        (review.content?.trees || review.deterministicValidation?.previewTrees)
    ),
    rootKey: content.rootKey,
    rows: buildWorkspaceReviewStructureRows(rows, diffChanges),
  };
}

function buildWorkspaceReviewContent(
  candidate: WorkspaceCandidate,
  review: WorkspaceComposeReviewController['review']
): { baseline: SemanticContent; head: SemanticContent; rootKey: string } {
  const rootKey = workspaceReviewRootKey(candidate);
  const validation = review.deterministicValidation;
  const reviewContent = review.content;
  if (validation?.baselineTrees && (reviewContent?.trees || validation.previewTrees)) {
    return {
      baseline: workspaceReviewSemanticContent(
        validation.baselineTrees,
        validation.baselineRelations
      ),
      head: workspaceReviewSemanticContent(
        reviewContent?.trees ?? validation.previewTrees ?? validation.baselineTrees,
        reviewContent?.relations ?? validation.previewRelations ?? validation.baselineRelations
      ),
      rootKey,
    };
  }

  return buildWorkspaceDraftReviewContent(candidate, rootKey);
}

interface WorkspaceReviewTreeNode {
  children: WorkspaceReviewTreeNode[];
  key: string;
  slots: Record<string, unknown>;
}

function buildWorkspaceDraftReviewContent(
  candidate: WorkspaceCandidate,
  rootKey: string
): { baseline: SemanticContent; head: SemanticContent; rootKey: string } {
  const baselineRoot = workspaceReviewRootNode(rootKey, candidate.title);
  const headRoot = workspaceReviewRootNode(rootKey, candidate.title);

  for (const field of candidate.schemaCandidate.fields) {
    addWorkspaceReviewField(baselineRoot, field);
    addWorkspaceReviewField(headRoot, field);
  }

  for (const operation of candidate.yopsDraft.operations) {
    applyWorkspaceReviewOperation(baselineRoot, headRoot, operation);
  }

  return {
    baseline: workspaceReviewSemanticContent([baselineRoot], []),
    head: workspaceReviewSemanticContent([headRoot], []),
    rootKey,
  };
}

function workspaceReviewSemanticContent(trees: unknown[], relations: unknown[]): SemanticContent {
  return { relations, trees } as SemanticContent;
}

function workspaceReviewRootNode(rootKey: string, title: string): WorkspaceReviewTreeNode {
  return {
    children: [],
    key: rootKey,
    slots: title.trim() ? { title } : {},
  };
}

function addWorkspaceReviewField(
  root: WorkspaceReviewTreeNode,
  field: WorkspaceSchemaCandidateField
) {
  const path = normalizeWorkspaceReviewPath(field.path, root.key);
  const segments = path.split('/').filter(Boolean);
  if (segments.length < 2) return;

  const hasChildren = Boolean(field.children?.length);
  const parentSegments = hasChildren ? segments : segments.slice(0, -1);
  ensureWorkspaceReviewPath(root, parentSegments.slice(1));

  if (!hasChildren && field.status !== 'missing') {
    const value = field.value ?? '';
    setWorkspaceReviewSlot(root, path, value);
  }

  for (const child of field.children ?? []) addWorkspaceReviewField(root, child);
}

function applyWorkspaceReviewOperation(
  baselineRoot: WorkspaceReviewTreeNode,
  headRoot: WorkspaceReviewTreeNode,
  operation: WorkspaceYOpsDraftOperation
) {
  const normalizedPath = normalizeWorkspaceReviewPath(operation.path, headRoot.key);
  const targetPath = normalizedPath.replace(/\/-$/, '');
  const appendsToArray = normalizedPath.endsWith('/-') || /^(add|append)$/i.test(operation.op);
  const removesValue = isRemovalOperation(operation.op);

  if (removesValue) {
    setWorkspaceReviewSlot(baselineRoot, targetPath, operation.beforeValue ?? operation.summary);
    deleteWorkspaceReviewSlot(headRoot, targetPath);
    return;
  }

  if (
    operation.beforeValue === undefined ||
    isEmptyWorkspaceReviewBaseline(operation.beforeValue)
  ) {
    deleteWorkspaceReviewSlot(baselineRoot, targetPath);
  } else if (appendsToArray) {
    setWorkspaceReviewSlot(baselineRoot, targetPath, workspaceReviewArrayBaseline(operation));
  } else {
    setWorkspaceReviewSlot(baselineRoot, targetPath, operation.beforeValue);
  }

  const resultValue = operation.afterValue ?? operation.summary;
  if (appendsToArray) {
    const baselineItems = workspaceReviewArrayBaseline(operation);
    setWorkspaceReviewSlot(headRoot, targetPath, [...baselineItems, resultValue]);
    return;
  }

  setWorkspaceReviewSlot(headRoot, targetPath, resultValue);
}

function workspaceReviewArrayBaseline(
  operation: WorkspaceYOpsDraftOperation
): WorkspaceYOpsValue[] {
  const beforeValue = operation.beforeValue;
  if (beforeValue === undefined || isEmptyWorkspaceReviewBaseline(beforeValue)) return [];
  return Array.isArray(beforeValue) ? beforeValue : [beforeValue];
}

function ensureWorkspaceReviewPath(
  root: WorkspaceReviewTreeNode,
  segments: string[]
): WorkspaceReviewTreeNode {
  let node = root;
  for (const segment of segments) {
    node = ensureWorkspaceReviewChild(node, segment);
  }
  return node;
}

function ensureWorkspaceReviewChild(
  node: WorkspaceReviewTreeNode,
  key: string
): WorkspaceReviewTreeNode {
  const existing = node.children.find((child) => child.key === key);
  if (existing) return existing;
  const child = { children: [], key, slots: {} };
  node.children.push(child);
  return child;
}

function setWorkspaceReviewSlot(
  root: WorkspaceReviewTreeNode,
  path: string,
  value: WorkspaceYOpsValue
) {
  const segments = path.split('/').filter(Boolean);
  if (segments[0] !== root.key || segments.length < 2) return;
  const slotKey = segments.at(-1);
  if (!slotKey) return;
  const node = ensureWorkspaceReviewPath(root, segments.slice(1, -1));
  node.slots[slotKey] = value;
}

function deleteWorkspaceReviewSlot(root: WorkspaceReviewTreeNode, path: string) {
  const segments = path.split('/').filter(Boolean);
  if (segments[0] !== root.key || segments.length < 2) return;
  const slotKey = segments.at(-1);
  if (!slotKey) return;
  const node = ensureWorkspaceReviewPath(root, segments.slice(1, -1));
  delete node.slots[slotKey];
}

function isEmptyWorkspaceReviewBaseline(value: WorkspaceYOpsValue): boolean {
  if (value === null) return true;
  if (typeof value === 'string') return !value.trim() || /^no\b/i.test(value);
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

export function buildWorkspaceReviewStructureRows(
  rows: StatePointRow[],
  diffChanges: StructuredDiffChange[]
): WorkspaceReviewStructureRow[] {
  const normalizedChanges: WorkspaceReviewDiffChange[] = [];
  const addChange = (change: StructuredDiffChange) => {
    normalizedChanges.push({
      ...change,
      path: stateAddress(change.structurePath ?? change.path),
    });
    change.children?.forEach(addChange);
  };
  diffChanges.forEach(addChange);
  const baseRows = rows.map((row) => ({
    ...row,
    parentPath: parentWorkspaceReviewPath(row.path),
  }));
  const rowsWithRemoved = insertRemovedWorkspaceReviewRows(baseRows, normalizedChanges);
  const annotatedRows = annotateWorkspaceReviewRowsWithDiff(rowsWithRemoved, normalizedChanges);
  return annotateWorkspaceReviewChildCounts(annotatedRows);
}

function insertRemovedWorkspaceReviewRows(
  rows: WorkspaceReviewStructureRow[],
  diffChanges: WorkspaceReviewDiffChange[]
): WorkspaceReviewStructureRow[] {
  const existingIds = new Set(rows.map((row) => row.id));
  const rowByPath = new Map(rows.map((row) => [row.path, row]));
  const removedRowsByParent = new Map<string | null, WorkspaceReviewStructureRow[]>();

  diffChanges.forEach((change, index) => {
    if (change.kind !== 'removed' || rowByPath.has(change.path)) return;
    const parentPath = nearestWorkspaceReviewParentPath(change.path, rowByPath);
    const parentRow = parentPath ? rowByPath.get(parentPath) : undefined;
    const key = change.path.split('/').filter(Boolean).at(-1) ?? change.path;
    const removedRow: WorkspaceReviewStructureRow = {
      depth: parentRow ? parentRow.depth + 1 : 0,
      expandable: false,
      id: `removed:${change.path}:${String(index)}`,
      issueCount: 0,
      key,
      parentPath,
      path: change.path,
      removedFromParent: true,
      sourceOp: change.op,
      status: 'changed',
      statusLabel: 'removed',
      type: 'removed',
      value: change.beforeValue,
      diff: workspaceReviewDiffMeta(change, true),
    };
    if (existingIds.has(removedRow.id)) return;
    existingIds.add(removedRow.id);
    const siblings = removedRowsByParent.get(parentPath) ?? [];
    siblings.push(removedRow);
    removedRowsByParent.set(parentPath, siblings);
  });

  if (removedRowsByParent.size === 0) return rows;

  const result: WorkspaceReviewStructureRow[] = [];
  for (const row of rows) {
    result.push(row);
    const removedChildren = removedRowsByParent.get(row.path);
    if (removedChildren) result.push(...removedChildren);
  }

  const detachedRemovedRows = removedRowsByParent.get(null);
  if (detachedRemovedRows) result.push(...detachedRemovedRows);
  return result;
}

function annotateWorkspaceReviewRowsWithDiff(
  rows: WorkspaceReviewStructureRow[],
  diffChanges: WorkspaceReviewDiffChange[]
): WorkspaceReviewStructureRow[] {
  const exactChangeByPath = new Map<string, WorkspaceReviewDiffChange>();
  for (const change of diffChanges) {
    if (!exactChangeByPath.has(change.path)) exactChangeByPath.set(change.path, change);
  }

  return rows.map((row) => {
    const exactChange = row.diff ? null : exactChangeByPath.get(row.path);
    if (exactChange) return { ...row, diff: workspaceReviewDiffMeta(exactChange, true) };
    if (row.diff) return row;

    const addedParent = diffChanges.find(
      (change) => change.kind === 'added' && row.path.startsWith(`${change.path}/`)
    );
    if (addedParent)
      return {
        ...row,
        diff: {
          ...workspaceReviewDiffMeta(addedParent, true),
          beforeValue: '—',
          afterValue: row.value,
        },
      };

    const childChanges = diffChanges.filter((change) => change.path.startsWith(`${row.path}/`));
    if (childChanges.length === 0) return row;
    return { ...row, diff: aggregateWorkspaceReviewDiffMeta(childChanges) };
  });
}

function annotateWorkspaceReviewChildCounts(
  rows: WorkspaceReviewStructureRow[]
): WorkspaceReviewStructureRow[] {
  const childCounts = new Map<string, number>();
  for (const row of rows) {
    if (!row.parentPath) continue;
    childCounts.set(row.parentPath, (childCounts.get(row.parentPath) ?? 0) + 1);
  }
  return rows.map((row) => ({
    ...row,
    childCount: childCounts.get(row.path),
  }));
}

function workspaceReviewDiffMeta(
  change: WorkspaceReviewDiffChange,
  exact: boolean
): WorkspaceReviewDiffMeta {
  return {
    afterValue: change.afterValue,
    beforeValue: change.beforeValue,
    count: 1,
    evidence: change.evidence,
    evidenceSource: change.evidenceSource,
    exact,
    kind: change.kind,
    op: change.op,
    reason: change.reason,
    summary: change.summary,
  };
}

function aggregateWorkspaceReviewDiffMeta(
  changes: WorkspaceReviewDiffChange[]
): WorkspaceReviewDiffMeta {
  const kind = aggregateWorkspaceReviewDiffKind(changes);
  return {
    afterValue: '',
    beforeValue: '',
    count: changes.length,
    evidence: aggregateWorkspaceReviewValue(changes.map((change) => change.evidence)),
    evidenceSource: aggregateWorkspaceReviewValue(changes.map((change) => change.evidenceSource)),
    exact: false,
    kind,
    op: '',
    reason: '',
    summary: `${String(changes.length)} changed path${changes.length === 1 ? '' : 's'}`,
  };
}

function aggregateWorkspaceReviewDiffKind(
  changes: WorkspaceReviewDiffChange[]
): StructuredDiffKind {
  const kinds = new Set(changes.map((change) => change.kind));
  if (kinds.size === 1) return changes[0]?.kind ?? 'modified';
  return 'modified';
}

function filterWorkspaceReviewStructureRows(
  rows: WorkspaceReviewStructureRow[],
  query: string,
  modifiedOnly: boolean
): WorkspaceReviewStructureRow[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized && !modifiedOnly) return rows;

  const rowById = new Map(rows.map((row) => [row.id, row]));
  const includedIds = new Set<string>();
  for (const row of rows) {
    const matchesQuery =
      !normalized ||
      [row.path, row.key, row.type, row.value, row.statusLabel].some((value) =>
        value.toLowerCase().includes(normalized)
      );
    const matchesChange = !modifiedOnly || Boolean(row.diff);
    if (!matchesQuery || !matchesChange) continue;

    includedIds.add(row.id);
    let ancestorPath = row.parentPath;
    while (ancestorPath) {
      includedIds.add(ancestorPath);
      ancestorPath = rowById.get(ancestorPath)?.parentPath ?? null;
    }
  }

  return rows.filter((row) => includedIds.has(row.id));
}

function filterCollapsedWorkspaceReviewRows(
  rows: WorkspaceReviewStructureRow[],
  isExpanded: (row: WorkspaceReviewStructureRow) => boolean
): WorkspaceReviewStructureRow[] {
  const rowById = new Map(rows.map((row) => [row.id, row]));
  return rows.filter((row) => {
    let ancestorPath = row.parentPath;
    while (ancestorPath) {
      const ancestor = rowById.get(ancestorPath);
      if (ancestor?.expandable && !isExpanded(ancestor)) return false;
      ancestorPath = ancestor?.parentPath ?? null;
    }
    return true;
  });
}

function isWorkspaceReviewRowExpanded(
  row: WorkspaceReviewStructureRow,
  overrides: Record<string, boolean>
): boolean {
  if (overrides[row.id] !== undefined) return overrides[row.id];
  if (row.collapseByDefault) return false;
  return row.depth < 2 || Boolean(row.diff);
}

function nearestWorkspaceReviewParentPath(
  path: string,
  rowByPath: Map<string, WorkspaceReviewStructureRow>
): string | null {
  let parentPath = parentWorkspaceReviewPath(path);
  while (parentPath) {
    if (rowByPath.has(parentPath)) return parentPath;
    parentPath = parentWorkspaceReviewPath(parentPath);
  }
  return null;
}

function parentWorkspaceReviewPath(path: string): string | null {
  const separatorIndex = path.lastIndexOf('/');
  return separatorIndex < 0 ? null : path.slice(0, separatorIndex);
}

function normalizeWorkspaceReviewPath(path: string, rootKey: string): string {
  const segments = path
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/$/, '')
    .split(/[./]+/)
    .map((segment) => toWorkspaceReviewKey(segment))
    .filter(Boolean);
  if (segments[0] === rootKey) return segments.join('/');
  return [rootKey, ...segments].join('/');
}

function workspaceReviewRootKey(candidate: WorkspaceCandidate): string {
  const primary = candidate.schemaBindings[0];
  const canonicalName = primary?.canonicalName?.trim().toLowerCase();
  if (canonicalName === 't3x/esphome-device') return 'device';
  if (canonicalName) return toWorkspaceReviewKey(canonicalName.split('/').at(-1) ?? 'candidate');

  const primaryName = primary?.schemaName.replace(/\s+Schema$/i, '') ?? 'candidate';
  if (/esphome\s+device/i.test(primaryName)) return 'device';
  return toWorkspaceReviewKey(primaryName);
}

function toWorkspaceReviewKey(value: string): string {
  return (
    value
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '_')
      .replace(/-+/g, '_')
      .replace(/^_+|_+$/g, '') || 'field'
  );
}

function workspaceReviewDiffBadgeClass(kind: StructuredDiffKind): string {
  if (kind === 'added') {
    return 'border border-[var(--diff-added-border)] bg-[var(--diff-added-bg)] text-[var(--diff-added-text)]';
  }
  if (kind === 'removed') {
    return 'border border-[var(--diff-removed-border)] bg-[var(--diff-removed-bg)] text-[var(--diff-removed-text)]';
  }
  return 'border border-[var(--diff-modified-border)] bg-[var(--diff-modified-bg)] text-[var(--diff-modified-text)]';
}

function workspaceReviewDiffSymbol(kind: StructuredDiffKind): string {
  if (kind === 'added') return '+';
  if (kind === 'removed') return '\u2212';
  return '~';
}

function workspaceReviewMachineKey(value: string): boolean {
  return value.includes('_') || value.includes('/') || /\d/.test(value);
}

function workspaceReviewBeforeValue(row: WorkspaceReviewStructureRow): string {
  if (!row.diff?.exact) return workspaceReviewCurrentValue(row);
  if (row.diff.kind === 'added') return 'No parent value';
  return row.diff.beforeValue || 'No parent value';
}

function workspaceReviewResultValue(row: WorkspaceReviewStructureRow): string {
  if (!row.diff?.exact) return workspaceReviewCurrentValue(row);
  if (row.diff.kind === 'removed') return 'No value recorded';
  return row.diff.afterValue || workspaceReviewCurrentValue(row);
}

function workspaceReviewCurrentValue(row: WorkspaceReviewStructureRow): string {
  if (row.value && row.value !== '-') return row.value;
  return `${row.type} node`;
}

function workspaceReviewKindLabel(row: WorkspaceReviewStructureRow): string {
  if (row.diff?.kind === 'added') return 'Added';
  if (row.diff?.kind === 'removed') return 'Removed';
  if (row.diff?.kind === 'modified') return 'Modified';
  if (row.status === 'missing') return 'Missing';
  return row.statusLabel;
}

function workspaceReviewEffectText(row: WorkspaceReviewStructureRow): string {
  if (row.diff?.exact) return row.diff.reason || row.diff.summary;
  if (row.diff) return row.diff.summary;
  if (row.status === 'missing') return row.statusLabel;
  if (row.status !== 'unchanged') return row.statusLabel;
  return 'No direct draft effect recorded for this state path.';
}

function workspaceReviewSourceDisplay(
  candidate: WorkspaceCandidate,
  row: WorkspaceReviewStructureRow,
  fallbackLabel: string
): { href: string | null; label: string } {
  const operation = findWorkspaceReviewOperation(candidate.yopsDraft.operations, row.path);
  const sourceRef = operation?.sourceRefs?.[0];
  const source = findWorkspaceReviewSource(candidate.sourceBundle, sourceRef);
  const label =
    source?.fileName ??
    source?.title ??
    row.diff?.evidenceSource ??
    sourceRef ??
    'No source material linked';

  return {
    href: workspaceReviewSourceHref(candidate, source, sourceRef ?? fallbackLabel),
    label,
  };
}

function workspaceReviewSourceHref(
  candidate: WorkspaceCandidate,
  source: SourceBundleItem | undefined,
  sourceRef: string | undefined
): string | null {
  const conversationId =
    source?.conversationId ??
    (source?.type === 'chat' ? normalizeWorkspaceReviewSourceChatId(source.id) : null) ??
    normalizeWorkspaceReviewSourceChatId(sourceRef);
  if (!conversationId) return null;

  return repositoryConversationSourceHref({
    branch: candidate.targetBranch,
    conversationId,
    projectId: candidate.projectId,
  });
}

function normalizeWorkspaceReviewSourceChatId(value: string | undefined): string | null {
  const normalized = value?.trim();
  if (!normalized) return null;
  if (normalized.startsWith('source_chat:')) return normalized.slice('source_chat:'.length);
  if (normalized.startsWith('chat:')) return normalized.slice('chat:'.length);
  return null;
}

function findWorkspaceReviewSource(
  sources: SourceBundleItem[],
  sourceRef: string | undefined
): SourceBundleItem | undefined {
  if (!sourceRef) return undefined;
  const normalizedRef = sourceRef.replace(/^(material|source_chat|chat):/, '');
  return sources.find(
    (item) =>
      item.id === sourceRef ||
      item.id === normalizedRef ||
      item.materialId === sourceRef ||
      item.materialId === normalizedRef ||
      item.conversationId === sourceRef ||
      item.conversationId === normalizedRef ||
      sourceRef.includes(item.id)
  );
}

function findWorkspaceReviewOperation(
  operations: WorkspaceYOpsDraftOperation[],
  rowPath: string
): WorkspaceYOpsDraftOperation | undefined {
  const normalizedRow = stateAddress(rowPath);
  return operations.find((operation) => {
    const normalizedOperation = stateAddress(operation.path).replace(/\/-$/, '');
    return (
      normalizedRow === normalizedOperation ||
      normalizedRow.replace(/\/\d+$/, '/-') === stateAddress(operation.path) ||
      normalizedRow.startsWith(`${normalizedOperation}/`)
    );
  });
}

function aggregateWorkspaceReviewValue(values: Array<string | undefined>): string | undefined {
  const unique = Array.from(new Set(values.map((value) => value?.trim()).filter(Boolean)));
  return unique.length === 1 ? unique[0] : undefined;
}

function isRemovalOperation(operation: string): boolean {
  return /^(delete|remove|unset)$/i.test(operation);
}

function compareScenarioOperations(
  current: WorkspaceYOpsDraftOperation[],
  comparison: WorkspaceYOpsDraftOperation[]
) {
  const currentByPath = new Map(current.map((operation) => [operation.path, operation]));
  const comparisonByPath = new Map(comparison.map((operation) => [operation.path, operation]));
  let currentOnlyCount = 0;
  let comparisonOnlyCount = 0;
  let differentValueCount = 0;

  for (const [path, operation] of currentByPath) {
    const other = comparisonByPath.get(path);
    if (!other) {
      currentOnlyCount += 1;
      continue;
    }
    const value = operation.afterValue ?? operation.summary;
    const otherValue = other.afterValue ?? other.summary;
    if (operation.op !== other.op || JSON.stringify(value) !== JSON.stringify(otherValue)) {
      differentValueCount += 1;
    }
  }
  for (const path of comparisonByPath.keys()) {
    if (!currentByPath.has(path)) comparisonOnlyCount += 1;
  }

  return { comparisonOnlyCount, currentOnlyCount, differentValueCount };
}

function committedReviewId(
  view: WorkspaceComposeReviewController['review']['view']
): string | null {
  if (!view || view.history.observation !== 'committed') return null;
  return view.history.commit.id;
}
