import type { WorkspaceReconciliationPreparation as Preview } from '@t3x-dev/api-client';
import { RotateCcw } from 'lucide-react';
import { useContext, useState } from 'react';
import { shortHash } from '@/domain/format/formatters';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import type { ShellEdits } from '@/hooks/workspaces/useShellEdits';
import { CardDecision, preventRepeatedActivation } from '../CardDecision';
import decisions from '../CardDecision.module.css';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './Editing.module.css';
import { LiveEditing } from './FieldEditor';
import { LiveDraft } from './LiveDraft';
import { ChangeRows } from './ReadCards';
import ui from './RichMessage.module.css';

export function manageTool(): Tool {
  return {
    id: 'manage',
    label: 'Discard or reset',
    tone: 'blue',
    icon: RotateCcw,
    entries: [
      {
        section: 'more',
        keywords: 'discard working copy local edits undo reset draft content restore base',
      },
    ],
    render: () => <ManageChanges />,
  };
}

type Intent =
  | ({ kind: 'local' } & Pick<ShellEdits, 'inputs' | 'items'>)
  | { kind: 'reset'; preview?: Preview }
  | { kind: 'retry'; request: string };
const kept = 'Sources, Schema edits and recorded reviews stay in place.';
function ManageChanges() {
  const { view, activity, canEdit, reconciliation, working, revision, history } =
    useContext(LiveDraft)!;
  const { inputs, items, dirty, saving, open } = useContext(LiveEditing)!;
  const position = useReadingPosition();
  const [intent, setIntent] = useState<Intent>();
  const [result, setResult] = useState<'local' | 'reset'>();
  const { basis, workspaceRevision, compositionRevision } = view;
  const base = basis.refHead ? shortHash(basis.refHead) : 'empty base';
  const pending = reconciliation.pending;
  const retry = pending?.action === 'reset_content';
  const preview = intent?.kind === 'reset' ? intent.preview : undefined;
  const mismatch =
    !!preview &&
    (preview !== activity.reconciliationPreview ||
      preview.workspaceRevision !== workspaceRevision ||
      preview.refName !== basis.refName ||
      preview.baseHead !== basis.refHead ||
      preview.currentRefHead !== basis.refHead ||
      !composeValuesEqual(preview.ours, view.current) ||
      !composeValuesEqual(preview.base, view.base));
  const moved = (activity.newActivity ?? view).synchronization?.required;
  const reload = !!(
    activity.newActivity ||
    activity.error ||
    activity.awaitingPublishRefresh ||
    revision !== workspaceRevision ||
    mismatch
  );
  const resettable = !!activity.actions.length || compositionRevision > 0;
  const frozen =
    saving.frozen || reconciliation.busy || activity.reconciliationDeciding || !canEdit;
  const localCount = items.length + ' applied · ' + inputs.size + ' still in editors';
  async function begin() {
    setResult(undefined);
    if (dirty) return setIntent({ kind: 'local', items, inputs });
    if (retry) return setIntent({ kind: 'retry', request: pending.request_id });
    const request: Intent = { kind: 'reset' };
    setIntent(request);
    const snapshot = await activity.prepareReconciliation('reset_content');
    setIntent((current) =>
      current === request && snapshot ? { kind: 'reset', preview: snapshot } : current
    );
  }
  const valid =
    intent?.kind === 'local'
      ? dirty && intent.items === items && intent.inputs === inputs
      : intent?.kind === 'retry'
        ? retry && pending.request_id === intent.request && !dirty
        : !!preview && !dirty && !moved && !reload && !working && !activity.loading && resettable;
  async function confirm() {
    if (!intent || !valid || frozen) return;
    if (intent.kind === 'local') {
      saving.discard();
      setResult('local');
    } else {
      const ok = await (intent.kind === 'retry'
        ? reconciliation.retry()
        : reconciliation.run('reset_content'));
      if (ok) setResult('reset');
    }
    setIntent(undefined);
  }
  const local = intent?.kind === 'local';
  const problem = activity.reconciliationError || reconciliation.error;
  const action = intent ? (
    <CardDecision
      title={
        local
          ? 'Discard all local edits?'
          : intent.kind === 'retry'
            ? 'Retry this content reset?'
            : 'Reset saved draft content?'
      }
      description={
        activity.reconciling
          ? 'Checking the draft base…'
          : !valid
            ? problem || 'The target changed. Go back and check the current edits.'
            : local
              ? localCount + '. The saved draft stays unchanged.'
              : intent.kind === 'retry'
                ? 'Resubmit only the original reset for workspace r' +
                  pending?.expected_workspace_revision +
                  '.'
                : 'Restore all content in r' + compositionRevision + ' to ' + base + '. ' + kept
      }
      back={{
        label: 'Back',
        run: () => {
          if (!reconciliation.busy) setIntent(undefined);
        },
      }}
      discard={{
        label: local
          ? 'Discard local edits'
          : intent.kind === 'retry'
            ? 'Retry original reset'
            : 'Reset content',
        disabled: frozen || !valid,
        run: () => void confirm(),
      }}
    />
  ) : (
    <div className={styles.actions}>
      {reconciliation.restoreError ? (
        <button type="button" className={ui.link} onClick={reconciliation.retryRestore}>
          Retry session check
        </button>
      ) : pending && !retry && !dirty ? (
        <button type="button" className={ui.link} onClick={() => open('sync')}>
          Check previous sync
        </button>
      ) : saving.frozen ? (
        <button type="button" className={ui.link} onClick={() => open('save')}>
          Check previous save
        </button>
      ) : !dirty && !retry && moved ? (
        <button type="button" className={ui.link} onClick={() => open('sync')}>
          View branch changes
        </button>
      ) : !dirty && !retry && reload ? (
        <button
          type="button"
          className={ui.link}
          onClick={() => {
            setResult(undefined);
            activity.refresh();
          }}
        >
          Reload draft
        </button>
      ) : dirty || retry || resettable ? (
        <button
          type="button"
          className={decisions.start}
          disabled={
            frozen || (!dirty && !retry && (working || activity.loading || activity.reconciling))
          }
          onKeyDown={preventRepeatedActivation}
          onClick={() => void begin()}
        >
          {dirty ? 'Discard edits…' : retry ? 'Check reset' : 'Reset draft…'}
        </button>
      ) : (
        <span>No saved content edits to reset.</span>
      )}
    </div>
  );
  return (
    <ToolCard action={action}>
      <div className={ui.reader} ref={position}>
        <div>
          <h2>
            <RotateCcw aria-hidden="true" size={20} />
            Discard or reset
          </h2>
          <p className={ui.identity}>
            {basis.refName} · Workspace r{workspaceRevision} · Content r{compositionRevision}
          </p>
          {retry && (
            <p role="alert">
              Reset unconfirmed. Check the original command for workspace r
              {pending.expected_workspace_revision} before making another change.
            </p>
          )}
          {result === 'local' && !dirty && (
            <output>Local edits discarded. The saved draft is unchanged.</output>
          )}
          {result === 'reset' && <output>{activity.notice}</output>}
          {(problem || activity.error) && <p role="alert">{problem || activity.error}</p>}
          {dirty && (
            <>
              <h3>Local edits</h3>
              <p>{localCount}. Discarding clears both, including unchecked edits.</p>
              <ul>
                {[...new Set([...items.map((item) => item.card.path), ...inputs.keys()])].map(
                  (path) => (
                    <li key={path}>
                      <code>{authoringSemanticPath(path) ?? path}</code>
                    </li>
                  )
                )}
              </ul>
              <button type="button" className={ui.link} onClick={() => open('save')}>
                Review local edits
              </button>
            </>
          )}
          <h3>Saved draft content</h3>
          <p>
            Reset restores all saved content to {base}. {kept}
          </p>
          {dirty ? (
            <p>Save or discard local edits before resetting the draft.</p>
          ) : moved ? (
            <p>Sync the branch before resetting content.</p>
          ) : (
            resettable && (
              <>
                <p>Saved draft → Base {base}</p>
                <ChangeRows
                  cards={composeDraftChangeCards(
                    [{ nodeId: 'content', path: '', before: view.current, after: view.base }],
                    view.current,
                    view.base
                  )}
                />
              </>
            )
          )}
          <h3>One past action</h3>
          <p>Review what changed in Activity. Undoing a single saved action is unavailable.</p>
          <button type="button" className={ui.link} onClick={() => open(history)}>
            Open activity
          </button>
        </div>
      </div>
    </ToolCard>
  );
}
