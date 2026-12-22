import { Save } from 'lucide-react';
import { useContext } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './Editing.module.css';
import { editorId, LiveEditing } from './FieldEditor';
import { manualRange } from './ProposalCards';
import ui from './RichMessage.module.css';

export function saveTool(count: number, unknown = false): Tool {
  return {
    id: 'save',
    label: 'Save changes',
    tone: 'blue',
    icon: Save,
    entries: unknown
      ? [{ section: 'current', label: 'Check previous save' }, { section: 'common' }]
      : count
        ? [
            { section: 'current', label: 'Save changes · ' + count + ' unsaved' },
            { section: 'common' },
          ]
        : [{ section: 'common' }],
    render: () => <SaveChanges />,
  };
}
function SaveChanges() {
  const { view, items, inputs, preview, saving, open } = useContext(LiveEditing)!;
  const position = useReadingPosition();
  const { selected, receipt, attempt, canSave, busy } = saving;
  const left = items.length - selected.length;
  return (
    <ToolCard
      action={
        <div className={styles.actions}>
          <span>
            {attempt
              ? 'Original save · ' + attempt.input.operations.length + ' selected'
              : selected.length + ' selected · ' + left + ' stay local'}
          </span>
          <button
            className={ui.primary}
            disabled={!canSave}
            type="button"
            onClick={() => void saving.save()}
          >
            {busy ? 'Saving…' : attempt ? 'Retry original save' : 'Save selected to draft'}
          </button>
        </div>
      }
    >
      <div className={ui.reader} ref={position}>
        <div>
          <h2>
            <Save size={19} />
            Save changes
          </h2>
          <p className={ui.identity}>
            {view.basis.refName} · Working copy → Saved draft · Content r{view.compositionRevision}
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
                {receipt.outcome.kind === 'no_change' ? 'Already up to date' : 'Saved to draft'} ·{' '}
                {manualRange(receipt)}
              </output>
              <button type="button" className={ui.link} onClick={() => open('manual-receipt')}>
                View save receipt
              </button>
            </div>
          )}
          {saving.refreshPending && (
            <p>
              {saving.readError
                ? 'Saved, but the draft could not refresh.'
                : 'Saved. Refreshing the draft…'}{' '}
              {saving.readError && (
                <button type="button" className={ui.link} onClick={saving.refresh}>
                  Refresh draft
                </button>
              )}
            </p>
          )}
          {saving.restoring && <output>Checking the original save…</output>}
          {saving.restoreError && (
            <p role="alert">
              {saving.restoreError}{' '}
              <button className={ui.link} type="button" onClick={saving.retryRestore}>
                Retry lookup
              </button>
            </p>
          )}
          {attempt && (
            <details>
              <summary>Original request · Content r{attempt.input.expected_revision}</summary>
              <code>{attempt.input.request_id}</code>
              <StateValueReader value={attempt.input.operations} compact />
            </details>
          )}
          {saving.error && <p role="alert">{saving.error}</p>}
          {attempt && (
            <button
              type="button"
              className={ui.link}
              disabled={busy}
              onClick={() => void saving.check()}
            >
              Check save status
            </button>
          )}
          {preview.error && <p role="alert">{preview.error}</p>}
          {items.length === 0 &&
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
              <p>These inputs are outside this save.</p>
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
