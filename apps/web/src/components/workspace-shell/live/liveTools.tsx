import type {
  AssistantSchemaSettingsView,
  WorkspaceAuthoringAction,
  WorkspaceAuthoringCard,
  WorkspaceAuthoringView,
  WorkspaceDisplayTarget,
  WorkspaceGenerationPreview,
} from '@t3x-dev/api-client';
import {
  ClipboardCheck,
  Clock3,
  FileDiff,
  FileQuestion,
  FileSearch,
  Layers,
  ListChecks,
  ReceiptText,
} from 'lucide-react';
import { type ReactNode, useContext } from 'react';
import { AssistantSchemaSettingsDetails } from '@/components/workspaces/AssistantSchemaSettingsCard';
import { CommittedResult } from '@/components/workspaces/WorkspaceCardSearch';
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import { isMoved } from '@/domain/changes/moves';
import { shortHash } from '@/domain/format/formatters';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { type CommitCardLocation, commitCardLocation } from '@/domain/workspaces/cardSearch';
import { chatReference, replyFields } from '@/domain/workspaces/chatReferences';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import type { DraftStructureNode } from '@/domain/workspaces/draftStructure';
import { cardFromDraftOp, writtenReason } from '@/domain/workspaces/manualStaging';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import {
  type ChatScope,
  type ProposalBlock,
  type Reply,
  sameDraft,
} from '@/domain/workspaces/richMessages';
import type { ShellEdits } from '@/hooks/workspaces/useShellEdits';
import type { ManualReceipt } from '@/hooks/workspaces/useShellSave';
import type { Tool, ToolEntry } from '../shell';
import { ActivityCard, actionRange, receiptLabel } from './ActivityCard';
import { changesTool } from './ChangesCard';
import { CommittedContent, ContentReader } from './ContentReader';
import { editorId, LiveEditing } from './FieldEditor';
import { DraftPreview } from './ProposalCards';
import { ProposalHeadline, ProposalSummary } from './ProposalChanges';
import { ChangeRows, CommitChanges, ReadCard, ValueSummary } from './ReadCards';
import { ActionLookup, ActionReceipt, ProposalReceipt, UnchangedReceipt } from './Receipt';
import { restoreShare, shareTool } from './RepositoryTools';
import styles from './RichMessage.module.css';

export type ReadTool = Tool & { headline?: ReactNode; summary?: ReactNode; identity?: string };

interface CatalogInput {
  scope: ChatScope;
  view: WorkspaceAuthoringView;
  rows: DraftStructureNode[];
  actions: WorkspaceAuthoringAction[];
  cards: Record<string, WorkspaceAuthoringCard[]>;
  revision: number;
  savedManual?: ManualReceipt;
  unknownSave?: boolean;
  local?: Pick<ShellEdits, 'items' | 'preview'>;
}

function reading(
  id: string,
  label: string,
  icon: Tool['icon'],
  tone: Tool['tone'],
  identity: string,
  summary: ReactNode,
  body: ReactNode,
  entry?: ToolEntry,
  versionLabel?: string
): ReadTool {
  const tool: ReadTool = {
    id,
    label,
    tabLabel: versionLabel ? label + ' · ' + versionLabel : undefined,
    icon,
    tone,
    pinnedRead: true,
    identity,
    summary,
    entries: entry ? [entry] : [],
    render: () => (
      <ReadCard tool={tool} identity={identity}>
        {body}
      </ReadCard>
    ),
  };
  return tool;
}

export const readNav = { browse: { label: 'Content' }, history: { label: 'Activity' } };
// The picker keeps the same names and icons before and after the first draft.
export const commonReads = {
  browse: ['Browse content', Layers, 'blue'],
  history: ['Activity', Clock3, 'orange'],
} as const;
export function committedContentTool(scope: ChatScope, branch: string, hash: string) {
  const tool = reading(
    encodeURIComponent(
      JSON.stringify([scope.projectId, scope.workspaceId, 'committed-content', hash])
    ),
    ...commonReads.browse,
    branch + ' · Committed · ' + shortHash(hash),
    null,
    <CommittedContent projectId={scope.projectId} hash={hash} />,
    { section: 'common' },
    shortHash(hash)
  );
  return { ...tool, nav: readNav.browse };
}

function CompareLink({ tool, children }: { tool: Tool; children: ReactNode }) {
  const editing = useContext(LiveEditing);
  if (!editing) return null;
  return (
    <button type="button" className={styles.link} onClick={() => editing.open(tool)}>
      {children}
    </button>
  );
}

// Search, an assistant suggestion and a Markdown fragment all use these exact
// targets. Only the picker follows a newer Draft. An open comparison stays pinned.
export function liveTools({
  scope,
  view,
  rows,
  actions,
  cards,
  local,
  savedManual,
  unknownSave,
}: CatalogInput) {
  const { projectId, workspaceId } = scope;
  const { baseDigest, refHead, refName, contentEpoch } = view.basis;
  const id = (...parts: unknown[]) =>
    encodeURIComponent(JSON.stringify([projectId, workspaceId, ...parts]));
  const range = (kind: string, path?: string) =>
    id(kind, contentEpoch, baseDigest, refHead, view.compositionRevision, path);
  const draft = 'Draft on ' + refName;
  const base = refHead
    ? 'Last commit'
    : refHead === null
      ? 'Empty branch'
      : 'Last commit unavailable';
  const diff = composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves);
  const tools: ReadTool[] = [];
  const fields = new Map<string, ReadTool>();
  const activity = new Map<string, ReadTool>();
  const common = { section: 'common' as const };
  const commit = (hash: string) =>
    reading(
      id('commit', hash),
      'Changes in ' + shortHash(hash),
      FileDiff,
      'blue',
      'Commit base → ' + shortHash(hash),
      null,
      <>
        <CommitChanges projectId={projectId} hash={hash} />
        <CompareLink tool={shareTool(projectId, refName, hash)}>Share this version</CompareLink>
      </>,
      { section: 'search', keywords: 'commit changes ' + hash }
    );
  // The list follows the working draft. Activity and History keep the earlier versions.
  const changes: ReadTool = {
    ...changesTool(
      local?.items.length ?? 0,
      unknownSave,
      new Set([
        ...diff.filter(isMoved).map(({ path }) => `moved:${path}`),
        ...replyFields([...diff, ...(local?.items.map(({ card }) => card) ?? [])]).map(
          ({ path }) => path
        ),
      ]).size
    ),
    identity: base + ' → ' + draft,
    summary: <ChangeRows compact cards={diff} />,
  };
  const browse =
    view.current === undefined
      ? undefined
      : reading(
          range('content'),
          ...commonReads.browse,
          refName,
          <ValueSummary value={view.current} />,
          <ContentReader scope={scope} view={view} />,
          common
        );
  if (browse) {
    browse.nav = readNav.browse;
    tools.push(browse);
  }
  tools.push(changes);
  const comparisons = [{ id: range('changes'), identity: changes.identity, cards: diff }];
  if (refHead) tools.push(commit(refHead));
  if (local?.items.length) {
    const { items, preview } = local;
    // The Shell only stages field sets. A second edit to the same path replaces
    // its endpoint, not its original value. A full reversal drops out of the diff.
    const paths = new Map(items.map((item) => [item.card.path, item.operation]));
    const cards =
      preview.document === undefined
        ? undefined
        : composeDraftChangeCards(
            [...paths.values()].map((op) => cardFromDraftOp(view.current, preview.document, op)),
            view.current,
            preview.document
          );
    if (cards)
      comparisons.unshift({
        id: id(
          'local',
          contentEpoch,
          baseDigest,
          refHead,
          view.compositionRevision,
          items.map((item) => item.id)
        ),
        identity: draft + ' → Not saved',
        cards,
      });
  }

  // A linked review shows its exact snapshot. Decisions stay in the Changes card.
  const snapshot = (snapshotId: string): ReadTool => ({
    id: id('snapshot', snapshotId),
    label: 'Review · ' + snapshotId.slice(0, 12),
    icon: ClipboardCheck,
    tone: 'purple',
    pinnedRead: true,
    entries: [{ section: 'search', keywords: 'fixed review ' + snapshotId }],
    render: () => (
      <WorkspaceSnapshotReview
        projectId={projectId}
        workspaceId={workspaceId}
        snapshotId={snapshotId}
        tool={{ hidden: false }}
      />
    ),
  });

  const history = reading(
    range('activity'),
    ...commonReads.history,
    draft,
    <p>{actions.length} recent actions</p>,
    <ActivityCard
      projectId={projectId}
      view={view}
      actions={actions}
      cards={cards}
      targets={activity}
      changes={changes}
    />,
    common
  );
  history.nav = readNav.history;
  tools.push(history);
  if (view.fixedReview) tools.push(snapshot(view.fixedReview.snapshotId));
  for (const row of rows) {
    if (!row.path) continue;
    const label = authoringSemanticPath(row.path) ?? row.path;
    const tool = reading(
      range('field', row.path),
      label,
      FileSearch,
      'blue',
      refName,
      <ValueSummary value={row.value} />,
      <ContentReader scope={scope} view={view} path={row.path} />,
      {
        section: 'search',
        keywords:
          row.path +
          ' ' +
          row.key +
          ' ' +
          (typeof row.value === 'string' ? row.value : row.preview),
      }
    );
    tool.fieldTab = { mode: 'read', path: label };
    fields.set(row.path, tool);
    tools.push(tool);
  }

  function actionTool(
    action: WorkspaceAuthoringAction,
    details: WorkspaceAuthoringCard[] | undefined = cards[action.actionId]
  ): ReadTool {
    return {
      id: id('action', contentEpoch, action.actionId),
      label: 'Receipt',
      tabLabel: receiptLabel(action),
      icon: ReceiptText,
      tone: 'teal',
      pinnedRead: true,
      headline: details && <ProposalHeadline cards={details} />,
      summary: details ? (
        <ProposalSummary cards={details} />
      ) : (
        <p>{writtenReason(action) ?? 'Open the receipt to see what was saved.'}</p>
      ),
      entries: [
        {
          section: 'search',
          label: receiptLabel(action),
          keywords: [
            'save saved draft action',
            action.actionId,
            action.actor?.id,
            action.reason,
            actionRange(action),
            ...(details ?? []).map((card) => card.path),
          ].join(' '),
        },
      ],
      render: () =>
        details ? (
          <ActionReceipt projectId={projectId} action={action} cards={details} />
        ) : (
          <ActionLookup scope={scope} actionId={action.actionId} known={action} />
        ),
    };
  }

  for (const action of actions) {
    const tool = actionTool(action);
    activity.set(action.actionId, tool);
    tools.push(tool);
  }
  if (savedManual) {
    const alias = 'manual-receipt';
    const { action } = savedManual.outcome;
    const recorded = action && activity.get(action.actionId);
    if (recorded) recorded.aliases = [alias];
    else if (action) {
      // The save is confirmed even while the draft that lists it cannot be read.
      const known = savedManual.cards.length ? savedManual.cards : undefined;
      tools.push({ ...actionTool(action, known), aliases: [alias] });
    } else
      tools.push({
        id: id('manual', contentEpoch, savedManual.input.request_id),
        label: 'Receipt',
        aliases: [alias],
        icon: ReceiptText,
        tone: 'teal',
        entries: [{ section: 'search', keywords: savedManual.input.request_id }],
        pinnedRead: true,
        render: () => <UnchangedReceipt receipt={savedManual} />,
      });
  }
  function display(target: WorkspaceDisplayTarget, reply: Reply) {
    if (reply.unavailable) return;
    if (target.kind === 'action')
      return !reply.subject || reply.subject.contentEpoch === contentEpoch
        ? activity.get(target.actionId)
        : undefined;
    if (!sameDraft(reply.subject, view)) return;
    switch (target.kind) {
      case 'field':
        return fields.get(target.path);
      case 'changes':
        return changes;
      case 'content':
        return browse;
      case 'activity':
        return history;
      case 'review':
        return !reply.subject || reply.subject.workspaceRevision === view.workspaceRevision
          ? changes
          : undefined;
    }
  }

  function proposal(
    block: ProposalBlock,
    preview?: WorkspaceGenerationPreview,
    saved?: WorkspaceAuthoringAction
  ) {
    if (saved) return activity.get(saved.actionId) ?? actionTool(saved);
    if (!preview) return receipt(block.operationId, block.transitionId);
    return {
      id: id(
        'proposal',
        block.transitionId,
        preview.compositionRevision,
        block.operationId,
        preview.workspaceRevision,
        contentEpoch,
        baseDigest,
        refHead
      ),
      label: 'Proposal preview',
      tabLabel: proposalChanges(preview.cards).headline,
      icon: ListChecks,
      tone: 'purple',
      pinnedRead: true,
      entries: [],
      headline: <ProposalHeadline cards={preview.cards} />,
      summary: <ProposalSummary cards={preview.cards} />,
      render: () => <DraftPreview block={block} preview={preview} projectId={projectId} />,
    } satisfies ReadTool;
  }

  function receipt(operationId: string, transitionId: string): ReadTool {
    const block = { kind: 'proposal' as const, operationId, transitionId };
    return {
      id: id('receipt', operationId, transitionId),
      label: 'Receipt',
      tabLabel: 'Receipt · ' + transitionId.replace(/^trn_/, '').slice(0, 7),
      icon: ReceiptText,
      tone: 'teal',
      pinnedRead: true,
      entries: [],
      render: ({ showCaption }) => (
        <ProposalReceipt scope={scope} block={block} showCaption={showCaption} />
      ),
    };
  }

  function reference(href: string, reply: Reply, turn?: ReadTool) {
    if (reply.unavailable) return;
    if (href === '#workspace-reply') return turn;
    const target = chatReference(href);
    if (!target) return;
    if (target.kind === 'review' && target.snapshotId) return snapshot(target.snapshotId);
    if (target.kind === 'review' || target.kind === 'field' || target.kind === 'changes')
      return display(target, reply);
  }

  function change(comparison: (typeof comparisons)[number], card: WorkspaceAuthoringCard) {
    return reading(
      id('difference', comparison.id, card.nodeId, card.path, card.beforePath, card.afterPath),
      'Field change',
      FileDiff,
      'blue',
      comparison.identity ?? '',
      null,
      <>
        <ChangeRows cards={[card]} />
        <CompareLink tool={changes}>View changes</CompareLink>
      </>,
      undefined,
      authoringSemanticPath(card.path) ?? card.path
    );
  }

  function schema(record: AssistantSchemaSettingsView) {
    return reading(
      id(
        'definition',
        record.conversationId,
        record.settingsId,
        record.revision,
        record.schemaHash,
        record.status
      ),
      'Schema change',
      FileDiff,
      'blue',
      'Draft on ' + refName,
      null,
      <AssistantSchemaSettingsDetails record={record} />,
      undefined,
      record.settings.newName ?? record.settings.name
    );
  }

  function committedCard(hash: string, card: CommitCardLocation & { title?: string }) {
    return reading(
      id('committed-card', hash, card.beforeSequence, card.source),
      'Committed change',
      FileDiff,
      'blue',
      'Commit ' + shortHash(hash),
      null,
      <>
        <CommittedResult projectId={projectId} selection={{ hash, card }} />
        <CompareLink tool={commit(hash)}>All changes in {shortHash(hash)}</CompareLink>
      </>,
      undefined,
      shortHash(hash) + (card.title ? ' · ' + card.title : '')
    );
  }

  // Direct links can open reads that are absent from the current picker.
  // Never map an old comparison or preview to the latest Draft.
  function restoreRead(address: string) {
    if (address.startsWith('share:')) return restoreShare(projectId, refName, address);
    let parts: unknown;
    try {
      parts = JSON.parse(decodeURIComponent(address));
    } catch {
      return;
    }
    if (!Array.isArray(parts)) return;
    const [project, workspace, kind, first, second] = parts;
    if (project !== projectId || workspace !== workspaceId || typeof first !== 'string' || !first)
      return;
    if (kind === 'committed-content' && address === id(kind, first))
      return committedContentTool(scope, refName, first);
    if (kind === 'field') {
      // Never restore a value from session storage. A matching live path and
      // base identify the expired tab, not permission to substitute its value.
      const revision = parts[6];
      const path = parts[7];
      const current = fields.get(path);
      if (
        !current ||
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        revision >= view.compositionRevision ||
        address !== id('field', contentEpoch, baseDigest, refHead, revision, path)
      )
        return;
      const unavailable = reading(
        address,
        current.label,
        FileQuestion,
        'orange',
        draft + ' · ' + current.label,
        null,
        <>
          <p>This earlier draft is no longer available.</p>
          <CompareLink tool={current}>Open the current field</CompareLink>
        </>,
        undefined,
        'earlier draft'
      );
      unavailable.fieldTab = { mode: 'read', path: current.label, version: 'earlier draft' };
      return unavailable;
    }
    if (kind === 'committed-card') {
      const location = commitCardLocation(second, parts[5]);
      if (!location) return;
      const result = committedCard(first, location);
      return result.id === address ? result : undefined;
    }
    if (kind === 'difference') {
      const comparison = comparisons.find((item) => item.id === first);
      const card = comparison?.cards.find(
        (card) => card.nodeId === second && card.path === parts[5]
      );
      if (!comparison || !card) return;
      const result = change(comparison, card);
      if (result.id === address) return result;
      return;
    }
    if (kind === 'commit' && address === id(kind, first)) return commit(first);
    if (kind === 'snapshot' && address === id(kind, first)) return snapshot(first);
    if (typeof second !== 'string' || !second || address !== id(kind, first, second)) return;
    if (kind === 'receipt') return receipt(first, second);
    if (
      first === contentEpoch &&
      (kind === 'action' || (kind === 'manual' && second.startsWith('manual-')))
    )
      return {
        id: address,
        label: 'Receipt',
        icon: ReceiptText,
        tone: 'teal',
        pinnedRead: true,
        entries: [],
        render: () => <ActionLookup scope={scope} actionId={second} />,
      } satisfies ReadTool;
  }

  return {
    tools,
    display,
    proposal,
    reference,
    restoreRead,
    changes,
    browse,
    commit,
    history,
    fromState(address: string) {
      const matches = rows.filter(
        (row) => (authoringSemanticPath(row.path) ?? row.path) === address
      );
      if (matches.length !== 1) return;
      const path = matches[0].path;
      const tool = fields.get(path);
      if (tool) return { tool, editor: editorId(path) };
    },
    committedCard,
    comparisons,
    change,
    schema,
  };
}

export type LiveTools = ReturnType<typeof liveTools>;

// Keep the common order stable. A search hit appears once, even if also suggested.
export function withSuggestion(tools: Tool[], suggestion?: ReadTool, suggestedBy?: string) {
  if (!suggestion) return tools;
  const tool = { ...suggestion, suggestedBy };
  const recommended: ToolEntry = { section: 'current' };
  if (!tools.some((item) => item.id === tool.id))
    return [...tools, { ...tool, entries: [recommended] }];
  return tools.map((item) => {
    if (item.id !== tool.id) return item;
    const entries = item.entries ?? [];
    return {
      ...item,
      suggestedBy,
      entries: entries.some((entry) => entry.section === 'common')
        ? [...entries, recommended]
        : entries.map((entry) => ({ ...entry, section: 'current' as const })),
    };
  });
}
