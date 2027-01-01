import { WorkspaceAssistantEventSchema } from '@t3x-dev/api-client';
import {
  BookOpen,
  Calculator,
  Check,
  ChevronRight,
  CircleAlert,
  CircleDashed,
  FolderGit2,
  GitCommitHorizontal,
  GitCompare,
  GitPullRequest,
  Globe,
  History,
  ListTree,
  type LucideIcon,
  MessageCircleQuestion,
  PanelsTopLeft,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { useMemo } from 'react';
import { operationResult, type WorkspaceAssistantActivity } from '@/domain/workspaces/assistantRun';
import styles from './ReplyProgress.module.css';

type Step = Pick<
  WorkspaceAssistantActivity['operations'][number],
  'id' | 'name' | 'status' | 'resultStatus'
>;

const steps = new Map<string, [LucideIcon, string]>([
  ['readConversationHistory', [History, 'Chat history']],
  ['readSchema', [ListTree, 'Schema']],
  ['readBaseStructure', [GitCompare, 'Base version']],
  ['readStructure', [BookOpen, 'Draft']],
  ['searchStructure', [Search, 'Draft search']],
  ['readAction', [History, 'Activity']],
  ['readNodeHistory', [History, 'Field history']],
  ['searchSources', [Search, 'Sources']],
  ['readSource', [BookOpen, 'Source']],
  ['readLink', [Globe, 'Web page']],
  ['searchWeb', [Globe, 'Web search']],
  ['calculateTable', [Calculator, 'Calculation']],
  ['requestProposal', [Sparkles, 'Proposed changes']],
  ['askClarification', [MessageCircleQuestion, 'Question']],
  ['prepareCommit', [GitCommitHorizontal, 'Commit']],
  ['readCommits', [GitCommitHorizontal, 'Commits']],
  ['compareVersions', [GitCompare, 'Comparison']],
  ['readPullRequests', [GitPullRequest, 'Pull requests']],
  ['preparePullRequest', [GitPullRequest, 'New pull request']],
  ['readGitHub', [FolderGit2, 'GitHub']],
  ['presentWorkspace', [PanelsTopLeft, 'Preview']],
  ['showSchemaChangeCard', [ListTree, 'Schema preview']],
  ['confirmSchemaChange', [ListTree, 'Schema decision']],
  ['applyUserEdit', [GitCompare, 'Edit']],
]);

// The assistant reads why a step did not work and tries another way in the same reply.
const mistakes = new Set(['invalid_input', 'invalid_definition', 'not_proposed']);

// History is display-only. Never treat a recorded step as a saved Draft change.
function completedSteps(rings: unknown): Step[] {
  if (!rings || typeof rings !== 'object' || !('workspace_assistant' in rings)) return [];
  const record = rings.workspace_assistant;
  if (
    !record ||
    typeof record !== 'object' ||
    !('operations' in record) ||
    !Array.isArray(record.operations)
  )
    return [];
  const found = new Map<string, Step>();
  for (const raw of record.operations) {
    const event = WorkspaceAssistantEventSchema.safeParse(raw).data;
    if (event?.type !== 'operation' || event.status !== 'completed' || !steps.has(event.name))
      continue;
    const result = operationResult(event);
    if (event.result !== undefined && !result) continue;
    if (found.has(event.operationId)) return [];
    found.set(event.operationId, {
      id: event.operationId,
      name: event.name,
      status: event.status,
      resultStatus: typeof result?.status === 'string' ? result.status : undefined,
    });
  }
  return [...found.values()];
}

function runningLabel(activity?: WorkspaceAssistantActivity | null) {
  if (activity?.phase === 'responding') return 'Writing…';
  const current = activity?.operations.find((step) => step.status === 'started');
  switch (current?.name) {
    case 'requestProposal':
      return 'Generating changes…';
    case 'searchSources':
      return 'Searching sources…';
    case 'readLink':
      return 'Reading the page…';
    case 'searchWeb':
      return 'Searching the web…';
    case 'calculateTable':
      return 'Calculating…';
    case 'prepareCommit':
      return 'Preparing the commit…';
    case 'preparePullRequest':
      return 'Preparing pull request…';
    case 'readGitHub':
      return 'Reading GitHub…';
    case 'presentWorkspace':
      return 'Preparing preview…';
    case 'askClarification':
      return 'Preparing question…';
    default:
      return current?.name.startsWith('read') ? 'Reading…' : 'Working…';
  }
}

export function ReplyProgress({
  activity,
  rings,
  uploading,
}: {
  activity?: WorkspaceAssistantActivity | null;
  rings?: unknown;
  uploading?: boolean;
}) {
  const history = useMemo(() => completedSteps(rings), [rings]);
  const operations = activity?.operations ?? history;
  const stopped = activity?.phase === 'error';
  const running = activity && !stopped && activity.phase !== 'complete';
  if (!running && !stopped && !operations.length) return null;
  const issue = operations.some(
    (op) => op.resultStatus === 'blocked' || (!running && op.status === 'started')
  );
  const count = operations.length;
  const label = running
    ? uploading
      ? 'Uploading…'
      : runningLabel(activity)
    : stopped
      ? 'Stopped'
      : count === 1
        ? '1 step'
        : `${count} steps`;
  const status = (
    <>
      {running ? (
        <span className={styles.pulse} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : stopped || issue ? (
        <CircleAlert aria-hidden="true" size={14} />
      ) : (
        <Check aria-hidden="true" size={14} />
      )}
      <span>{label}</span>
    </>
  );
  if (!count) return <output className={styles.status}>{status}</output>;
  return (
    <details className={styles.progress}>
      <summary aria-live="polite">
        {status}
        <ChevronRight aria-hidden="true" size={13} />
      </summary>
      <ol aria-label="Assistant activity">
        {operations.map((step) => {
          const [Icon, title] = steps.get(step.name) ?? [CircleDashed, 'Tool'];
          const blocked = step.resultStatus === 'blocked';
          const complete = step.status === 'completed';
          return (
            <li key={step.id} data-active={!!running && !complete}>
              <Icon size={14} aria-hidden="true" />
              {title}
              {blocked ? (
                <CircleAlert size={13} aria-label="Blocked" />
              ) : mistakes.has(step.resultStatus ?? '') ? (
                <RotateCcw size={13} aria-label="Did not work, tried again" />
              ) : complete ? (
                <Check size={13} aria-label="Completed" />
              ) : (
                <CircleDashed size={13} aria-label={running ? 'In progress' : 'Unconfirmed'} />
              )}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
