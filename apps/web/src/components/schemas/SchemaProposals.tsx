'use client';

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
  proposalEffect,
  proposedChange,
  type SchemaProposal,
} from '@/domain/schemas/schemaProposals';
import type { SchemaProposalsController } from '@/hooks/schemas/useSchemaProposals';
import { EditButton } from './EditButton';
import { SchemaFieldFacts } from './SchemaFieldFacts';
import { SchemaProposalEditor } from './SchemaProposalEditor';
import s from './SchemaProposals.module.css';

const adds = (action: string) => action.startsWith('add_') || action.startsWith('edit_');
const describes = (action: string) => action.endsWith('_slot') || action.endsWith('_node');

/**
 * The Schema changes a person's own chat proposed, in the draft beside that chat. Each one is the
 * shared change row: it opens to read, Edit shows its inputs, and only a press here applies it.
 */
export function SchemaProposals({
  schema,
  blocked,
}: {
  schema: SchemaProposalsController;
  /** Why nothing can be decided right now. */
  blocked?: string;
}) {
  const { proposals, undecided, working, failed, settingsOf } = schema;
  const [opened, setOpened] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState<string>();
  const validate = useCallback((message?: string) => setInvalid(message), []);
  const reveal = (id?: string) => {
    setOpened(id);
    setEditing(false);
  };
  const settle = async (id: string, decided: Promise<boolean>) => {
    // A refusal opens the row that says why.
    if (await decided) reveal();
    else setOpened(id);
  };
  const apply = (proposal: SchemaProposal, replace?: boolean) =>
    settle(proposal.card.settingsId, schema.apply(proposal, replace));
  const decline = (proposal: SchemaProposal) =>
    settle(proposal.card.settingsId, schema.decline(proposal));

  const applied = proposals.filter(({ state }) => state === 'applied').length;
  if (!undecided.length && !applied)
    return schema.error ? <p role="alert">{schema.error}</p> : null;
  const ready = undecided.some(({ state }) => state === 'open');
  const locked = !!blocked || !!working;
  const many = undecided.length > 1;
  return (
    <section className={s.proposals} aria-labelledby="schema-proposals">
      <header>
        <div>
          <h3 id="schema-proposals">Schema changes</h3>
          <p>
            {undecided.length
              ? (blocked ??
                `Proposed in your chat. ${applied ? `${undecided.length} left to decide.` : 'Nothing is applied yet.'}`)
              : 'Applied to the draft.'}
          </p>
        </div>
        {many && !undecided.some(({ card }) => card.studioConflict) && ready && (
          <Button size="sm" disabled={locked || !!invalid} onClick={() => void schema.applyAll()}>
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
                reveal(open ? undefined : id);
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
                  // The heading already says it when nothing is left to decide.
                  undecided.length > 0 && 'Applied to draft'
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
                  <p>Some values must be updated first. Press Preview Schema update to do that.</p>
                )}
                {schema.edited(id) && !edit && <p>You changed this proposal.</p>}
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
                      onChange={(value) => schema.edit(id, value)}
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
                                schema.edit(id, {
                                  ...settings,
                                  renameContentMode: mode,
                                  contentMigration: mappings[mode],
                                })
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
      <Dialog open={!!schema.replacing} onOpenChange={(open) => !open && schema.keepOthers()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace your other schema changes?</DialogTitle>
            <DialogDescription>
              You have schema changes that are not in the draft yet. Applying this proposal replaces
              them.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={schema.keepOthers}>
              Keep my changes
            </Button>
            <Button onClick={() => schema.replacing && void apply(schema.replacing, true)}>
              Replace them and apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
