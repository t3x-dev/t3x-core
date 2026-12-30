'use client';

import type { AssistantSchemaSettingsInput } from '@t3x-dev/api-client';
import { useCallback, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  isUndecided,
  proposalEffect,
  proposedChange,
  type SchemaProposal,
  schemaProposals,
} from '@/domain/schemas/schemaProposals';
import { useAssistantSchemaSettings } from '@/hooks/schemas/useAssistantSchemaSettings';
import { notifySchemaCandidateUpdated } from '@/utils/schemaCandidateEvents';
import { EditButton } from './EditButton';
import { SchemaFieldFacts } from './SchemaFieldFacts';
import { SchemaProposalEditor } from './SchemaProposalEditor';
import s from './SchemaProposals.module.css';

type Settings = AssistantSchemaSettingsInput;

const adds = (action: string) => action.startsWith('add_') || action.startsWith('edit_');
const describes = (action: string) => action.endsWith('_slot') || action.endsWith('_node');

function problem(failure: unknown) {
  if (failure instanceof Error && 'code' in failure && failure.code === 'CONFLICT')
    return 'The draft changed after the chat proposed this. Try again, or decline it and ask the chat for a new one.';
  return failure instanceof Error ? failure.message : 'This change could not be saved.';
}

/**
 * The Schema changes a person's own chat proposed. Each one is the shared change row: it opens to
 * read, Edit shows its inputs, and only a press here puts it in the draft.
 */
export function SchemaProposals({
  projectId,
  workspaceId,
  revision,
  known,
  blocked,
}: {
  projectId: string;
  workspaceId: string;
  revision?: number;
  /** Whether the draft holds an open proposal. Undefined means nobody has looked. */
  known?: boolean;
  /** Why nothing can be decided right now. */
  blocked?: string;
}) {
  const { record, error, generate, save } = useAssistantSchemaSettings(
    projectId,
    workspaceId,
    known === false ? undefined : null,
    String(revision)
  );
  const [opened, setOpened] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, Settings>>({});
  const [invalid, setInvalid] = useState<string>();
  const [working, setWorking] = useState<string>();
  const [failed, setFailed] = useState<{ id: string; message: string }>();
  const [replacing, setReplacing] = useState<SchemaProposal>();
  const [done, setDone] = useState('');
  const validate = useCallback((message?: string) => setInvalid(message), []);

  const proposals = schemaProposals(record);
  const undecided = proposals.filter(isUndecided);
  const ready = undecided.filter(({ state }) => state === 'open');
  /** A person's edit keeps its place when the section above it got another name. */
  const settingsOf = ({ card }: SchemaProposal): Settings => {
    const edit = edits[card.settingsId];
    return edit ? { ...edit, nodePath: card.settings.nodePath } : card.settings;
  };

  async function decide(id: string, work: () => Promise<string>) {
    if (working) return;
    setWorking(id);
    setFailed(undefined);
    setDone('');
    try {
      setDone(await work());
      setOpened(undefined);
      setEditing(false);
    } catch (failure) {
      setFailed({ id, message: problem(failure) });
      if (id !== 'all') setOpened(id);
    } finally {
      setWorking(undefined);
    }
  }
  const apply = (proposal: SchemaProposal, replace = false) =>
    decide(proposal.card.settingsId, async () => {
      if (proposal.card.studioConflict && !replace) {
        setReplacing(proposal);
        return '';
      }
      setReplacing(undefined);
      await generate(settingsOf(proposal), replace, proposal.card);
      return 'Applied to the draft.';
    });
  const applyAll = () =>
    decide('all', async () => {
      let current = record;
      let count = 0;
      for (;;) {
        const next = schemaProposals(current).find(({ state }) => state === 'open');
        if (!next) break;
        const saved = await generate(settingsOf(next), false, next.card);
        if (!saved) break;
        current = saved;
        count += 1;
      }
      return `${count} changes applied to the draft.`;
    });
  const decline = ({ card }: SchemaProposal) =>
    decide(card.settingsId, async () => {
      await save(null, card);
      // The draft has a new revision, so the page reads it again before its next save.
      notifySchemaCandidateUpdated(projectId, workspaceId);
      return 'Declined. The schema stays as it is.';
    });

  if (!undecided.length)
    return done || (known && error) ? <output className={s.note}>{done || error}</output> : null;
  const locked = !!blocked || !!working;
  const many = undecided.length > 1;
  return (
    <section className={s.proposals} aria-labelledby="schema-proposals">
      <header>
        <div>
          <h2 id="schema-proposals">Proposed in your chat</h2>
          <p>
            {blocked ??
              [
                done,
                `${undecided.length} ${many ? 'changes wait' : 'change waits'} for you.`,
                !done && 'Nothing is applied yet.',
              ]
                .filter(Boolean)
                .join(' ')}
          </p>
        </div>
        {many && !undecided.some(({ card }) => card.studioConflict) && !!ready.length && (
          <Button size="sm" disabled={locked || !!invalid} onClick={() => void applyAll()}>
            {working === 'all' ? 'Applying…' : `Apply all ${undecided.length} to draft`}
          </Button>
        )}
      </header>
      {failed?.id === 'all' && (
        <p role="alert" className={s.failure}>
          {failed.message}
        </p>
      )}
      <ChangeRows label="Proposed schema changes" decide>
        {proposals.map((proposal) => {
          const { card, path, state, waitsFor, dependents } = proposal;
          const id = card.settingsId;
          const settings = settingsOf(proposal);
          const change = proposedChange(card, settings);
          const open = opened === id;
          const edit = open && editing && state === 'open';
          const effect = proposalEffect(settings);
          const mappings = card.renameMappings;
          const editable =
            state === 'open' &&
            (adds(settings.action) || !!(mappings?.preserve.length || mappings?.clear.length));
          return (
            <ChangeRow
              key={id}
              {...change}
              title={path}
              decision={state === 'declined' ? 'kept' : undefined}
              expanded={open}
              onToggle={() => {
                if (edit && invalid) return;
                setOpened(open ? undefined : id);
                setEditing(false);
              }}
              aside={
                state === 'open' ? (
                  <span className={s.answers}>
                    <Button
                      size="sm"
                      variant={many ? 'canvas-outline' : 'default'}
                      aria-label={`Apply ${path} to draft`}
                      disabled={locked || (edit && !!invalid)}
                      onClick={() => void apply(proposal)}
                    >
                      {working === id ? 'Applying…' : 'Apply to draft'}
                    </Button>
                    <Button
                      size="sm"
                      variant="canvas-ghost"
                      aria-label={`Decline ${path}${dependents ? ` and ${dependents} more` : ''}`}
                      disabled={locked}
                      onClick={() => void decline(proposal)}
                    >
                      {dependents ? `Decline all ${dependents + 1}` : 'Decline'}
                    </Button>
                  </span>
                ) : state === 'waiting' ? (
                  `After ${waitsFor}`
                ) : state === 'saved' ? (
                  'Saved, not in the draft yet'
                ) : state === 'applied' ? (
                  'Applied to draft'
                ) : (
                  'Declined'
                )
              }
            >
              <div className={s.details}>
                {failed?.id === id && (
                  <p role="alert" className={s.error}>
                    {failed.message}
                  </p>
                )}
                {!edit && describes(settings.action) && adds(settings.action) && (
                  <SchemaFieldFacts definition={settings.definition} />
                )}
                {effect && (
                  <>
                    <p>{effect.text}</p>
                    {!!effect.paths.length && (
                      <details>
                        <summary>Show where</summary>
                        {effect.paths.map((place) => (
                          <code key={place}>{place}</code>
                        ))}
                      </details>
                    )}
                  </>
                )}
                {state === 'saved' && (
                  <p>Some values must be updated first. Press Review changes to do that.</p>
                )}
                {edits[id] && !edit && <p>You changed this proposal.</p>}
                {editable && (
                  <div>
                    <EditButton
                      what={path}
                      editing={edit}
                      disabled={locked || (edit && !!invalid)}
                      onChange={setEditing}
                    />
                  </div>
                )}
                {edit &&
                  (adds(settings.action) ? (
                    <SchemaProposalEditor
                      path={path}
                      value={settings}
                      referenceRelations={card.referenceRelations}
                      onChange={(value) => setEdits((all) => ({ ...all, [id]: value }))}
                      onValidationChange={validate}
                      onCancel={() => void decline(proposal)}
                    />
                  ) : (
                    mappings && (
                      <fieldset className={s.choices} aria-label="Values in the draft">
                        {(['preserve', 'clear'] as const).map((mode) => (
                          <label key={mode}>
                            <input
                              type="radio"
                              name={`values-${id}`}
                              checked={(settings.renameContentMode ?? 'preserve') === mode}
                              onChange={() =>
                                setEdits((all) => ({
                                  ...all,
                                  [id]: {
                                    ...settings,
                                    renameContentMode: mode,
                                    contentMigration: mappings[mode],
                                  },
                                }))
                              }
                            />
                            {mode === 'preserve' ? 'Keep the values' : 'Clear the values'}
                          </label>
                        ))}
                      </fieldset>
                    )
                  ))}
                {edit && invalid && (
                  <p role="alert" className={s.error}>
                    {invalid}
                  </p>
                )}
              </div>
            </ChangeRow>
          );
        })}
      </ChangeRows>
      <Dialog open={!!replacing} onOpenChange={(open) => !open && setReplacing(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace your other schema changes?</DialogTitle>
            <DialogDescription>
              You have schema changes that are not in the draft yet. Applying this proposal replaces
              them.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReplacing(undefined)}>
              Keep my changes
            </Button>
            <Button onClick={() => replacing && void apply(replacing, true)}>
              Replace them and apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
