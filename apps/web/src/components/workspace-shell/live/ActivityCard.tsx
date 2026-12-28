import type {
  WorkspaceAuthoringAction as Action,
  WorkspaceAuthoringCard,
  WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { ChevronRight } from 'lucide-react';
import { createContext, useContext, useSyncExternalStore } from 'react';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import { activityChannelLabel } from '@/domain/composeActivity';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { formatDate } from '@/domain/format/formatters';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { sameDraft } from '@/domain/workspaces/richMessages';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import type { LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { Tool } from '../shell';
import { ActionSources } from './ActionSources';
import styles from './ActivityCard.module.css';
import { LiveEditing } from './FieldEditor';
import { ProposalList } from './ProposalChanges';
import { ProposalWarnings } from './ProposalControls';
import ui from './RichMessage.module.css';

export const LiveActivity = createContext<LiveContext['activity'] | null>(null);

/** For evidence and search only. People recognize a save by its change and time. */
export function actionRange(action: Action) {
  return 'Content version ' + action.beforeRevision + ' → ' + action.afterRevision;
}

export function receiptLabel({ publishedAt }: { publishedAt?: string }) {
  if (!publishedAt) return 'Receipt';
  const time = new Date(publishedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return 'Receipt · ' + time;
}

const subscribeToLocale = () => () => {};
export function ActionTime({ value }: { value: string }) {
  // Render the exact timestamp for SSR and hydration, then localize in the viewer.
  const local = useSyncExternalStore(
    subscribeToLocale,
    () => true,
    () => false
  );
  return (
    <time dateTime={value} title={value}>
      {local ? formatDate(value) : value}
    </time>
  );
}

function Byline({ action, label }: { action: Action; label: (id: string) => string }) {
  const { actor, publishedAt } = action;
  return (
    <span className={styles.byline}>
      <span>
        {actor?.id ? delegatedActorLabel(actor, label) : 'Unknown author'} ·{' '}
        {activityChannelLabel(action.channel)}
      </span>
      {publishedAt && <ActionTime value={publishedAt} />}
    </span>
  );
}
function authors(action: Action) {
  return [
    action.actor?.id,
    action.actor?.delegator?.id,
    action.reportedSource?.confirmation?.actorId,
  ];
}

export function ActivityCard({
  view,
  actions,
  cards,
  targets,
  changes,
  projectId,
}: {
  view: WorkspaceAuthoringView;
  actions: Action[];
  cards: Record<string, WorkspaceAuthoringCard[]>;
  targets: Map<string, Tool>;
  changes: Tool;
  projectId: string;
}) {
  const live = useContext(LiveActivity);
  const editing = useContext(LiveEditing);
  const label = useActorLabel(actions.flatMap(authors), projectId);
  const current = live?.view && sameDraft(view, live.view);
  return (
    <>
      <div className={styles.title}>
        <span>Saves · Newest first</span>
        <button type="button" className={ui.link} onClick={() => editing?.open(changes)}>
          View changes
        </button>
      </div>
      {!actions.length && !live?.loading && <p>No recorded actions.</p>}
      <ol className={styles.timeline}>
        {[...actions]
          .sort((a, b) => b.sequence - a.sequence)
          .map((action) => {
            const details = cards[action.actionId];
            const tool = targets.get(action.actionId);
            const changes = details && proposalChanges(details);
            const fields = changes?.total;
            return (
              <li key={action.actionId}>
                <button type="button" disabled={!tool} onClick={() => tool && editing?.open(tool)}>
                  <span className={styles.title}>
                    <strong>
                      {writtenReason(action) ||
                        (changes?.total && changes.headline) ||
                        activityChannelLabel(action.channel) + ' change'}
                    </strong>
                    <ChevronRight size={16} aria-hidden="true" />
                  </span>
                  <Byline action={action} label={label} />
                  <span className={styles.range}>
                    {fields !== undefined && (
                      <span>
                        {fields} {fields === 1 ? 'field' : 'fields'}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
      </ol>
      {current && live.error && (
        <p role="alert">
          {live.error}{' '}
          <button type="button" className={ui.link} onClick={() => live.refresh(true)}>
            Retry activity
          </button>
        </p>
      )}
      {current && live.newActivity && (
        <p>Newer activity is available. Load the latest draft to see it.</p>
      )}
      {current && !live.error && !live.newActivity && live.cursor !== null && (
        <button className={ui.link} type="button" disabled={live.loading} onClick={live.loadOlder}>
          {live.loading ? 'Loading…' : 'Load older actions'}
        </button>
      )}
    </>
  );
}

export function ActionRecord({
  action,
  cards,
  projectId,
}: {
  action: Action;
  cards: WorkspaceAuthoringCard[];
  projectId: string;
}) {
  const label = useActorLabel(authors(action), projectId);
  const changes = proposalChanges(cards);
  const confirmer = action.reportedSource?.confirmation?.actorId;
  const reason = writtenReason(action);
  return (
    <>
      <Byline action={action} label={label} />
      {reason && !action.reportedSource && <p>{reason}</p>}
      <ReportedSource
        action={action}
        projectId={projectId}
        source={action.reportedSource}
        note={reason || undefined}
        confirmedBy={confirmer && label(confirmer)}
      />
      {action.deletionConfirmation?.status === 'required' && (
        <ProposalWarnings warnings={['Confirm the deletions in Workspace before review.']} />
      )}
      <ProposalList changes={changes} />
      <ActionSources projectId={projectId} action={action} />
      <details>
        <summary>Recorded operations · {action.operations.length}</summary>
        {action.operations.map((op, index) => {
          const [name, body] =
            op && typeof op === 'object'
              ? (Object.entries(op).find(([name]) => name !== 'source') ?? [])
              : [];
          const path =
            body && typeof body === 'object' && 'path' in body && typeof body.path === 'string'
              ? body.path
              : undefined;
          return (
            <JsonDetails
              key={action.actionId + '-' + (index + 1)}
              className={styles.operation}
              summary={
                <>
                  {index + 1}. {name || 'Operation'} {path && (authoringSemanticPath(path) ?? path)}
                </>
              }
            >
              <JsonBlock value={op} />
            </JsonDetails>
          );
        })}
      </details>
      <details>
        <summary>Recorded action</summary>
        <p>{actionRange(action)}</p>
        <code>{action.actionId}</code>
        {!reason && action.reason && <p>{action.reason}</p>}
        {action.actor?.id && <p>{action.actor.id}</p>}
        {action.generation && (
          <p>
            Candidate <code>{action.generation.transitionId}</code>
          </p>
        )}
      </details>
    </>
  );
}
