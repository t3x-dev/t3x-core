import { Save } from 'lucide-react';
import { useContext } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './Editing.module.css';
import { editorId, LiveEditing } from './FieldEditor';
import ui from './RichMessage.module.css';

export function saveTool(count: number): Tool {
  return {
    id: 'save',
    label: 'Save changes',
    tone: 'blue',
    icon: Save,
    entries: count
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
            {selected.length} selected · {left} stay local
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
          {receipt && (
            <output className={styles.ok}>
              {receipt.outcome.kind === 'no_change' ? 'Already up to date' : 'Saved to draft'} ·
              Content r{receipt.input.expected_revision} → r{receipt.outcome.compositionRevision}
            </output>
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
          {saving.error && <p role="alert">{saving.error}</p>}
          {preview.error && <p role="alert">{preview.error}</p>}
          {items.length === 0 && !receipt && <p>No local changes to save.</p>}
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
