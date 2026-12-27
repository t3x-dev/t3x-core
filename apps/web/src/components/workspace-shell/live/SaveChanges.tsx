import { Check, Save } from 'lucide-react';
import { useContext } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import type { ShellSave } from '@/hooks/workspaces/useShellSave';
import { english } from '../copy';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './Editing.module.css';
import { editorId, LiveEditing } from './FieldEditor';
import { manualRange } from './ProposalCards';
import { ReviewNext } from './ReviewNext';
import ui from './RichMessage.module.css';
import { SaveFailureDetails } from './SaveFailureDetails';

export function saveTool(count: number, unknown = false): Tool {
  return {
    id: 'save',
    label: 'Save changes',
    tone: 'blue',
    icon: Save,
    entries: unknown
      ? [{ section: 'current', label: 'Check save status' }]
      : count
        ? [{ section: 'current', label: 'Save changes · ' + count + ' unsaved' }]
        : [],
    render: () => <SaveChanges />,
  };
}
function saveActions(saving: ShellSave, count: number) {
  if (saving.refreshPending)
    return (
      <div className={styles.actions}>
        <button
          className={ui.primary}
          type="button"
          disabled={saving.refreshing}
          onClick={saving.refresh}
        >
          Refresh draft
        </button>
      </div>
    );
  if (saving.restoreError)
    return (
      <button className={ui.primary} type="button" onClick={saving.retryRestore}>
        Retry lookup
      </button>
    );
  const { attempt, busy, canSave, checking, selected } = saving;
  if (saving.restoring || (!attempt && !count && !busy)) return null;
  const left = count - selected.length;
  return (
    <div className={styles.actions}>
      <span>
        {attempt
          ? 'Original save · ' + attempt.input.operations.length + ' selected'
          : selected.length + ' selected for draft' + (left ? ' · ' + left + ' kept local' : '')}
      </span>
      <button
        className={attempt ? ui.link : ui.primary}
        disabled={!canSave}
        type="button"
        onClick={() => void saving.save()}
      >
        {checking && !attempt
          ? 'Checking save…'
          : busy && !checking
            ? 'Saving…'
            : attempt
              ? 'Retry same save'
              : english.saveSelected}
      </button>
      {attempt && (
        <button
          type="button"
          className={ui.primary}
          disabled={busy}
          onClick={() => void saving.check()}
        >
          {checking ? 'Checking save…' : 'Check save status'}
        </button>
      )}
    </div>
  );
}

function SaveChanges() {
  const { view, items, inputs, preview, saving, open } = useContext(LiveEditing)!;
  const position = useReadingPosition();
  const { receipt, attempt, busy } = saving;
  return (
    <ToolCard action={saveActions(saving, items.length)}>
      <div className={ui.reader} ref={position}>
        <div>
          <h2>
            <Save size={19} />
            Save changes
          </h2>
          <p className={ui.identity}>
            {view.basis.refName} · Working copy based on Content r{view.compositionRevision}
          </p>
          {items.length > 0 && (
            <button type="button" className={ui.link} onClick={() => open('local-changes')}>
              Compare local changes
            </button>
          )}
          {(items.length > 0 || inputs.size > 0) && !saving.frozen && (
            <button type="button" className={ui.link} onClick={() => open('manage')}>
              Discard or reset
            </button>
          )}
          {receipt && !attempt && !busy && !saving.error && (
            <div>
              <output className={styles.ok}>
                <Check size={15} aria-hidden="true" />
                {receipt.outcome.kind === 'no_change' ? 'Already up to date' : 'Saved to draft'} ·{' '}
                {manualRange(receipt)}
              </output>
              <button type="button" className={ui.link} onClick={() => open('manual-receipt')}>
                View save receipt
              </button>
              {!saving.refreshPending && (
                <ReviewNext action={receipt.outcome.action} open={(tool) => open(tool)} />
              )}
            </div>
          )}
          {saving.refreshPending && (
            <p aria-live="polite">
              {saving.refreshing
                ? 'Refreshing the draft…'
                : saving.readError
                  ? 'Couldn’t refresh the draft. Your receipt is still available.'
                  : 'A newer draft is available. This receipt still shows your original save.'}
            </p>
          )}
          {saving.restoring && <output>Checking the original save…</output>}
          {saving.restoreError && <p role="alert">{saving.restoreError}</p>}
          {attempt && (
            <details>
              <summary>Original request · Content r{attempt.input.expected_revision}</summary>
              <code>{attempt.input.request_id}</code>
              <StateValueReader value={attempt.input.operations} compact />
            </details>
          )}
          {saving.error && <p role="alert">{saving.error}</p>}
          <SaveFailureDetails error={saving.refusal} />
          {preview.error && <p role="alert">{preview.error}</p>}
          {items.length === 0 &&
            inputs.size === 0 &&
            !receipt &&
            !attempt &&
            !saving.restoring &&
            !saving.restoreError && <p>No local changes to save.</p>}
          <ul className={styles.changes}>
            {items.map((item) => (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={item.selected}
                    disabled={saving.frozen}
                    onChange={() => saving.toggle(item.id)}
                  />{' '}
                  {authoringSemanticPath(item.card.path) ?? item.card.path}
                </label>
                <div className={styles.pair}>
                  <div>
                    <small>Before</small>
                    <StateValueReader value={item.card.before} compact />
                  </div>
                  <div>
                    <small>After</small>
                    <StateValueReader value={item.card.after} compact />
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {inputs.size > 0 && (
            <>
              <h3>Not applied yet</h3>
              <p>Apply these inputs to your working copy to include them.</p>
              {[...inputs.keys()].map((path) => (
                <p key={path}>
                  <button type="button" className={ui.link} onClick={() => open(editorId(path))}>
                    {authoringSemanticPath(path) ?? path}
                  </button>
                </p>
              ))}
            </>
          )}
        </div>
      </div>
    </ToolCard>
  );
}
