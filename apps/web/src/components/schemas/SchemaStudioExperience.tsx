'use client';

import type { SchemaPreparationTarget, WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { FilePlus2, LockKeyhole } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChangeTally } from '@/components/changes/ChangeTally';
import { LoadingSpinner } from '@/components/layout/ApiStatus';
import { BranchLoadError } from '@/components/project/BranchLoadError';
import { useRepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { StartRow } from '@/components/project/RepositoryStart';
import { StateBranchControls } from '@/components/project/StateBranchControls';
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
import { DraftRootDialog } from '@/components/workspaces/DraftRootDialog';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import type { NamedChange } from '@/domain/changes/changePresentation';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { draftHref, draftReviewHref, isBranchDraft } from '@/domain/project/workspaceEntry';
import { schemaRowChanges } from '@/domain/schemas/fieldWords';
import {
  type ReviewBlocker,
  reviewBlockers,
  unreadableSchema,
} from '@/domain/schemas/reviewBlockers';
import { schemaDocumentScope } from '@/domain/schemas/schemaDocumentRoute';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import {
  schemaBrowseHref,
  schemaSourceHref,
  schemaStateReturn,
  schemaWorkspaceHref,
} from '@/domain/schemas/schemaNavigation';
import { type SchemaSourcePin, schemaSourceKey } from '@/domain/schemas/schemaProvenance';
import { schemaLink } from '@/domain/schemas/schemaReading';
import { schemaSave } from '@/domain/schemas/schemaSave';
import {
  type SchemaSection,
  setSchemaSection,
  studioReaderHref,
} from '@/domain/schemas/schemaSections';
import {
  pruneSchemaMappings,
  type SchemaSourceMappings,
} from '@/domain/schemas/schemaSourceMappings';
import {
  assertSchemaPreparationDraft,
  schemaWorkflowStatus,
} from '@/domain/schemas/schemaWorkflowStatus';
import { matchesReviewDraft } from '@/domain/workspaces/authoringReview';
import { type DraftRootPlacement, missingDraftRoot } from '@/domain/workspaces/draftRoot';
import { hasAuthoring, withoutSchema } from '@/domain/workspaces/selectors';
import {
  listStudioDraftWorkspaces,
  listStudioWorkspacesForBranches,
  resolveStudioWorkspaceId,
} from '@/domain/workspaces/studioTargets';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useCommittedSchema } from '@/hooks/commits/useCommittedSchema';
import type { SchemaPreparationAttempt } from '@/hooks/schemas/useSchemaContentPreparation';
import { useSchemaDraftStatus } from '@/hooks/schemas/useSchemaDraftStatus';
import { useSchemaReviewFlow } from '@/hooks/schemas/useSchemaReviewFlow';
import { useSchemaReviewStatus } from '@/hooks/schemas/useSchemaReviewStatus';
import { useSchemaSectionPreference } from '@/hooks/schemas/useSchemaSectionPreference';
import { useSchemaSourceIdentities } from '@/hooks/schemas/useSchemaSourceIdentities';
import { useStudioCandidates } from '@/hooks/schemas/useStudioCandidates';
import { useStudioPreview } from '@/hooks/schemas/useStudioPreview';
import { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import { useWorkspaceSchemaPending } from '@/hooks/schemas/useWorkspaceSchemaPending';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useSaveDraft } from '@/hooks/workspaces/useSaveDraft';
import { useWorkspaceFlow } from '@/hooks/workspaces/useWorkspaceFlow';
import type { SchemaSaveState } from '@/types/schemas';
import { takeDraftStart } from './draftStart';
import { SchemaBlockers } from './SchemaBlockers';
import type { SchemaTargetInfo } from './SchemaContentPreparationDialog';
import { SchemaDataEditor } from './SchemaDataEditor';
import page from './SchemaPage.module.css';
import { SchemaSaveBar } from './SchemaSaveBar';
import { SchemaSourceManager } from './SchemaSourceManager';
import { SchemaStudioSurface } from './SchemaStudioSurface';
import type { SchemaEditorNavigation } from './useSchemaNavigationGuard';
import { useSchemaPublication } from './useSchemaPublication';

const SchemaContentPreparationDialog = dynamic(
  () =>
    import('./SchemaContentPreparationDialog').then(
      (module) => module.SchemaContentPreparationDialog
    ),
  { loading: () => <LoadingSpinner message="Loading Schema preparation…" /> }
);
const SchemaSourceComposition = dynamic(
  () => import('./SchemaSourceComposition').then((module) => module.SchemaSourceComposition),
  { loading: () => <output className="px-4 py-3 text-sm">Loading combination…</output> }
);
const SchemaYamlEditor = dynamic(
  () => import('./SchemaYamlEditor').then((module) => module.SchemaYamlEditor),
  // Keep the page in place while the dialog loads.
  { loading: () => null }
);

export function SchemaStudioExperience({
  projectId,
  canEdit,
}: {
  projectId: string;
  canEdit?: boolean;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const {
    branches: projectBranches,
    workspaces,
    initialSchema,
    loadSchemaInventory,
  } = useRepositoryViewData(projectId);
  const { saveDraft, startDraft } = useWorkspaceFlow();
  const [workspaceSetupFailures, setWorkspaceSetupFailures] = useState<{
    scope: object;
    errors: Record<string, string>;
  }>();
  const [workspaceSetupPending, setWorkspaceSetupPending] = useState<{
    scope: object;
    key: string;
  }>();
  const [selection, setSelection] = useState<string[]>([]);
  const navigationRef = useRef<SchemaEditorNavigation | null>(null);
  const reviewFlow = useSchemaReviewFlow(projectId, repositoryPath);
  const requestedWorkspaceId = params?.get('workspace') ?? '';
  const requestedBranch = repositoryBranch(pathname, params);
  const query = params?.toString() ?? '';
  // These controls do not change the editing target or invalidate in-flight saves.
  const {
    value: section,
    select: selectSection,
    show: setSection,
  } = useSchemaSectionPreference(projectId, params);
  const [ruleField, setRuleField] = useState<string | undefined>(
    params?.get('ruleField') ?? undefined
  );
  const initialField = params?.get('definitionField') ?? undefined;
  const [activeField, setActiveField] = useState(initialField);
  const [implicitTarget, setImplicitTarget] = useState<{
    scope: string;
    id: string;
    branch: string;
  }>();
  const projectScope = useMemo(() => ({ active: true, attempts: new Set<string>() }), [projectId]);
  const activeProjectScope = useRef(projectScope);
  activeProjectScope.current = projectScope;
  useEffect(() => {
    projectScope.active = true;
    return () => {
      projectScope.active = false;
    };
  }, [projectScope]);
  const documentScope = schemaDocumentScope(pathname + '?' + query);
  const routeScope = useMemo(() => ({ active: true, request: 0 }), [projectId, documentScope]);
  const activeRouteScope = useRef(routeScope);
  activeRouteScope.current = routeScope;
  useEffect(() => {
    routeScope.active = true;
    return () => {
      routeScope.active = false;
    };
  }, [routeScope]);
  const [definitionOpen, setDefinitionOpen] = useState(false);
  const sourceManagerTrigger = useRef<HTMLButtonElement>(null);
  const [sourceManagerOpen, setSourceManagerOpen] = useState(false);
  const [compositionSaving, setCompositionSaving] = useState(false);
  const [editorActions, setEditorActions] = useState({ undo: false, rules: false, discard: false });
  const [sourceError, setSourceError] = useState<string>();
  const [sourceRestore, setSourceRestore] = useState<{ key: string; error?: string }>();
  const [compositionRequest, setCompositionRequest] = useState<{
    ids: string[];
    revision: number;
    importWorkspaceRevision?: number;
    workspaceRevision?: number;
    keepRoot?: boolean;
    base?: Record<string, unknown>;
    current?: Record<string, unknown>;
    choices?: Record<string, string>;
  }>();
  const [editorReset, setEditorReset] = useState(0);
  const [blankWorkspace, setBlankWorkspace] = useState<string>();
  const [editorInvalid, setEditorInvalid] = useState(false);
  const [invalidArea, setInvalidArea] = useState<SchemaSection>('Structure');
  const [dataDirty, setDataDirty] = useState(false);
  const [saveState, setSaveState] = useState<SchemaSaveState>({ status: 'idle' });
  const localEditVersion = useRef(0);
  const dataDirtyRef = useRef(false);
  const updateDataDirty = useCallback((dirty: boolean) => {
    dataDirtyRef.current = dirty;
    setDataDirty(dirty);
  }, []);
  const [editorBase, setEditorBase] = useState<{
    workspaceBase: string;
    schema: Record<string, unknown>;
    hash: string;
    initial: Record<string, unknown>;
  }>();
  const [localContribution, setLocalContribution] = useState<Record<string, unknown>>({});
  const [schemaDefinition, setSchemaDefinition] = useState<Record<string, unknown>>();
  const [sourceMappings, setSourceMappings] = useState<SchemaSourceMappings>([]);
  const [savedCandidateRef, setSavedCandidateRef] = useState<{
    candidateId: string;
    revision: number;
  }>();
  const lastSavedEdit = useRef<
    | {
        candidateId: string;
        revision: number;
        workspaceRevision: number;
      }
    | undefined
  >(undefined);
  const [yamlInitial, setYamlInitial] = useState<Record<string, unknown>>();
  const [preparation, setPreparation] = useState<{
    workspaceId: string;
    revision: number;
    target: SchemaPreparationTarget;
    inspectedDraft?: { compositionRevision: number; refHead: string | null };
    attempt: SchemaPreparationAttempt;
    targetInfo: SchemaTargetInfo;
  }>();
  const [applying, setApplying] = useState(false);
  const [move, setMove] = useState<{ workspaceId: string; placement: DraftRootPlacement }>();
  const [error, setError] = useState<string>();
  const [discardRequest, setDiscardRequest] = useState<{
    workspaceId: string;
    workspaceRevision: number;
    candidateRevision: number;
    bindingHash: string;
  }>();
  const [discardError, setDiscardError] = useState<string>();
  const discarding = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const importSource = params?.get('importSource');
  const openModules = params?.get('schemaTools') === 'modules' && !importSource;
  const requested = importSource ? null : params?.get('candidate');
  const readOnly = canEdit === false || initialSchema?.project.can_edit === false;

  const userId = useSessionUserId();
  const draftWorkspaces = useMemo(
    () =>
      listStudioWorkspacesForBranches(workspaces.workspaces, projectBranches.branches, (branch) =>
        getProjectWorkspaceStarterCandidate(
          projectId,
          [],
          branch,
          projectBranches.branchHeads[branch] ?? null,
          userId
        )
      ),
    [
      projectBranches.branchHeads,
      projectBranches.branches,
      projectId,
      userId,
      workspaces.workspaces,
    ]
  );
  const workspacesReady = !workspaces.loading && !workspaces.error;
  const targetsReady = workspacesReady && !projectBranches.loading && !projectBranches.error;
  const implicitScope = JSON.stringify([projectId, pathname, requestedBranch, userId]);
  const pinned = implicitTarget?.scope === implicitScope ? implicitTarget : undefined;
  const explicitBranchWorkspace =
    requestedBranch && !workspaces.error
      ? resolveStudioWorkspaceId(workspaces.workspaces, '', requestedBranch)
      : '';
  const defaultWorkspaceId = resolveStudioWorkspaceId(draftWorkspaces, '', requestedBranch);
  // A branch refresh retains the previous inventory. Reuse its saved draft while
  // keeping initial discovery and creation dependent on a completed branch read.
  const canReuseSavedDraft =
    !requestedBranch &&
    workspacesReady &&
    projectBranches.loading &&
    !projectBranches.error &&
    projectBranches.branches.length > 0 &&
    workspaces.workspaces.some(
      ({ id, status }) => id === defaultWorkspaceId && status !== 'committed'
    );
  const defaultReady = targetsReady || canReuseSavedDraft;
  const workspaceId =
    requestedWorkspaceId ||
    pinned?.id ||
    explicitBranchWorkspace ||
    (defaultReady ? defaultWorkspaceId : '');
  const selectedTarget =
    draftWorkspaces.find((item) => item.id === workspaceId) ??
    workspaces.workspaces.find((item) => item.id === workspaceId);
  const targetMismatch = Boolean(
    selectedTarget && requestedBranch && selectedTarget.targetBranch !== requestedBranch
  );
  const target = targetMismatch ? undefined : selectedTarget;
  useEffect(() => {
    if (repositoryPath && requestedWorkspaceId && !requestedBranch && target && targetsReady) {
      router.replace(`${schemaWorkspaceHref(pathname, query, target)}${window.location.hash}`, {
        scroll: false,
      });
    }
  }, [
    repositoryPath,
    requestedWorkspaceId,
    requestedBranch,
    target,
    targetsReady,
    pathname,
    query,
    router,
  ]);
  const invalidTarget = Boolean(targetMismatch || (workspaceId && !selectedTarget));
  const targetCommitted = target?.status === 'committed';
  useEffect(() => {
    if (!requestedWorkspaceId && !pinned && defaultReady && target) {
      setImplicitTarget({ scope: implicitScope, id: target.id, branch: target.targetBranch });
    }
  }, [defaultReady, implicitScope, pinned, requestedWorkspaceId, target]);
  const setupBranch =
    requestedBranch || target?.targetBranch || pinned?.branch || projectBranches.branches[0];
  const setupKey = JSON.stringify([projectId, setupBranch]);
  const workspaceSetupError = !workspaces.workspaces.some(
    (item) => item.targetBranch === setupBranch
  )
    ? workspaceSetupFailures?.scope === projectScope
      ? workspaceSetupFailures.errors[setupKey]
      : undefined
    : undefined;
  const editorUnavailable = Boolean(invalidTarget || targetCommitted || workspaceSetupError);
  async function setupWorkspace(retry = false) {
    if (!targetsReady || !target || invalidTarget || targetCommitted || readOnly) return;
    const head = projectBranches.branchHeads[target.targetBranch] ?? null;
    const stored = workspaces.workspaces.find((item) => item.id === target.id);
    if (stored && !withoutSchema(stored, head)) return;
    if (retry) projectScope.attempts.delete(setupKey);
    if (projectScope.attempts.has(setupKey)) return;
    const scope = projectScope;
    const isCurrent = () => scope.active && activeProjectScope.current === scope;
    scope.attempts.add(setupKey);
    setWorkspaceSetupPending({ scope, key: setupKey });
    setWorkspaceSetupFailures((previous) => ({
      scope,
      errors: { ...(previous?.scope === scope ? previous.errors : {}), [setupKey]: '' },
    }));
    try {
      const draft = stored ?? (await saveDraft(target)).workspace;
      if (head) await startDraft(draft, head);
      if (isCurrent()) await workspaces.refresh();
    } catch (error) {
      if (isCurrent()) {
        setWorkspaceSetupFailures((previous) => ({
          scope,
          errors: {
            ...(previous?.scope === scope ? previous.errors : {}),
            [setupKey]:
              (error as { code?: unknown } | null)?.code === 'CONFLICT'
                ? `Workspace creation for ${target.targetBranch} conflicted. Refresh or retry before editing.`
                : error instanceof Error
                  ? error.message
                  : 'Could not create a Workspace.',
          },
        }));
      }
    } finally {
      if (isCurrent())
        setWorkspaceSetupPending((pending) =>
          pending?.scope === scope && pending.key === setupKey ? undefined : pending
        );
    }
  }
  const startOnce = useRef(setupWorkspace);
  startOnce.current = setupWorkspace;
  useEffect(() => {
    // The person pressed Edit schema, so a missing draft is made without asking again.
    // The right to edit can arrive after the branches, so it waits for that too.
    if (targetsReady && !readOnly && target && takeDraftStart(projectId)) void startOnce.current();
  }, [projectId, targetsReady, readOnly, target]);
  const addsToNamedDraft =
    !!requested && workspaces.workspaces.some((item) => item.id === target?.id);
  useEffect(() => {
    // The person pressed Add to schema, so a draft that was only named gets its schema now.
    if (targetsReady && !readOnly && addsToNamedDraft) void startOnce.current();
  }, [targetsReady, readOnly, addsToNamedDraft]);
  const replaceRoute = router.replace;
  useEffect(() => {
    const next = new URLSearchParams(query);
    const view = next.get('schemaView');
    if (view !== 'studio' && view !== 'active') return;
    next.delete('schemaView');
    replaceRoute(`${pathname}${next.size ? `?${next}` : ''}${window.location.hash}`, {
      scroll: false,
    });
  }, [pathname, query, replaceRoute]);

  function changeWorkspace(id: string) {
    const next = draftWorkspaces.find((item) => item.id === id);
    if (!next || (next.id === workspaceId && !targetMismatch) || applying) return;
    const navigate = () => {
      ++routeScope.request;
      router.push(schemaWorkspaceHref(pathname, query, next, true), { scroll: false });
    };
    if (navigationRef.current) navigationRef.current.requestNavigation(navigate);
    else navigate();
  }
  async function createSchemaBranch(name: string, fromBranch: string) {
    const scope = routeScope;
    const request = ++scope.request;
    const isCurrent = () =>
      scope.active && activeRouteScope.current === scope && scope.request === request;
    if (!isCurrent()) return;
    const created = await projectBranches.create(name, fromBranch);
    if (!isCurrent()) return;
    await workspaces.refresh();
    if (!isCurrent()) return;
    const navigate = () => {
      if (isCurrent())
        router.push(schemaWorkspaceHref(pathname, query, { targetBranch: created.name }, true), {
          scroll: false,
        });
    };
    if (navigationRef.current) navigationRef.current.requestNavigation(navigate);
    else navigate();
  }
  const storedTarget =
    target && !targetCommitted
      ? listStudioDraftWorkspaces(workspaces.workspaces).find((item) => item.id === workspaceId)
      : undefined;
  const persistedTarget =
    storedTarget &&
    withoutSchema(storedTarget, projectBranches.branchHeads[storedTarget.targetBranch] ?? null)
      ? undefined
      : storedTarget;
  const workspaceBase = repositoryPath ?? getProjectIdRepoPath(projectId);
  // The Workspace tab opens a person's own draft. A named draft has no other way in.
  const named = !!target && !isBranchDraft(target.id, target.targetBranch, userId);
  useNavigationReadyTiming(
    'schemas',
    Boolean(targetsReady && target && !editorUnavailable && !persistedTarget)
  );
  const needsDraft = targetsReady && target && !editorUnavailable && !persistedTarget;
  const settingUp =
    workspaceSetupPending?.scope === projectScope && workspaceSetupPending.key === setupKey;
  const schemaActivity =
    persistedTarget?.revision !== undefined && !workspaces.error
      ? persistedTarget.schemaActivity
      : undefined;
  const initialWorkspace = initialSchema?.workspace;
  const initialMatches = Boolean(
    persistedTarget &&
      initialWorkspace?.id === persistedTarget.id &&
      initialWorkspace?.revision === persistedTarget.revision &&
      initialWorkspace?.targetBranch === persistedTarget.targetBranch
  );
  const schemaEdit = useStudioSchemaEditCandidate(
    projectId,
    persistedTarget?.id ?? '',
    persistedTarget?.revision,
    schemaActivity?.hasEditCandidate === false,
    persistedTarget?.targetBranch,
    initialMatches ? initialSchema?.candidate : undefined,
    workspaces.refresh
  );
  const currentBinding = persistedTarget?.schemaBindings?.[0];
  const creatingBlank = blankWorkspace === workspaceId;
  const draftState = useSchemaDraftStatus(
    projectId,
    persistedTarget?.id ?? '',
    persistedTarget?.revision,
    hasAuthoring(persistedTarget)
  );
  const draftView = draftState.view;
  const savedEditIsApplied =
    !!currentBinding?.schemaHash &&
    schemaEdit.candidate?.authoringDraft?.resultSchemaHash === currentBinding.schemaHash;
  const savedEditUsesBinding =
    !!currentBinding?.schemaHash &&
    schemaEdit.candidate?.authoringDraft?.base?.kind === 'composition' &&
    schemaEdit.candidate.authoringDraft.base.schemaHash === currentBinding.schemaHash;
  const draftPreview = schemaEdit.candidate?.draftPreview;
  const matchesDraftSelection =
    draftPreview?.candidateIds.length === selection.length &&
    draftPreview.candidateIds.every((id, index) => id === selection[index]);
  const needsCandidateSources = Boolean(
    schemaEdit.candidate?.baseSources?.length &&
      !savedEditIsApplied &&
      !savedEditUsesBinding &&
      !draftPreview
  );
  const definitionNeedsCandidates =
    needsCandidateSources || (selection.length > 0 && !matchesDraftSelection);
  const candidates = useStudioCandidates(
    projectId,
    definitionNeedsCandidates ||
      Boolean(persistedTarget && !readOnly && section === 'Structure') ||
      selection.length > 0 ||
      Boolean(importSource || requested || currentBinding?.studioSources?.length) ||
      sourceManagerOpen ||
      definitionOpen
  );
  const recoveredCandidateKey = schemaEdit.candidate
    ? `${schemaEdit.candidate.candidateId}:${schemaEdit.candidate.revision}`
    : schemaEdit.loading
      ? 'loading'
      : 'none';
  const pendingSchema = useWorkspaceSchemaPending(
    projectId,
    persistedTarget?.id ?? '',
    persistedTarget?.revision,
    schemaActivity?.hasPendingTask === false,
    initialMatches ? initialSchema?.pending : undefined
  );
  const recoveredSelection = useRef('');
  const [recoveredEditIdentity, setRecoveredEditIdentity] = useState('');
  const [acknowledgedEditIdentity, setAcknowledgedEditIdentity] = useState('');
  const [usingSavedCandidate, setUsingSavedCandidate] = useState(false);
  const activeCandidate = usingSavedCandidate && !savedEditIsApplied ? schemaEdit.candidate : null;
  const boundRevision = JSON.stringify([
    currentBinding?.schemaHash ?? null,
    persistedTarget?.baseCommitHash ?? null,
  ]);
  const editIdentityFor = (candidateKey: string, applied: boolean) =>
    `${projectId}:${workspaceId}:${candidateKey}:${applied}:${boundRevision}`;
  const editIdentity = editIdentityFor(recoveredCandidateKey, savedEditIsApplied);
  const editReady =
    recoveredEditIdentity === editIdentity || acknowledgedEditIdentity === editIdentity;
  const currentRestore = sourceRestore?.key === editIdentity ? sourceRestore : undefined;
  const restoringSources = Boolean(currentRestore && !currentRestore.error);
  const missingEditSources = (schemaEdit.candidate?.baseSources ?? []).filter(
    (base) =>
      !candidates.items.some(
        (candidate) =>
          candidate.available &&
          candidate.source &&
          schemaSourceKey(candidate.source) === schemaSourceKey(base)
      )
  );
  const recoveryError =
    !schemaEdit.loading &&
    !candidates.loading &&
    !candidates.error &&
    !editReady &&
    !savedEditIsApplied &&
    !savedEditUsesBinding &&
    !draftPreview &&
    missingEditSources.length
      ? `The saved Schema candidate needs missing sources: ${missingEditSources.map((source) => `${source.canonicalName} @ ${source.version}`).join(', ')}. ${currentRestore?.error ?? 'Restore the pinned sources to reopen your saved draft, or use Combine sources to prepare a replacement.'}`
      : undefined;

  async function restoreSavedSources() {
    if (restoringSources || !recoveryError) return;
    const scope = projectScope;
    const isCurrent = () => scope.active && activeProjectScope.current === scope;
    const attempt = { key: editIdentity };
    setSourceRestore(attempt);
    try {
      for (const source of missingEditSources) {
        if (!isCurrent()) break;
        const restored = await candidates.add({
          sourceProjectId: source.projectId ?? undefined,
          canonicalName: source.canonicalName,
          version: source.version,
          expectedHash: source.hash,
        });
        if (
          !restored?.available ||
          !restored.source ||
          schemaSourceKey(restored.source) !== schemaSourceKey(source)
        )
          throw new Error('Sources did not return the exact saved release.');
      }
      setSourceRestore((current) => (current === attempt ? undefined : current));
    } catch (cause) {
      const error =
        cause instanceof Error ? cause.message : 'Could not restore the pinned sources.';
      const failure = isCurrent() ? { ...attempt, error } : undefined;
      setSourceRestore((current) => (current === attempt ? failure : current));
    }
  }
  const recoveryKey = `${projectId}:${persistedTarget?.id ?? ''}`;
  // Older release links previewed one source directly when there was no definition to recover.
  const legacySelection =
    !currentBinding && !schemaEdit.candidate && !pendingSchema.data?.pending ? requested : null;
  useEffect(() => {
    if (
      legacySelection &&
      !schemaEdit.loading &&
      !schemaEdit.error &&
      !pendingSchema.loading &&
      !dataDirtyRef.current
    )
      setSelection([legacySelection]);
  }, [legacySelection, pendingSchema.loading, schemaEdit.error, schemaEdit.loading]);
  useEffect(() => {
    if (
      !persistedTarget ||
      (needsCandidateSources && candidates.loading) ||
      schemaEdit.loading ||
      pendingSchema.loading ||
      recoveredSelection.current === recoveryKey
    )
      return;
    recoveredSelection.current = recoveryKey;
    if (legacySelection || dataDirtyRef.current) return;
    const source = pendingSchema.data?.pending?.source;
    if (source?.kind === 'studio') {
      setSelection([...source.candidateIds]);
    } else if (draftPreview) {
      setSelection(draftPreview.candidateIds);
    } else if (schemaEdit.candidate && !savedEditIsApplied && !savedEditUsesBinding) {
      const ids = (schemaEdit.candidate.baseSources ?? [])
        .map(
          (base) =>
            candidates.items.find(
              (candidate) => candidate.source?.artifactVersionId === base.artifactVersionId
            )?.id
        )
        .filter((id): id is string => !!id);
      setSelection(ids);
    } else {
      // An empty picker means continue the exact bound snapshot, not an empty editor.
      setSelection([]);
    }
  }, [
    candidates.items,
    candidates.loading,
    needsCandidateSources,
    schemaEdit.candidate,
    schemaEdit.loading,
    pendingSchema.data,
    pendingSchema.loading,
    persistedTarget,
    draftPreview,
    recoveryKey,
    legacySelection,
    savedEditIsApplied,
    savedEditUsesBinding,
  ]);
  useEffect(() => {
    if (
      schemaEdit.loading ||
      (needsCandidateSources && candidates.loading) ||
      dataDirtyRef.current ||
      definitionOpen
    )
      return;
    if (recoveredEditIdentity === editIdentity) return;
    if (savedEditIsApplied || savedEditUsesBinding) setSelection([]);
    else if (draftPreview) setSelection(draftPreview.candidateIds);
    else if (schemaEdit.candidate?.baseSources?.length) {
      const ids = schemaEdit.candidate.baseSources.map(
        (base) =>
          candidates.items.find(
            (candidate) =>
              candidate.available &&
              candidate.source?.artifactVersionId === base.artifactVersionId &&
              candidate.source.hash === base.hash &&
              candidate.source.projectId === base.projectId &&
              candidate.source.canonicalName === base.canonicalName &&
              candidate.source.version === base.version
          )?.id
      );
      if (ids.some((id) => !id)) return;
      setSelection(ids as string[]);
    } else if (schemaEdit.candidate) setSelection([]);
    setRecoveredEditIdentity(editIdentity);
    setUsingSavedCandidate(!!schemaEdit.candidate && !savedEditIsApplied);
    setSourceMappings(structuredClone(schemaEdit.candidate?.authoringDraft?.sourceMappings ?? []));
    setDefinitionOpen(false);
    setEditorBase(undefined);
    setLocalContribution(
      structuredClone(!savedEditIsApplied ? (schemaEdit.candidate?.localContribution ?? {}) : {})
    );
    setSchemaDefinition(undefined);
    setSavedCandidateRef(
      schemaEdit.candidate && !savedEditIsApplied
        ? {
            candidateId: schemaEdit.candidate.candidateId,
            revision: schemaEdit.candidate.revision,
          }
        : undefined
    );
  }, [
    candidates.items,
    candidates.loading,
    needsCandidateSources,
    draftPreview,
    editIdentity,
    projectId,
    recoveredCandidateKey,
    recoveredEditIdentity,
    definitionOpen,
    dataDirty,
    schemaEdit.candidate,
    schemaEdit.loading,
    workspaceId,
    savedEditIsApplied,
    savedEditUsesBinding,
  ]);

  useEffect(() => {
    setDefinitionOpen(false);
    setSourceManagerOpen(false);
    setCompositionRequest(undefined);
    setCompositionSaving(false);
    setBlankWorkspace(undefined);
    setEditorBase(undefined);
    setSchemaDefinition(undefined);
    setApplying(false);
    setPreparation(undefined);
    setMove(undefined);
    setDiscardRequest(undefined);
    setDiscardError(undefined);
  }, [projectId, workspaceId]);

  const previewInput = {
    ...(activeCandidate?.composition ? { composition: activeCandidate.composition } : {}),
    candidateIds: selection,
    ...(persistedTarget && (selection.length || currentBinding || creatingBlank || activeCandidate)
      ? { workspaceId: persistedTarget.id }
      : {}),
  };
  const recoveredPreview =
    activeCandidate && editReady && matchesDraftSelection ? draftPreview : undefined;
  const recoveringDraft = schemaEdit.loading || Boolean(draftPreview && !editReady);
  const basePreview = useStudioPreview(
    projectId,
    recoveringDraft ? { candidateIds: [] } : previewInput,
    persistedTarget?.revision,
    persistedTarget?.targetBranch,
    recoveredPreview?.base ??
      (initialMatches && !selection.length && !recoveringDraft
        ? initialSchema?.boundPreview
        : undefined)
  );
  const hasLocalContribution = contributionHasContent(localContribution);
  const hasSchemaEdit = hasLocalContribution || !!savedCandidateRef || !!schemaDefinition;
  const savedBaseHash = recoveredPreview && activeCandidate?.authoringDraft?.base.schemaHash;
  const localBaseSchemaHash =
    editorBase?.hash ??
    basePreview.data?.schemaHash ??
    (typeof savedBaseHash === 'string' ? savedBaseHash : undefined);
  const waitingForLocalBase = !!schemaDefinition && !savedCandidateRef && !localBaseSchemaHash;
  const localPreview = useStudioPreview(
    projectId,
    hasSchemaEdit && !recoveringDraft && !waitingForLocalBase && (!savedCandidateRef || editReady)
      ? {
          ...previewInput,
          ...(savedCandidateRef
            ? { schemaEditCandidate: savedCandidateRef }
            : schemaDefinition
              ? {
                  schemaDefinition,
                  sourceMappings,
                  baseSchemaHash: localBaseSchemaHash,
                }
              : { localContribution }),
        }
      : { candidateIds: [] },
    persistedTarget?.revision,
    persistedTarget?.targetBranch,
    savedCandidateRef?.candidateId === activeCandidate?.candidateId &&
      savedCandidateRef?.revision === activeCandidate?.revision
      ? recoveredPreview?.saved
      : undefined
  );
  const preview = hasSchemaEdit && !waitingForLocalBase ? localPreview : basePreview;
  const data = preview.data;
  const sourcePins = useMemo(
    () => [
      ...candidates.items
        .filter((candidate) => candidate.available)
        .map((candidate) => candidate.source)
        .filter((source): source is SchemaSourcePin => !!source),
      ...Object.values(data?.nodeProvenance?.byPath ?? {}).flatMap((refs) =>
        refs.flatMap((ref) => (ref.source ? [ref.source] : []))
      ),
    ],
    [candidates.items, selection, data?.nodeProvenance]
  );
  const sourceIdentities = useSchemaSourceIdentities(sourcePins);
  const wholeSchemaSource =
    data?.sources.length === 1 &&
    candidates.items.some(
      (candidate) =>
        candidate.kind === 'schema' &&
        candidate.source &&
        schemaSourceKey(candidate.source) === schemaSourceKey(data.sources[0])
    )
      ? data.sources[0]
      : undefined;
  // Do not initialize Data with the base result while a saved edit is being recovered.
  const recoveredDefinitionReady = !schemaEdit.loading && editReady;
  const checkingPendingSchema = pendingSchema.loading || Boolean(pendingSchema.error);
  const canInspectBoundDefinition =
    recoveredDefinitionReady &&
    checkingPendingSchema &&
    !hasSchemaEdit &&
    selection.length === 0 &&
    Boolean(
      currentBinding &&
        persistedTarget &&
        basePreview.data?.workspace?.boundSchema &&
        basePreview.data.workspace.id === persistedTarget.id &&
        basePreview.data.workspace.revision === persistedTarget.revision
    );
  const candidateSelectionKey = JSON.stringify(selection);

  useEffect(() => {
    setError(undefined);
  }, [candidateSelectionKey, workspaceId]);

  const modules = useMemo(
    () =>
      candidates.items.map((candidate) => ({
        id: candidate.id,
        title: candidate.title ?? 'Unavailable source',
        source: (candidate.source?.canonicalName.split('/').at(-1) ?? 'Unavailable source')
          .split(/[-_]/)
          .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
          .join(' '),
        candidate,
      })),
    [candidates.items]
  );
  const selectedWorkspaceTitle =
    target?.title ??
    (workspaceId || requestedBranch ? 'Workspace unavailable' : 'No draft workspace');

  function composeSources(sourceId?: string | string[]) {
    const ids = Array.isArray(sourceId)
      ? sourceId
      : sourceId
        ? [...new Set([...selection, sourceId])]
        : [...selection];
    const boundDefinition = basePreview.data?.workspace?.boundSchema;
    // A prepared binding without source pins cannot establish which fields came from sources.
    const hasUntrackedComposition =
      currentBinding?.compositionId &&
      !currentBinding.studioSources?.length &&
      (!activeCandidate || savedEditUsesBinding);
    setSourceManagerOpen(true);
    setCompositionRequest({
      ids,
      revision: schemaEdit.candidate?.revision ?? 0,
      workspaceRevision: persistedTarget?.revision,
      keepRoot: Boolean(dataDirty || hasSchemaEdit),
      // A bound Workspace preview can already contain local edits (including deleted
      // constraints). Reconstruct the unedited input from the exact release pins.
      base: structuredClone(
        verifiedSourceBase ??
          (hasUntrackedComposition
            ? {}
            : (editorBase?.schema ??
              activeCandidate?.baseDefinition ??
              boundDefinition ??
              basePreview.data?.schema))
      ),
      current: structuredClone(
        schemaDefinition ?? (hasSchemaEdit ? data?.schema : (boundDefinition ?? data?.schema))
      ),
      choices:
        ids.length === selection.length && ids.every((id) => selection.includes(id))
          ? activeCandidate?.composition
          : {},
    });
  }

  // Restore the current definition first. A release being imported is a proposed source,
  // never a replacement for the saved candidate's pinned preview inputs.
  const currentImportPins =
    importSource || sourceManagerOpen
      ? (activeCandidate?.baseSources ??
        (data?.sources.length ? data.sources : (currentBinding?.studioSources ?? [])))
      : [];
  const currentImportIds = currentImportPins.flatMap((pin) => {
    const match = candidates.items.find(
      (item) =>
        item.available && item.source && schemaSourceKey(item.source) === schemaSourceKey(pin)
    );
    return match ? [match.id] : [];
  });
  const missingImportBase = currentImportIds.length !== currentImportPins.length;
  const importBase = useStudioPreview(projectId, {
    candidateIds: missingImportBase ? [] : currentImportIds,
    ...(data?.composition ? { composition: data.composition } : {}),
  });
  const verifiedSourceBase =
    currentImportPins.length &&
    !missingImportBase &&
    importBase.data?.report.valid &&
    importBase.data.sources?.length === currentImportPins.length &&
    currentImportPins.every((pin) =>
      importBase.data?.sources.some((source) => schemaSourceKey(source) === schemaSourceKey(pin))
    )
      ? importBase.data.schema
      : undefined;
  const importIssue =
    importSource && !candidates.loading && !schemaEdit.loading
      ? candidates.error ||
        importBase.error ||
        (!requestedWorkspaceId || !requestedBranch
          ? 'Open this import from the target Workspace and branch.'
          : !candidates.items.some((item) => item.id === importSource && item.available)
            ? 'This source is no longer available in this project.'
            : missingImportBase
              ? 'Restore the current Schema’s pinned sources before combining another release.'
              : readOnly
                ? 'You need edit access to import into this Workspace.'
                : undefined)
      : undefined;
  const importKey = JSON.stringify([projectId, workspaceId, importSource]);
  const openedImport = useRef('');
  useEffect(() => {
    if (!importSource) {
      openedImport.current = '';
      return;
    }
    if (
      openedImport.current === importKey ||
      importIssue ||
      editorUnavailable ||
      !persistedTarget ||
      persistedTarget.revision === undefined ||
      readOnly ||
      !recoveredDefinitionReady ||
      checkingPendingSchema ||
      candidates.loading ||
      schemaEdit.error ||
      workspaces.error ||
      preview.error ||
      preview.loading ||
      dataDirty ||
      definitionOpen ||
      applying ||
      schemaEdit.pending ||
      ((activeCandidate || currentBinding) && !data) ||
      (currentImportIds.length > 0 && !importBase.data)
    )
      return;
    openedImport.current = importKey;
    setSourceManagerOpen(true);
    setCompositionRequest({
      ids: [...new Set([...currentImportIds, importSource])],
      revision: schemaEdit.candidate?.revision ?? 0,
      importWorkspaceRevision: persistedTarget.revision,
      base:
        importBase.data && currentImportIds.length
          ? importBase.data.schema
          : ((!currentBinding ? activeCandidate?.baseDefinition : undefined) ?? {}),
      current: data?.schema,
    });
  });
  const moduleRequest = useRef('');
  useEffect(() => {
    if (!openModules) {
      moduleRequest.current = '';
      return;
    }
    if (
      !persistedTarget ||
      !recoveredDefinitionReady ||
      readOnly ||
      editorUnavailable ||
      moduleRequest.current === importKey
    )
      return;
    moduleRequest.current = importKey;
    setSourceManagerOpen(true);
  }, [
    openModules,
    importKey,
    persistedTarget,
    recoveredDefinitionReady,
    readOnly,
    editorUnavailable,
  ]);

  function closeImport() {
    setCompositionRequest(undefined);
    setSourceManagerOpen(false);
    if (!importSource && !openModules) return;
    const next = new URLSearchParams(query);
    next.delete('schemaTools');
    if (importSource) {
      openedImport.current = importKey;
      next.delete('importSource');
      next.delete('candidate');
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ''}${window.location.hash}`, {
      scroll: false,
    });
  }

  const reviewScope = `${projectId}:${workspaceId}`;
  const activeReviewScope = useRef(reviewScope);
  activeReviewScope.current = reviewScope;
  const [blocked, setBlocked] = useState<{ scope: string; items: ReviewBlocker[] }>();
  const unreadable = dataDirty ? unreadableSchema(preview.error) : undefined;
  const blockers = unreadable
    ? [unreadable]
    : blocked?.scope === reviewScope
      ? blocked.items
      : undefined;

  /** The typed title, or the schema changes that the save names itself after. */
  const saving = useRef<{ title: string; changes: readonly NamedChange[] }>({
    title: '',
    changes: [],
  });
  const { refresh: refreshBranches } = projectBranches;
  const { refresh: refreshWorkspaces } = workspaces;
  const savedBranch = persistedTarget?.targetBranch;
  const showSaved = useCallback(
    (commit: string) => {
      toast.success(`Saved as one commit on ${savedBranch ?? 'main'}`, {
        action: {
          label: 'See the change',
          onClick: () =>
            router.push(
              getProjectIdHistoryPath(projectId, { repositoryPath, branch: savedBranch, commit })
            ),
        },
      });
      void Promise.allSettled([refreshBranches(), refreshWorkspaces()]).then(() => {
        if (!mounted.current || !savedBranch) return;
        const reading = new URLSearchParams({ schemaMode: 'read' });
        setSchemaSection(reading, 'Structure');
        replaceRoute(schemaLink(workspaceBase, savedBranch, reading));
      });
    },
    [
      projectId,
      refreshBranches,
      refreshWorkspaces,
      replaceRoute,
      repositoryPath,
      router,
      savedBranch,
      workspaceBase,
    ]
  );
  const draftSave = useSaveDraft({
    projectId,
    workspaceId: persistedTarget?.id ?? '',
    onSaved: showSaved,
  });

  /** The title a person typed, or one that names the schema and every value in the draft. */
  const saveTitle = (view: WorkspaceAuthoringView) =>
    saving.current.title || schemaSave(saving.current.changes, view).suggestedTitle;

  /** The values had to change with the schema. The draft that holds both becomes one commit. */
  async function commitDraft(
    id: string,
    checked: { workspaceRevision: number; compositionRevision?: number; refHead?: string | null }
  ) {
    const view = await reviewFlow.readDraft(id);
    if (!mounted.current || activeReviewScope.current !== reviewScope) return;
    if (
      view.workspaceRevision !== checked.workspaceRevision ||
      (checked.compositionRevision !== undefined &&
        (view.compositionRevision !== checked.compositionRevision ||
          view.basis.refHead !== checked.refHead))
    )
      throw new Error('The draft changed. Look at it and save again.');
    if (view.hasChanges === false)
      throw new Error('The schema and the values are the same as in the last commit.');
    // Named last, so the title also holds the values that had to change with the schema.
    await draftSave.save(view, saveTitle(view));
  }

  async function saveAll(title: string) {
    if (applying || editorInvalid || !canSave) return;
    if (!persistedTarget) return setError('Open a draft before saving.');
    saving.current = { title, changes: toSave };
    draftSave.reset();
    setApplying(true);
    setError(undefined);
    setBlocked(undefined);
    const targetId = persistedTarget.id;
    const isCurrent = () => mounted.current && activeReviewScope.current === reviewScope;
    try {
      let candidate: typeof lastSavedEdit.current;
      if (dataDirty) {
        if (!(await navigationRef.current?.save?.()) || !isCurrent()) return;
        candidate = lastSavedEdit.current;
        if (!candidate) throw new Error('Could not identify the saved Schema candidate.');
      }
      const edit = candidate
        ? { candidateId: candidate.candidateId, revision: candidate.revision }
        : savedCandidateRef;
      const expectedRevision = candidate?.workspaceRevision ?? persistedTarget.revision;
      const authoringRevision = await reviewFlow.ensureAuthoring(targetId, expectedRevision);
      if (!isCurrent()) return;
      const fresh = await reviewFlow.preview({
        workspaceId: targetId,
        candidateIds: [...selection],
        ...(edit ? { schemaEditCandidate: edit } : {}),
      });
      if (!isCurrent()) return;
      if (
        !readOnly &&
        fresh.report.valid &&
        fresh.adoption.allowed &&
        fresh.workspace?.id === targetId &&
        fresh.workspace.revision === authoringRevision &&
        fresh.impact?.status === 'blocked' &&
        fresh.impact.items?.some((item) => item.code === 'WORKSPACE_IMPACT_UNAVAILABLE')
      ) {
        const inspected =
          draftView?.workspaceRevision === authoringRevision
            ? draftView
            : await reviewFlow.readDraft(targetId);
        if (!isCurrent()) return;
        if (!matchesReviewDraft(inspected, { workspaceRevision: authoringRevision }))
          throw new Error('The Draft changed. Refresh before moving fields.');
        const rootKey =
          getWorkspaceYOpsRootKey(persistedTarget.schemaBindings ?? []) || 'candidate';
        const placement = missingDraftRoot(inspected, rootKey, fresh.schema);
        if (placement) {
          setMove({ workspaceId: targetId, placement });
          return;
        }
      }
      const blockers = reviewBlockers(fresh);
      if (blockers.length) {
        setBlocked({ scope: reviewScope, items: blockers });
        return;
      }
      if (fresh.workspace?.id !== targetId) throw new Error('The target Workspace is unavailable.');
      if (
        fresh.workspace.revision !== authoringRevision ||
        (!candidate &&
          (data?.schemaHash !== fresh.schemaHash ||
            data?.selectionHash !== fresh.selectionHash ||
            (data?.workspace?.revision === authoringRevision &&
              data.reviewHash !== fresh.reviewHash)))
      ) {
        throw new Error('The draft changed. Look at it and save again.');
      }
      const revision = fresh.workspace.revision;
      const inspected =
        draftView?.workspaceRevision === revision
          ? draftView
          : await reviewFlow.readDraft(targetId);
      if (!isCurrent()) return;
      const inspectedDraft = {
        compositionRevision: inspected.compositionRevision,
        refHead: inspected.basis.refHead,
      };
      if (inspected.workspaceRevision !== revision)
        throw new Error('The draft changed. Look at it and save again.');
      const freshWorkflow = schemaWorkflowStatus({
        draft: inspected,
        preview: fresh,
        hasDefinition: true,
      });
      if (freshWorkflow.candidateChanged || fresh.impact?.content.ready === false) {
        const target: SchemaPreparationTarget = {
          kind: 'studio',
          candidateIds: [...selection],
          reviewHash: fresh.reviewHash,
          ...(edit ? { schemaEditCandidate: edit } : {}),
        };
        const input = { target, ifRevision: revision, commands: [], confirmedChanges: [] };
        // Nothing to decide about the values means that this is the whole save.
        const plan = await draftSave.save(inspected, saveTitle(inspected), input);
        if (!plan || !isCurrent()) return;
        assertSchemaPreparationDraft(plan, revision, inspectedDraft);
        if (plan.schemaHash !== fresh.schemaHash)
          throw new Error('The schema changed. Look at it and save again.');
        const attempt = {
          data: plan,
          input,
          requestId: `schema-preparation:${crypto.randomUUID()}`,
        };
        const priorHash =
          inspected?.currentSchema?.status === 'unbound' || fresh.workspace.binding === null
            ? null
            : (inspected?.currentSchema?.schemaHash ??
              (typeof fresh.workspace.binding?.schemaHash === 'string'
                ? fresh.workspace.binding.schemaHash
                : undefined));
        setPreparation({
          workspaceId: targetId,
          revision,
          target,
          inspectedDraft,
          attempt,
          targetInfo: {
            branch: persistedTarget.targetBranch,
            priorHash,
            priorDefinition:
              fresh.workspace.boundSchema ??
              (priorHash && draftView?.currentSchema?.schemaHash === priorHash
                ? draftView.currentSchema.definition
                : undefined),
          },
        });
        return;
      }
      if (inspected.hasChanges === false)
        throw new Error('The schema and the values are the same as in the last commit.');
      await draftSave.save(inspected, saveTitle(inspected));
    } catch (cause) {
      if (isCurrent())
        setError(cause instanceof Error ? cause.message : 'Your changes are not saved. Try again.');
    } finally {
      if (isCurrent()) {
        setApplying(false);
        void workspaces.refresh();
        void draftState.refresh();
        void reviewStatus.refresh();
        preview.refresh();
      }
    }
  }

  async function saveDefinition(
    contribution: Record<string, unknown>,
    intent: string,
    mappings = sourceMappings
  ) {
    if (!persistedTarget) throw new Error('Open a draft before saving the schema.');
    if (!selection.length && !currentBinding && !creatingBlank && !activeCandidate)
      throw new Error('Create a blank Schema or choose a source first.');
    const scope = reviewScope;
    const version = localEditVersion.current;
    const saved = await schemaEdit.save({
      workspaceId: persistedTarget.id,
      candidateIds: [...selection],
      ifRevision: savedCandidateRef?.revision ?? schemaEdit.candidate?.revision ?? 0,
      retryKey: `studio:${persistedTarget.id}:${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
      intent,
      origin: 'studio',
      localContribution: contribution.yschema === '0.1' ? {} : contribution,
      ...(contribution.yschema === '0.1'
        ? {
            schemaDefinition: contribution,
            sourceMappings: pruneSchemaMappings(mappings, contribution),
            baseSchemaHash: localBaseSchemaHash,
            ...(!usingSavedCandidate && schemaEdit.candidate ? { rebase: true } : {}),
          }
        : {}),
    });
    if (!mounted.current || activeReviewScope.current !== scope)
      throw new Error('The Schema editing context changed. Reopen the Draft.');
    // The read for the new Workspace revision may finish after the editor accepts more input.
    setAcknowledgedEditIdentity(
      editIdentityFor(
        `${saved.candidate.candidateId}:${saved.candidate.revision}`,
        !!currentBinding?.schemaHash &&
          saved.candidate.authoringDraft?.resultSchemaHash === currentBinding.schemaHash
      )
    );
    await workspaces.refresh();
    if (!mounted.current || activeReviewScope.current !== scope)
      throw new Error('The Schema editing context changed. Reopen the Draft.');
    setUsingSavedCandidate(true);
    setLocalContribution(structuredClone(saved.candidate.localContribution));
    if (localEditVersion.current === version) {
      setSchemaDefinition(undefined);
      setSavedCandidateRef({
        candidateId: saved.candidate.candidateId,
        revision: saved.candidate.revision,
      });
    }
    const receipt = {
      candidateId: saved.candidate.candidateId,
      revision: saved.candidate.revision,
      workspaceRevision: saved.workspaceRevision,
    };
    lastSavedEdit.current = receipt;
    return receipt;
  }

  function changeDefinitionOpen(open: boolean) {
    if (!open) {
      setSchemaDefinition(undefined);
      setLocalContribution(structuredClone(activeCandidate?.localContribution ?? {}));
      setSourceMappings(structuredClone(activeCandidate?.authoringDraft?.sourceMappings ?? []));
      setSavedCandidateRef(
        activeCandidate
          ? {
              candidateId: activeCandidate.candidateId,
              revision: activeCandidate.revision,
            }
          : undefined
      );
    }
    setDefinitionOpen(open);
  }

  const workflowInput = {
    draft: draftView,
    preview: data,
    hasDefinition: Boolean(selection.length || currentBinding || creatingBlank || activeCandidate),
  };
  const draftWorkflow = schemaWorkflowStatus(workflowInput);
  const reviewStatus = useSchemaReviewStatus(
    projectId,
    data && recoveredDefinitionReady && draftWorkflow.hasChanges ? (persistedTarget?.id ?? '') : '',
    persistedTarget?.revision
  );
  const workflow = reviewStatus.latest
    ? schemaWorkflowStatus({ ...workflowInput, latest: reviewStatus.latest })
    : draftWorkflow;
  const publication = useSchemaPublication({
    projectId,
    workspaceId,
    preview: data,
    candidateIds: selection,
    reason: readOnly
      ? 'Editing access is required to publish a Schema.'
      : editorUnavailable ||
          !recoveredDefinitionReady ||
          checkingPendingSchema ||
          definitionOpen ||
          applying ||
          preview.loading ||
          schemaEdit.pending
        ? (recoveryError ?? 'Finish the current Schema action before publishing.')
        : editorInvalid
          ? 'Fix field errors before publishing.'
          : dataDirty
            ? 'Save the Schema changes before publishing.'
            : data?.workspace &&
                persistedTarget &&
                data.workspace.revision !== persistedTarget.revision
              ? 'Check the current Workspace revision before publishing.'
              : undefined,
  });
  const canSave =
    !!data &&
    !editorUnavailable &&
    !applying &&
    !editorInvalid &&
    !preview.loading &&
    !definitionOpen &&
    recoveredDefinitionReady &&
    !checkingPendingSchema &&
    !schemaEdit.error &&
    !recoveryError &&
    !draftState.loading &&
    !draftState.error &&
    !reviewStatus.loading &&
    !reviewStatus.error &&
    (persistedTarget ? workflow.hasChanges && !workflow.rejected : selection.length > 0);
  const canDiscardSaved = Boolean(
    persistedTarget &&
      persistedTarget.revision !== undefined &&
      currentBinding?.schemaHash &&
      schemaEdit.candidate &&
      !savedEditIsApplied &&
      (schemaEdit.candidate.authoringDraft?.resultSchemaHash ||
        (activeCandidate && workflow.candidateChanged)) &&
      !workspaces.loading &&
      !schemaEdit.loading &&
      !schemaEdit.pending &&
      !schemaEdit.error &&
      !definitionOpen &&
      !applying
  );
  function askToDiscard() {
    if (
      !canDiscardSaved ||
      !persistedTarget ||
      persistedTarget.revision === undefined ||
      !schemaEdit.candidate ||
      !currentBinding?.schemaHash
    )
      return;
    setDiscardError(undefined);
    setDiscardRequest({
      workspaceId: persistedTarget.id,
      workspaceRevision: persistedTarget.revision,
      candidateRevision: schemaEdit.candidate.revision,
      bindingHash: currentBinding.schemaHash,
    });
  }
  async function discardSavedDraft() {
    if (!discardRequest || discarding.current) return;
    const request = discardRequest;
    const isCurrent = () => mounted.current && activeReviewScope.current === reviewScope;
    discarding.current = true;
    setApplying(true);
    setDiscardError(undefined);
    try {
      const bound = await reviewFlow.preview({
        workspaceId: request.workspaceId,
        candidateIds: [],
      });
      if (!isCurrent()) return;
      if (
        bound.workspace?.revision !== request.workspaceRevision ||
        bound.schemaHash !== request.bindingHash
      )
        throw new Error('The Workspace schema changed. Close this dialog and try again.');
      // Save a new candidate revision matching the effective contract. This does
      // not apply a Schema, migrate content, remove sources, or rewrite history.
      await schemaEdit.save({
        workspaceId: request.workspaceId,
        candidateIds: [],
        ifRevision: request.candidateRevision,
        retryKey: `studio-discard:${crypto.randomUUID()}`,
        origin: 'studio',
        intent: 'Discard saved Schema edits and restore the Workspace schema.',
        localContribution: {},
        schemaDefinition: bound.schema,
        baseSchemaHash: bound.schemaHash,
        sourceMappings: [],
        rebase: true,
      });
      if (!isCurrent()) return;
      setSelection([]);
      setUsingSavedCandidate(false);
      setSavedCandidateRef(undefined);
      setLocalContribution({});
      setSourceMappings([]);
      setSchemaDefinition(undefined);
      setEditorBase(undefined);
      setBlankWorkspace(undefined);
      setEditorInvalid(false);
      updateDataDirty(false);
      setEditorReset((value) => value + 1);
      setError(undefined);
      setDiscardRequest(undefined);
      void workspaces.refresh();
      void draftState.refresh();
      void reviewStatus.refresh();
      basePreview.refresh();
    } catch (cause) {
      if (isCurrent())
        setDiscardError(
          cause instanceof Error ? cause.message : 'Could not discard the Schema draft.'
        );
    } finally {
      discarding.current = false;
      if (isCurrent()) setApplying(false);
    }
  }
  const readingBranch = target?.targetBranch ?? requestedBranch ?? pinned?.branch ?? 'main';
  const readingHref = studioReaderHref(
    repositoryPath ?? getProjectIdRepoPath(projectId),
    readingBranch,
    new URLSearchParams(query),
    section,
    activeField,
    persistedTarget &&
      draftView?.currentSchema?.status === 'bound' &&
      draftView.basis?.refName === readingBranch &&
      draftView.workspaceRevision === persistedTarget.revision
      ? {
          id: persistedTarget.id,
          revision: draftView.workspaceRevision,
          hash: draftView.currentSchema.schemaHash,
        }
      : undefined
  );
  const saved = savedCandidateRef ?? activeCandidate;
  const previewWorkspace = data?.workspace;
  const unboundPreview =
    !!persistedTarget &&
    previewWorkspace?.id === persistedTarget.id &&
    previewWorkspace.revision === persistedTarget.revision &&
    previewWorkspace.binding === null;
  const adopted =
    draftView?.currentSchema?.status === 'bound'
      ? draftView.currentSchema.schemaHash
      : draftView?.currentSchema?.status === 'unbound' ||
          (!draftView?.currentSchema && !currentBinding && unboundPreview)
        ? null
        : currentBinding?.schemaHash;
  const studioDefinition =
    schemaDefinition ??
    (!hasSchemaEdit && basePreview.data?.workspace?.boundSchema
      ? basePreview.data.workspace.boundSchema
      : data?.schema);
  const head = target ? projectBranches.branchHeads[target.targetBranch] : undefined;
  const committed = useCommittedSchema(projectId, head ?? null);
  const rows = useMemo(() => schemaFieldRows(studioDefinition ?? {}), [studioDefinition]);
  const changes = useMemo(
    () => schemaRowChanges(rows, committed.snapshot?.definition),
    [rows, committed.snapshot]
  );
  const noSchema =
    !!persistedTarget &&
    !readOnly &&
    !currentBinding &&
    !selection.length &&
    !activeCandidate &&
    !creatingBlank;
  // The first schema of a branch has nothing to be compared with, so all of it is new.
  const firstSchema = head === null || committed.snapshot?.status === 'unbound';
  const toSave = useMemo(
    () =>
      firstSchema
        ? rows.map((row) => ({ kind: 'added' as const, crumbs: row.semanticPath.split('/') }))
        : changes.all,
    [changes, firstSchema, rows]
  );
  const editing =
    !!persistedTarget && !readOnly && !editorUnavailable && !needsDraft && !preparation;
  // Save can be pressed right after typing. It waits until the page has read the draft again.
  // A read that failed ends the wait: nothing is coming that could finish the save.
  const reading =
    preview.loading ||
    draftState.loading ||
    reviewStatus.loading ||
    pendingSchema.loading ||
    (!data && !preview.error);
  const stopped =
    editorInvalid || !!unreadable || saveState.status === 'conflict' || workflow.rejected;
  const [asked, setAsked] = useState<{ scope: string; title: string }>();
  const saveNow = useRef(saveAll);
  saveNow.current = saveAll;
  useEffect(() => {
    if (!asked || (reading && !stopped)) return;
    setAsked(undefined);
    if (asked.scope === reviewScope) void saveNow.current(asked.title);
  }, [asked, reading, reviewScope, stopped]);
  async function saveLater() {
    const leave = () => router.push(readingHref);
    // An edit that is not in the draft yet goes there first. What cannot be kept is asked about.
    if (dataDirty && !stopped && (await navigationRef.current?.save?.())) return leave();
    if (navigationRef.current) navigationRef.current.requestNavigation(leave);
    else leave();
  }
  const keepAgain = (
    <button type="button" onClick={() => void navigationRef.current?.save?.()}>
      Try again
    </button>
  );
  const saveNotice = editorInvalid ? (
    <span>
      Fix the marked field first.{' '}
      <button type="button" onClick={revealError}>
        Show the error
      </button>
    </span>
  ) : saveState.status === 'conflict' ? (
    <span>This draft changed somewhere else. Your edits are still here.</span>
  ) : saveState.status === 'failed' ? (
    <span>Your last edit is not in the draft yet. {keepAgain}</span>
  ) : unreadable || (data && !data.report.valid) ? (
    <span>Fix the schema first.</span>
  ) : workflow.rejected ? (
    <span>A review asked for changes. Change something to save again.</span>
  ) : dataDirty && preview.error ? (
    <span>The schema cannot be checked now. Your edits are still here.</span>
  ) : dataDirty || saveState.status === 'saving' ? (
    <output>Keeping your changes…</output>
  ) : undefined;
  function revealError() {
    if (section === invalidArea) navigationRef.current?.focusError?.();
    else {
      setSection(invalidArea);
      requestAnimationFrame(() => navigationRef.current?.focusError?.());
    }
  }
  function openField(path: string) {
    setRuleField(undefined);
    setSection('Structure');
    requestAnimationFrame(() => navigationRef.current?.openField?.(path));
  }
  function showSettings(path?: string) {
    setRuleField(path);
    setSection('Rules');
  }
  const sourceHref =
    schemaSourceHref(
      params?.get('returnTo') ?? null,
      projectId,
      workspaceId,
      target?.targetBranch ?? requestedBranch ?? undefined
    ) ??
    schemaStateReturn(
      params?.get('returnTo') ?? null,
      repositoryPath ?? getProjectIdRepoPath(projectId)
    );

  const usedSourceIds = new Set([
    ...selection,
    ...sourceMappings.flatMap((mapping) => (mapping.source ? [mapping.source.candidateId] : [])),
    ...candidates.items
      .filter(
        (candidate) =>
          candidate.source &&
          [...(data?.sources ?? []), ...(activeCandidate?.baseSources ?? [])].some(
            (source) => schemaSourceKey(source) === schemaSourceKey(candidate.source!)
          )
      )
      .map((candidate) => candidate.id),
  ]);
  const libraryHref = schemaBrowseHref(
    projectId,
    workspaceId,
    target?.targetBranch ?? requestedBranch ?? undefined,
    undefined,
    { section, field: activeField, rule: ruleField }
  );
  const sourceSelection = selection.length ? selection : currentImportIds;
  const sourceManager = (
    <SchemaSourceManager
      open={sourceManagerOpen && !editorUnavailable}
      key={`${projectId}:${workspaceId}`}
      onOpenChange={(open) => {
        if (open) setSourceManagerOpen(true);
        else closeImport();
      }}
      projectId={projectId}
      returnFocusRef={sourceManagerTrigger}
      workspaceLabel={target ? selectedWorkspaceTitle + ' · ' + target.targetBranch : undefined}
      selection={
        compositionRequest?.ids ??
        (requested ? [...new Set([...sourceSelection, requested])] : sourceSelection)
      }
      onImport={candidates.add}
      modules={modules}
      onRemove={(id) => {
        setSourceError(undefined);
        void candidates
          .remove(id)
          .catch((cause) =>
            setSourceError(
              cause instanceof Error ? cause.message : 'Could not remove the source. Try again.'
            )
          );
      }}
      removalBlockers={Object.fromEntries(
        (schemaEdit.error
          ? candidates.items.map((candidate) => candidate.id)
          : [...usedSourceIds]
        ).map((id) => [
          id,
          schemaEdit.error
            ? 'Reload the saved Schema before removing sources.'
            : 'Used by the current Schema draft. Keep this source available while editing.',
        ])
      )}
      pending={
        compositionSaving ||
        restoringSources ||
        applying ||
        schemaEdit.pending ||
        schemaEdit.loading ||
        candidates.pending
      }
      loading={candidates.loading}
      error={sourceError || candidates.error || undefined}
      composition={
        compositionRequest ? (
          <SchemaSourceComposition
            projectId={projectId}
            workspaceId={persistedTarget?.id ?? ''}
            candidates={candidates.items}
            selection={compositionRequest.ids}
            initialComposition={compositionRequest.choices}
            baseDefinition={compositionRequest.base}
            currentDefinition={compositionRequest.current}
            preserveRootEdits={
              compositionRequest.importWorkspaceRevision !== undefined ||
              compositionRequest.keepRoot
            }
            previousSelection={sourceSelection}
            onBack={() =>
              compositionRequest.importWorkspaceRevision !== undefined
                ? closeImport()
                : setCompositionRequest(undefined)
            }
            onSaved={closeImport}
            onSavingChange={setCompositionSaving}
            onSave={async (ids, composition, combined, definition) => {
              if (!persistedTarget) throw new Error('Select a saved Workspace.');
              const retainedMappings = pruneSchemaMappings(sourceMappings, definition);
              const previousRows = new Map(
                schemaFieldRows(compositionRequest.base ?? {}).map((row) => [row.path, row])
              );
              const nextRows = new Map(
                schemaFieldRows(combined.schema).map((row) => [row.path, row])
              );
              for (const mapping of retainedMappings.filter((entry) => !entry.source)) {
                const key = JSON.stringify(mapping.from),
                  previous = previousRows.get(key),
                  next = nextRows.get(key);
                if (
                  !previous ||
                  !next ||
                  JSON.stringify(previous.definition) !== JSON.stringify(next.definition) ||
                  JSON.stringify(basePreview.data?.origins[previous.semanticPath]) !==
                    JSON.stringify(combined.origins[next.semanticPath])
                )
                  throw new Error(
                    'This combination changes the source of a moved item. Undo that move before changing its source selection. Your draft is preserved.'
                  );
              }
              const saved = await schemaEdit.save({
                workspaceId: persistedTarget.id,
                candidateIds: ids,
                ifRevision: compositionRequest.revision,
                ifWorkspaceRevision:
                  compositionRequest.importWorkspaceRevision ??
                  compositionRequest.workspaceRevision,
                retryKey: `studio-rebase:${crypto.randomUUID()}`,
                origin: 'studio',
                intent: 'Combine pinned Schema sources and preserve local edits.',
                localContribution: {},
                schemaDefinition: definition,
                sourceMappings: retainedMappings,
                baseSchemaHash: combined.schemaHash,
                composition,
                rebase: true,
              });
              setEditorReset((value) => value + 1);
              setSelection(ids);
              setEditorBase(undefined);
              setSchemaDefinition(undefined);
              setLocalContribution({});
              setSavedCandidateRef({
                candidateId: saved.candidate.candidateId,
                revision: saved.candidate.revision,
              });
              updateDataDirty(false);
              await workspaces.refresh();
            }}
          />
        ) : null
      }
      onCombine={persistedTarget ? composeSources : undefined}
      combineDisabledReason={
        importBase.loading && currentImportIds.length > 0
          ? 'Checking current source versions…'
          : importBase.error && currentImportIds.length > 0
            ? importBase.error
            : schemaEdit.loading
              ? 'Wait for the saved Schema to finish loading.'
              : schemaEdit.error
                ? 'Reload the saved Schema before combining sources.'
                : definitionOpen
                  ? 'Finish editing YAML before combining sources.'
                  : editorInvalid
                    ? 'Fix the field errors before combining sources.'
                    : preview.loading
                      ? 'Wait for the current definition preview.'
                      : undefined
      }
    />
  );

  const retrySchema = () => {
    if (pendingSchema.error) pendingSchema.refresh();
    void workspaces.refresh();
    void candidates.refresh();
    void schemaEdit.refresh();
    void reviewStatus.refresh();
    void draftState.refresh();
    preview.refresh();
  };
  const hiddenEditorError =
    editorUnavailable && !dataDirty
      ? workspaces.error || schemaEdit.error || candidates.error || preview.error
      : undefined;

  return (
    <section aria-label="Schema" className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <BranchLoadError
        error={projectBranches.error}
        loading={projectBranches.loading}
        onRetry={projectBranches.refresh}
      />
      {!workspaces.loading && !workspaces.error && targetMismatch ? (
        <Alert title="This schema cannot be edited here" tone="error" layout="banner">
          Workspace {workspaceId} belongs to {selectedTarget?.targetBranch}, not {requestedBranch}.
          Select the matching branch before editing.
        </Alert>
      ) : null}
      {!workspaces.loading && !workspaces.error && workspaceId && !selectedTarget ? (
        <Alert title="This schema cannot be edited here" tone="error" layout="banner">
          Workspace {workspaceId} was not found in this project. Select a valid Workspace before
          applying.
        </Alert>
      ) : null}
      {!projectBranches.error &&
      !projectBranches.loading &&
      !workspaces.loading &&
      !workspaces.error &&
      !workspaceId &&
      requestedBranch &&
      !target ? (
        <Alert title="This schema cannot be edited here" tone="error" layout="banner">
          No Workspace is available for branch {requestedBranch}. Select a valid Workspace before
          editing.
        </Alert>
      ) : null}
      {workspaceSetupError ? (
        <Alert
          title="Your draft was not started"
          tone="error"
          layout="banner"
          actions={
            <Button variant="outline" size="sm" onClick={() => void setupWorkspace(true)}>
              Try again
            </Button>
          }
        >
          <p>{workspaceSetupError}</p>
        </Alert>
      ) : null}
      {targetCommitted ? (
        <output className="px-6 py-2 text-sm text-[var(--text-secondary)]">
          This Workspace is committed. Continue in Workspace to start the next iteration.{' '}
          <Link
            className="underline"
            href={draftHref(workspaceBase, target.targetBranch, target.id, userId)}
          >
            Open Workspace
          </Link>
        </output>
      ) : null}
      {error ? (
        <Alert title="That change was not made" tone="error" layout="banner">
          {error}
        </Alert>
      ) : null}
      {importIssue ? (
        <Alert
          title="The schema was not imported"
          tone="error"
          layout="banner"
          actions={
            <Button variant="outline" size="sm" onClick={closeImport}>
              Return to editor
            </Button>
          }
        >
          {importIssue}
        </Alert>
      ) : null}
      {draftState.error ? (
        <Alert
          title="We could not check your draft for changes."
          tone="error"
          layout="banner"
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void workspaces.refresh();
                void draftState.refresh();
              }}
            >
              Try again
            </Button>
          }
        >
          <p>{draftState.error}</p>
        </Alert>
      ) : null}
      {reviewStatus.error ? (
        <Alert
          title="We could not check this draft."
          tone="error"
          layout="banner"
          actions={
            <Button variant="outline" size="sm" onClick={() => void reviewStatus.refresh()}>
              Try again
            </Button>
          }
        >
          <p>{reviewStatus.error}</p>
        </Alert>
      ) : null}
      {hiddenEditorError ? (
        <Alert
          title="The schema did not load. Your work is safe."
          tone="error"
          layout="banner"
          actions={
            <Button size="sm" variant="outline" onClick={retrySchema}>
              Try again
            </Button>
          }
        >
          <p>{hiddenEditorError}</p>
        </Alert>
      ) : null}
      <SchemaStudioSurface
        setup={
          needsDraft && target && !dataDirty ? (
            readOnly ? (
              <StartRow
                icon={LockKeyhole}
                title="Edit access required"
                detail={target.targetBranch}
              />
            ) : (
              <StartRow icon={FilePlus2} title="No draft yet" detail={target.targetBranch}>
                <button
                  type="button"
                  data-primary
                  onClick={() => void setupWorkspace()}
                  disabled={settingUp}
                >
                  {settingUp ? 'Starting…' : 'Edit schema'}
                </button>
              </StartRow>
            )
          ) : undefined
        }
        hidden={!!preparation}
        moreRef={sourceManagerTrigger}
        libraryHref={!editorUnavailable && !readOnly ? libraryHref : undefined}
        readingHref={readingHref}
        onModules={
          !editorUnavailable && !readOnly && !applying
            ? () => setSourceManagerOpen(true)
            : undefined
        }
        blockers={
          blockers && (
            <SchemaBlockers
              items={blockers}
              fields={new Set(rows.map((row) => row.semanticPath))}
              onOpen={openField}
              live={Boolean(unreadable)}
            />
          )
        }
        empty={
          noSchema &&
          !canSave &&
          !editorUnavailable &&
          !draftState.loading &&
          !draftState.error &&
          !schemaEdit.error &&
          !reviewStatus.loading &&
          !reviewStatus.error
        }
        contextLocked={dataDirty || definitionOpen || applying}
        sections={{
          active: section,
          onSelect: (value, origin) => {
            setRuleField(undefined);
            if (origin === 'tab') {
              // Changes and History are looked into, so the next visit opens the fields.
              if (value === 'Changes' || value === 'Versions') setSection(value);
              else selectSection(value);
              const next = new URLSearchParams(query);
              setSchemaSection(next, value);
              window.history.replaceState(null, '', pathname + '?' + next + window.location.hash);
            } else setSection(value);
          },
          editing: !editorUnavailable || dataDirty,
          emptyBranch: !!needsDraft && projectBranches.branchHeads?.[setupBranch] === null,
          publication: publication.action,
          initialImpact: params?.get('schemaCompare') === 'impact',
          definition: studioDefinition,
          adopted,
          comparison: {
            projectId,
            workspace: persistedTarget ?? undefined,
            authoring: draftView,
            preview: data,
            label: dataDirty
              ? 'Unsaved edits'
              : saved
                ? 'Saved changes'
                : selection.length
                  ? 'Selected modules'
                  : 'Current draft',
            expectedCandidate: savedCandidateRef,
            returnToStudio: Boolean(savedCandidateRef && !dataDirty && !editorInvalid),
            hasCandidate: Boolean(hasSchemaEdit || dataDirty || selection.length || creatingBlank),
            error: editorInvalid
              ? 'Resolve errors in ' + invalidArea + ' first.'
              : draftState.error || preview.error || schemaEdit.error,
            pending:
              draftState.loading || preview.loading || recoveringDraft || waitingForLocalBase,
          },
          invalid: editorInvalid,
          invalidArea,
          actions: changes.all.length ? (
            <button type="button" className={page.tally} onClick={() => setSection('Changes')}>
              <ChangeTally rows={changes.all} />
            </button>
          ) : undefined,
        }}
        dataEditor={() =>
          editorUnavailable && !dataDirty ? null : (
            <SchemaDataEditor
              navigationRef={navigationRef}
              focusSemanticPath={initialField}
              onActiveField={setActiveField}
              onRevealError={revealError}
              studioSection={section}
              changes={changes.rows}
              ruleField={ruleField}
              onShowRules={showSettings}
              onShowStructure={() => {
                setRuleField(undefined);
                setSection('Structure');
              }}
              onInvalidArea={setInvalidArea}
              showSaveAction={false}
              externalActions
              workbenchFooter
              autoSave={!definitionOpen && !compositionRequest}
              autoSavePaused={!data?.report.valid}
              onSaveStateChange={setSaveState}
              onActionsAvailabilityChange={setEditorActions}
              onValidationChange={setEditorInvalid}
              provenance={data}
              definitionReceivedAt={preview.receivedAt}
              sourceIdentities={sourceIdentities}
              wholeSchemaSource={wholeSchemaSource}
              projectId={projectId}
              sources={candidates.items}
              browseHref={libraryHref}
              sourceFeedback={candidates.loading ? 'Loading sources…' : candidates.error}
              baseDefinition={
                editorBase?.schema ??
                activeCandidate?.baseDefinition ??
                basePreview.data?.workspace?.boundSchema ??
                basePreview.data?.schema
              }
              initialSourceMappings={activeCandidate?.authoringDraft?.sourceMappings}
              key={`${projectId}:${workspaceId}:${candidateSelectionKey}:${editorReset}`}
              initiallyDirty={creatingBlank && !savedCandidateRef}
              onCreateBlank={noSchema ? () => setBlankWorkspace(workspaceId) : undefined}
              initialDefinition={
                (editorBase?.workspaceBase === boundRevision ? editorBase.initial : undefined) ??
                ((selection.length || currentBinding || creatingBlank || activeCandidate) &&
                recoveredDefinitionReady &&
                data
                  ? !hasSchemaEdit && basePreview.data?.workspace?.boundSchema
                    ? basePreview.data.workspace.boundSchema
                    : data.schema
                  : undefined)
              }
              revisionKey={`${workspaceId}:${recoveredCandidateKey}:${candidateSelectionKey}:${boundRevision}`}
              disabledReason={
                recoveryError ??
                (checkingPendingSchema
                  ? 'Checking for pending Schema changes.'
                  : !persistedTarget
                    ? 'Select a saved Workspace to edit its Schema.'
                    : undefined)
              }
              pending={applying || canInspectBoundDefinition || readOnly}
              loading={
                (!persistedTarget && (workspaces.loading || projectBranches.loading)) ||
                (pendingSchema.loading && !canInspectBoundDefinition) ||
                preview.loading ||
                recoveringDraft ||
                schemaEdit.loading ||
                (definitionNeedsCandidates && candidates.loading)
              }
              previewError={
                workspaces.error ||
                recoveryError ||
                schemaEdit.error ||
                pendingSchema.error ||
                (definitionNeedsCandidates && candidates.error) ||
                preview.error
              }
              previewErrorExplained={Boolean(unreadable)}
              previewErrorAction={
                recoveryError && !dataDirty ? (
                  <Button
                    size="sm"
                    variant="canvas-outline"
                    disabled={restoringSources || candidates.pending || applying}
                    onClick={() => void restoreSavedSources()}
                  >
                    {restoringSources ? 'Restoring sources…' : 'Restore pinned sources'}
                  </Button>
                ) : undefined
              }
              onRetry={retrySchema}
              onDirtyChange={updateDataDirty}
              onPreview={(definition, mappings) => {
                ++localEditVersion.current;
                setBlocked(undefined);
                setSourceMappings(mappings ?? []);
                if (!editorBase && basePreview.data && data) {
                  setEditorBase({
                    workspaceBase: boundRevision,
                    schema: structuredClone(
                      activeCandidate?.baseDefinition ??
                        basePreview.data.workspace?.boundSchema ??
                        basePreview.data.schema
                    ),
                    hash: activeCandidate?.baseDefinition
                      ? String(activeCandidate.authoringDraft?.base.schemaHash)
                      : basePreview.data.schemaHash,
                    initial: structuredClone(
                      !hasSchemaEdit && basePreview.data.workspace?.boundSchema
                        ? basePreview.data.workspace.boundSchema
                        : data.schema
                    ),
                  });
                }
                setSchemaDefinition(definition);
                setSavedCandidateRef(undefined);
              }}
              onDiscard={() => {
                updateDataDirty(false);
                setBlankWorkspace(undefined);
                setSchemaDefinition(undefined);
                setEditorBase(undefined);
                setEditorReset((value) => value + 1);
                changeDefinitionOpen(false);
              }}
              onSave={async (definition, intent, mappings) => {
                const saved = await saveDefinition(definition, intent, mappings);
                return {
                  revisionKey: `${workspaceId}:${saved.candidateId}:${saved.revision}:${candidateSelectionKey}:${boundRevision}`,
                };
              }}
            />
          )
        }
        sourceHref={sourceHref}
        onCompose={
          named && persistedTarget && !editorUnavailable && !applying
            ? () => {
                const navigate = () =>
                  router.push(
                    draftHref(
                      workspaceBase,
                      persistedTarget.targetBranch,
                      persistedTarget.id,
                      userId
                    )
                  );
                if (navigationRef.current) navigationRef.current.requestNavigation(navigate);
                else navigate();
              }
            : undefined
        }
        branchControl={
          <StateBranchControls
            key={JSON.stringify([projectId, workspaceId, target?.targetBranch])}
            branch={target?.targetBranch ?? requestedBranch ?? pinned?.branch ?? ''}
            branchOptions={Array.from(new Set(draftWorkspaces.map((item) => item.targetBranch)))}
            headCommitHash={
              target ? (projectBranches.branchHeads[target.targetBranch] ?? null) : null
            }
            disabled={
              !draftWorkspaces.length ||
              applying ||
              (!loadSchemaInventory && (workspaces.loading || projectBranches.loading))
            }
            onOpen={loadSchemaInventory}
            loading={workspaces.loading || projectBranches.loading}
            showCreate={false}
            onCreateBranch={target ? createSchemaBranch : undefined}
            requestCreateNavigation={(create) => {
              if (navigationRef.current) navigationRef.current.requestNavigation(create);
              else create();
            }}
            onBranchChange={(nextBranch) =>
              changeWorkspace(resolveStudioWorkspaceId(draftWorkspaces, '', nextBranch))
            }
          />
        }
        status={
          blockers ||
          editorInvalid ||
          saveState.status === 'conflict' ||
          saveState.status === 'failed'
            ? 'Blocked'
            : workflow.matchesReview && workflow.hasChanges && !workflow.rejected && !dataDirty
              ? 'Ready'
              : dataDirty || workflow.hasChanges
                ? 'Draft'
                : undefined
        }
        pending={applying || preview.loading || candidates.pending}
        canEditDefinition={Boolean(
          !readOnly &&
            persistedTarget &&
            recoveredDefinitionReady &&
            !checkingPendingSchema &&
            (schemaDefinition || data) &&
            (selection.length || currentBinding || creatingBlank || activeCandidate) &&
            !editorInvalid &&
            !applying &&
            !schemaEdit.pending &&
            !schemaEdit.loading &&
            !definitionOpen
        )}
        onEditDefinition={() => {
          const initial =
            schemaDefinition ??
            (!hasSchemaEdit && basePreview.data?.workspace?.boundSchema
              ? basePreview.data.workspace.boundSchema
              : data?.schema);
          if (!initial || (!editorBase && !basePreview.data)) return;
          if (!editorBase && basePreview.data)
            setEditorBase({
              workspaceBase: boundRevision,
              schema: structuredClone(
                activeCandidate?.baseDefinition ??
                  basePreview.data.workspace?.boundSchema ??
                  basePreview.data.schema
              ),
              hash: activeCandidate?.baseDefinition
                ? String(activeCandidate.authoringDraft?.base.schemaHash)
                : basePreview.data.schemaHash,
              initial: structuredClone(initial),
            });
          lastSavedEdit.current = undefined;
          setYamlInitial(structuredClone(initial));
          setDefinitionOpen(true);
        }}
        onPublish={publication.action.open}
        publishBlocker={publication.action.blocker}
        onUndo={() => navigationRef.current?.undo?.()}
        canUndo={!editorUnavailable && editorActions.undo && !definitionOpen && !applying}
        onDiscard={() => navigationRef.current?.discard?.()}
        canDiscard={!editorUnavailable && editorActions.discard && !definitionOpen && !applying}
        onDiscardSaved={askToDiscard}
        canDiscardSaved={canDiscardSaved}
      />
      {editing || draftSave.saving ? (
        <SchemaSaveBar
          key={`save ${reviewScope}`}
          changes={toSave}
          hidden={workflow.hasChanges}
          view={draftView}
          branch={target?.targetBranch ?? setupBranch}
          branches={projectBranches.branches}
          needsPullRequest={
            projectBranches.branchInfo[target?.targetBranch ?? setupBranch]?.needsPullRequest
          }
          onNewBranch={target ? (name) => createSchemaBranch(name, target.targetBranch) : undefined}
          busy={applying || !!asked}
          blocked={stopped || (!reading && !canSave)}
          notice={saveNotice}
          draftHref={workspaceShellLocation(workspaceBase, target?.targetBranch ?? setupBranch)}
          reviewHref={draftReviewHref(workspaceBase, target?.targetBranch ?? setupBranch)}
          commit={draftSave}
          onSave={(title) => setAsked({ scope: reviewScope, title })}
          onLeave={() => void saveLater()}
          onDiscard={canDiscardSaved ? askToDiscard : undefined}
        />
      ) : null}
      {sourceManager}
      <Dialog
        open={!!discardRequest && !editorUnavailable}
        onOpenChange={(open) => {
          if (!open && !discarding.current) setDiscardRequest(undefined);
        }}
      >
        <DialogContent showCloseButton={!applying}>
          <DialogHeader>
            <DialogTitle>Discard all schema changes?</DialogTitle>
            <DialogDescription>
              The schema goes back to the one this draft uses. Content edits and modules are kept.
            </DialogDescription>
          </DialogHeader>
          {discardError ? (
            <p role="alert" className="text-sm text-[var(--status-error)]">
              {discardError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              variant="canvas-outline"
              size="sm"
              disabled={applying}
              onClick={() => setDiscardRequest(undefined)}
            >
              Keep changes
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={applying}
              onClick={() => void discardSavedDraft()}
            >
              {applying ? 'Discarding…' : 'Discard changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {definitionOpen ? (
        <SchemaYamlEditor
          autoSave
          autoSavePaused={!data?.report.valid}
          open={definitionOpen}
          onOpenChange={setDefinitionOpen}
          workspaceTitle={selectedWorkspaceTitle}
          initialDefinition={yamlInitial}
          initiallyDirty={dataDirty}
          onSave={async (definition, intent) => {
            await saveDefinition(
              definition,
              intent,
              pruneSchemaMappings(sourceMappings, definition)
            );
            setEditorBase((current) =>
              current ? { ...current, initial: structuredClone(definition) } : current
            );
            updateDataDirty(false);
            setEditorInvalid(false);
            setEditorReset((value) => value + 1);
          }}
        />
      ) : null}
      {move && move.workspaceId === persistedTarget?.id && (
        <DraftRootDialog
          placement={move.placement}
          stale={
            readOnly ||
            persistedTarget.revision !== move.placement.view.workspaceRevision ||
            !!(draftView && !matchesReviewDraft(draftView, move.placement.view))
          }
          onClose={() => setMove(undefined)}
          onSave={async (input) => {
            await reviewFlow.moveFields(move.workspaceId, input);
            await workspaces.refresh();
            preview.refresh();
          }}
        />
      )}
      {preparation ? (
        <SchemaContentPreparationDialog
          projectId={projectId}
          workspaceId={preparation.workspaceId}
          revision={preparation.revision}
          target={preparation.target}
          inspectedDraft={preparation.inspectedDraft}
          initialAttempt={preparation.attempt}
          targetInfo={preparation.targetInfo}
          superseded={
            persistedTarget?.id !== preparation.workspaceId ||
            persistedTarget.targetBranch !== preparation.targetInfo.branch ||
            (persistedTarget.revision !== undefined &&
              persistedTarget.revision > preparation.revision) ||
            !!(
              preparation.target.kind === 'studio' &&
              preparation.target.schemaEditCandidate &&
              schemaEdit.candidate &&
              schemaEdit.candidate.revision > preparation.target.schemaEditCandidate.revision
            )
          }
          next="commit"
          open
          embedded
          onOpenChange={(open) => {
            if (!open) setPreparation(undefined);
          }}
          onPrepared={(saved) => commitDraft(preparation.workspaceId, saved)}
          onKept={async () => {
            setPreparation(undefined);
            await workspaces.refresh();
            preview.refresh();
          }}
        />
      ) : null}
      {publication.dialog}
    </section>
  );
}

function contributionHasContent(contribution: Record<string, unknown>): boolean {
  return (
    ['nodes', 'relationTypes', 'functions'].some((key) => {
      const value = contribution[key];
      return Boolean(value && typeof value === 'object' && Object.keys(value).length);
    }) ||
    (Array.isArray(contribution.rules) && contribution.rules.length > 0)
  );
}
