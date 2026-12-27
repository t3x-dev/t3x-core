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
import { shortHash } from '@/domain/format/formatters';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { type CommitCardLocation, commitCardLocation } from '@/domain/workspaces/cardSearch';
import { chatReference } from '@/domain/workspaces/chatReferences';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import type { DraftStructureNode } from '@/domain/workspaces/draftStructure';
import { cardFromDraftOp } from '@/domain/workspaces/manualStaging';
import {
  type ChatScope,
  type ProposalBlock,
  type Reply,
  sameDraft,
} from '@/domain/workspaces/richMessages';
import type { ShellEdits } from '@/hooks/workspaces/useShellEdits';
import type { ManualReceipt } from '@/hooks/workspaces/useShellSave';
import type { Tool, ToolEntry } from '../shell';
import { ActionRecord, ActivityCard, actionRange } from './ActivityCard';
import { CommittedContent, ContentReader } from './ContentReader';
import { editorId, LiveEditing } from './FieldEditor';
import { DraftPreview, manualRange, ProposalReceipt, SaveReceipt } from './ProposalCards';
import { ProposalHeadline, ProposalSummary } from './ProposalChanges';
import {
  ActionDetails,
  ChangeRows,
  CommitChanges,
  FixedReview,
  ReadCard,
  ValueSummary,
} from './ReadCards';
import { restoreShare, shareTool } from './RepositoryTools';
import { ReviewCard } from './ReviewCard';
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

// The picker keeps the same names and icons before and after the first draft.
export const commonReads = {
  browse: ['Browse content', Layers, 'blue'],
  changes: ['View changes', FileDiff, 'teal'],
  history: ['Activity', Clock3, 'orange'],
} as const;
export const reviewEntry = {
  label: 'Review scope',
  icon: ClipboardCheck,
  tone: 'purple',
} as const;

export function committedContentTool(scope: ChatScope, branch: string, hash: string) {
  return reading(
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
export function liveTools({ scope, view, rows, actions, cards, local, savedManual }: CatalogInput) {
  const { projectId, workspaceId } = scope;
  const { baseDigest, refHead, refName, contentEpoch } = view.basis;
  const id = (...parts: unknown[]) =>
    encodeURIComponent(JSON.stringify([projectId, workspaceId, ...parts]));
  const range = (kind: string, path?: string) =>
    id(kind, contentEpoch, baseDigest, refHead, view.compositionRevision, path);
  const content = refName + ' · Content r' + view.compositionRevision;
  const base = refHead
    ? 'Base ' + shortHash(refHead)
    : refHead === null
      ? 'Empty base'
      : 'Base unavailable';
  const version = 'r' + view.compositionRevision;
  const versionDetails = (
    <details>
      <summary>Version details</summary>
      {refHead && (
        <p>
          Base commit <code>{refHead}</code>
        </p>
      )}
      <p>
        Base state <code>{baseDigest}</code>
      </p>
    </details>
  );
  const diff = composeDraftChangeCards(view.netDiff, view.base, view.current);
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
  const changes = reading(
    range('changes'),
    ...commonReads.changes,
    base + ' → Saved draft · ' + content,
    <ChangeRows compact cards={diff} />,
    <>
      <ChangeRows cards={diff} />
      {refHead && <CompareLink tool={commit(refHead)}>Changes in {shortHash(refHead)}</CompareLink>}
      {versionDetails}
    </>,
    common,
    (refHead ? shortHash(refHead) + ' → ' : '') + version
  );
  const browse =
    view.current === undefined
      ? undefined
      : reading(
          range('content'),
          ...commonReads.browse,
          refName,
          <ValueSummary value={view.current} />,
          <ContentReader scope={scope} view={view} />,
          common,
          version
        );
  if (browse) tools.push(browse);
  tools.push(changes);
  const comparisons = [{ tool: changes, cards: diff }];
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
    const diffTool = reading(
      id(
        'local',
        contentEpoch,
        baseDigest,
        refHead,
        view.compositionRevision,
        items.map((item) => item.id)
      ),
      'Local changes',
      FileDiff,
      'blue',
      'Saved draft · ' +
        content +
        ' → Working copy · ' +
        items.length +
        (items.length === 1 ? ' edit' : ' edits'),
      null,
      <>
        {cards ? <ChangeRows cards={cards} /> : <p role="alert">{preview.error}</p>}
        <CompareLink tool={changes}>View saved changes</CompareLink>
        {versionDetails}
      </>,
      { section: 'more' },
      version + ' → Local · ' + items.length
    );
    diffTool.aliases = ['local-changes'];
    tools.push(diffTool);
    if (cards) comparisons.unshift({ tool: diffTool, cards });
  }

  const snapshot = (snapshotId: string) =>
    reading(
      id('snapshot', snapshotId),
      'Fixed review · ' + snapshotId.slice(0, 12),
      ClipboardCheck,
      'purple',
      '',
      null,
      <FixedReview scope={scope} id={snapshotId} />,
      { section: 'search', keywords: snapshotId }
    );

  const identity =
    refName + ' · Workspace r' + view.workspaceRevision + ' · Content r' + view.compositionRevision;
  const review: ReadTool = {
    id: id(
      'review',
      view.workspaceRevision,
      contentEpoch,
      baseDigest,
      refHead,
      view.compositionRevision,
      view.currentSchema?.schemaHash
    ),
    ...reviewEntry,
    tabLabel: 'Review scope · Workspace r' + view.workspaceRevision,
    identity,
    entries: [common],
    pinnedRead: true,
    summary: (
      <p>
        {view.hasChanges === undefined
          ? 'Change status unavailable.'
          : view.hasChanges
            ? 'Draft changes to review.'
            : 'No draft changes.'}
      </p>
    ),
    render: ({ showCaption }) => (
      <ReviewCard inspected={view} identity={identity} showCaption={showCaption}>
        <p>{base} → Saved draft</p>
        {diff.length ? <ChangeRows cards={diff} /> : <p>No saved content changes.</p>}
        {versionDetails}
      </ReviewCard>
    ),
  };
  if (savedManual) {
    const request = savedManual.input.request_id;
    tools.push({
      id: id('manual', contentEpoch, request),
      label: 'Save receipt',
      tabLabel: 'Save receipt · ' + manualRange(savedManual),
      aliases: ['manual-receipt'],
      icon: ReceiptText,
      tone: 'blue',
      entries: [{ section: 'search', keywords: request }],
      pinnedRead: true,
      render: () => <SaveReceipt receipt={savedManual} />,
    });
  }
  const history = reading(
    range('activity'),
    ...commonReads.history,
    content,
    <p>{actions.length} recent actions</p>,
    <ActivityCard
      view={view}
      actions={actions}
      cards={cards}
      targets={activity}
      changes={changes}
    />,
    common,
    version
  );
  tools.push(review, history);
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
      },
      version
    );
    tool.fieldTab = { mode: 'read', path: label, version };
    fields.set(row.path, tool);
    tools.push(tool);
  }

  function actionTool(action: WorkspaceAuthoringAction) {
    const details = cards[action.actionId];
    const target = { kind: 'turn' as const, actionId: action.actionId };
    return reading(
      id('action', contentEpoch, action.actionId),
      'Draft action · r' + action.afterRevision,
      ReceiptText,
      'teal',
      actionRange(action),
      details ? <ChangeRows cards={details} compact /> : <p>{action.reason ?? action.channel}</p>,
      details ? (
        <ActionRecord projectId={projectId} action={action} cards={details} />
      ) : (
        <ActionDetails scope={scope} target={target} />
      ),
      {
        section: 'search',
        keywords: [
          action.actionId,
          action.actor?.id,
          action.reason,
          actionRange(action),
          ...(details ?? []).map((card) => card.path),
        ].join(' '),
      }
    );
  }

  for (const action of actions) {
    const tool = actionTool(action);
    activity.set(action.actionId, tool);
    tools.push(tool);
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
          ? review
          : undefined;
    }
  }

  function proposal(
    block: ProposalBlock,
    preview?: WorkspaceGenerationPreview,
    saved?: WorkspaceAuthoringAction
  ) {
    if (!preview || saved) return receipt(block.operationId, block.transitionId, saved);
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
      tabLabel: 'Proposal preview · ' + block.transitionId.replace(/^trn_/, '').slice(0, 7),
      icon: ListChecks,
      tone: 'purple',
      pinnedRead: true,
      entries: [],
      identity: 'Content r' + preview.compositionRevision + ' → Proposal',
      headline: <ProposalHeadline cards={preview.cards} />,
      summary: <ProposalSummary cards={preview.cards} />,
      render: () => <DraftPreview block={block} preview={preview} projectId={projectId} />,
    } satisfies ReadTool;
  }

  function receipt(
    operationId: string,
    transitionId: string,
    saved?: WorkspaceAuthoringAction
  ): ReadTool {
    const block = { kind: 'proposal' as const, operationId, transitionId };
    const details = saved && cards[saved.actionId];
    return {
      id: id('receipt', operationId, transitionId),
      label: 'Proposal receipt',
      tabLabel: 'Proposal receipt · ' + transitionId.replace(/^trn_/, '').slice(0, 7),
      icon: ReceiptText,
      tone: 'teal',
      pinnedRead: true,
      entries: [],
      headline: details && <ProposalHeadline cards={details} />,
      summary: details && <ProposalSummary cards={details} />,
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

  function change(tool: ReadTool, card: WorkspaceAuthoringCard) {
    return reading(
      id('difference', tool.id, card.nodeId, card.path, card.beforePath, card.afterPath),
      'Field change',
      FileDiff,
      'blue',
      tool.identity ?? tool.label,
      null,
      <>
        <ChangeRows cards={[card]} />
        <CompareLink tool={tool}>All changes in this comparison</CompareLink>
      </>,
      undefined,
      (authoringSemanticPath(card.path) ?? card.path) + ' · ' + (tool.tabLabel ?? tool.label)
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
      refName + ' · Workspace r' + record.workspaceRevision,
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
      const previous = 'r' + revision;
      const unavailable = reading(
        address,
        current.label,
        FileQuestion,
        'orange',
        refName + ' · ' + current.label + ' · Content r' + revision,
        null,
        <>
          <p>This draft revision is no longer available.</p>
          <CompareLink tool={current}>Open the field at {version}</CompareLink>
        </>,
        undefined,
        previous + ' unavailable'
      );
      unavailable.fieldTab = { mode: 'read', path: current.label, version: previous };
      return unavailable;
    }
    if (kind === 'committed-card') {
      const location = commitCardLocation(second, parts[5]);
      if (!location) return;
      const result = committedCard(first, location);
      return result.id === address ? result : undefined;
    }
    if (kind === 'difference') {
      const comparison = comparisons.find(({ tool }) => tool.id === first);
      const card = comparison?.cards.find(
        (card) => card.nodeId === second && card.path === parts[5]
      );
      if (!comparison || !card) return;
      const result = change(comparison.tool, card);
      if (result.id === address) return result;
      return;
    }
    if (kind === 'commit' && address === id(kind, first)) return commit(first);
    if (kind === 'snapshot' && address === id(kind, first)) return snapshot(first);
    if (typeof second !== 'string' || !second || address !== id(kind, first, second)) return;
    if (kind === 'receipt') return receipt(first, second);
    if (kind === 'manual' && first === contentEpoch && second.startsWith('manual-')) {
      return reading(
        address,
        'Save receipt',
        ReceiptText,
        'blue',
        'Original request',
        null,
        <ActionDetails scope={scope} target={{ kind: 'turn', actionId: second }} />
      );
    }
    if (kind === 'action' && first === contentEpoch) {
      return reading(
        address,
        'Draft action',
        ReceiptText,
        'teal',
        'Original action',
        null,
        <ActionDetails scope={scope} target={{ kind: 'turn', actionId: second }} />
      );
    }
  }

  return {
    tools,
    display,
    proposal,
    reference,
    restoreRead,
    review,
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
