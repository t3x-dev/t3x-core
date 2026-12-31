import type {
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
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import { shortHash } from '@/domain/format/formatters';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { chatReference } from '@/domain/workspaces/chatReferences';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import type { DraftStructureNode } from '@/domain/workspaces/draftStructure';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import {
  type ChatScope,
  type ProposalBlock,
  type Reply,
  sameDraft,
} from '@/domain/workspaces/richMessages';
import type { ManualReceipt } from '@/hooks/workspaces/useShellSave';
import type { Tool } from '../shell';
import { ActivityCard } from './ActivityCard';
import { CommittedContent, ContentReader } from './ContentReader';
import { draftTool } from './DraftCard';
import { editorId, LiveEditing } from './FieldEditor';
import { DraftPreview } from './ProposalCards';
import { ProposalHeadline, ProposalSummary } from './ProposalChanges';
import { CommitChanges, DraftChangeList, ReadCard, ValueSummary } from './ReadCards';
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
  savedManual?: ManualReceipt;
}

function reading(
  id: string,
  label: string,
  icon: Tool['icon'],
  tone: Tool['tone'],
  identity: string,
  summary: ReactNode,
  body: ReactNode,
  view?: WorkspaceAuthoringView
): ReadTool {
  return {
    id,
    label,
    icon,
    tone,
    pinnedRead: true,
    identity,
    summary,
    render: () => (
      <ReadCard title={label} identity={identity} view={view}>
        {body}
      </ReadCard>
    ),
  };
}

export function committedContentTool(scope: ChatScope, branch: string, hash: string) {
  return reading(
    encodeURIComponent(
      JSON.stringify([scope.projectId, scope.workspaceId, 'committed-content', hash])
    ),
    'All content',
    Layers,
    'blue',
    branch + ' · Committed · ' + shortHash(hash),
    null,
    <CommittedContent projectId={scope.projectId} hash={hash} />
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

// A card, a link in a reply and a saved address all use these exact targets.
// Only the Draft follows newer edits. An open read stays on its version.
export function liveTools({ scope, view, rows, actions, cards, savedManual }: CatalogInput) {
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
      </>
    );
  // The list follows the working draft. Activity and History keep the earlier versions.
  const brief = draftTool();
  const changes: ReadTool = {
    ...brief,
    label: 'Changes',
    identity: base + ' → ' + draft,
    summary: <DraftChangeList compact cards={diff} />,
  };
  const browse =
    view.current === undefined
      ? undefined
      : reading(
          range('content'),
          'All content',
          Layers,
          'blue',
          refName,
          <ValueSummary value={view.current} />,
          <ContentReader scope={scope} view={view} />,
          view
        );
  if (browse) tools.push(browse);
  tools.push(brief);
  if (refHead) tools.push(commit(refHead));

  // A linked review shows its exact snapshot. Decisions stay in the Draft.
  const snapshot = (snapshotId: string): ReadTool => ({
    id: id('snapshot', snapshotId),
    label: 'Review',
    icon: ClipboardCheck,
    tone: 'purple',
    pinnedRead: true,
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
    'Activity',
    Clock3,
    'orange',
    draft,
    <p>{actions.length} recent actions</p>,
    <ActivityCard
      projectId={projectId}
      view={view}
      actions={actions}
      cards={cards}
      targets={activity}
    />,
    view
  );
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
      view
    );
    fields.set(row.path, tool);
    tools.push(tool);
  }

  function actionTool(
    action: WorkspaceAuthoringAction,
    details: WorkspaceAuthoringCard[] | undefined = cards[action.actionId]
  ): ReadTool {
    return {
      id: id('action', contentEpoch, action.actionId),
      label: details ? proposalChanges(details).name : 'Receipt',
      icon: ReceiptText,
      tone: 'teal',
      pinnedRead: true,
      headline: details && <ProposalHeadline cards={details} />,
      summary: details ? (
        <ProposalSummary cards={details} />
      ) : (
        <p>{writtenReason(action) ?? 'Open the receipt to see what was saved.'}</p>
      ),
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
      label: proposalChanges(preview.cards).name,
      icon: ListChecks,
      tone: 'purple',
      pinnedRead: true,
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
      icon: ReceiptText,
      tone: 'teal',
      pinnedRead: true,
      render: () => <ProposalReceipt scope={scope} block={block} />,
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

  // Direct links can open reads that are absent from the live list.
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
        </>
      );
      return unavailable;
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
        render: () => <ActionLookup scope={scope} actionId={second} />,
      } satisfies ReadTool;
  }

  return {
    tools,
    total: proposalChanges(diff).total,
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
  };
}

export type LiveTools = ReturnType<typeof liveTools>;
