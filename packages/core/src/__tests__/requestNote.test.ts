import { expect, it } from 'vitest';
import {
  compileProposalDraft,
  createHumanProposalDraft,
  createYOpsReplacementEffect,
  createYOpsState,
  describeTransitionObject,
  type RequestNote,
  readRequestNote,
  requestNoteIntent,
  requestNoteReferences,
  serializeRequestNote,
  writtenIntent,
} from '../index';

const note = (text: string, salt = '0'.repeat(32)): RequestNote => ({
  schema: 't3x/request-note/v1',
  sources: [{ text }],
  from: { kind: 'agent', id: 'agent:app' },
  salt,
});

it('reads a note back only from the exact bytes that its digest names', () => {
  const saved = serializeRequestNote(note('4,500 is the most we can pay'));
  expect(readRequestNote(saved.canonicalJson, saved.digest)).toEqual(
    note('4,500 is the most we can pay')
  );
  const changed = saved.canonicalJson.replace('4,500', '5,400');
  expect(readRequestNote(changed, saved.digest)).toBeNull();
});

it('gives the same short words another digest each time', () => {
  expect(serializeRequestNote(note('yes')).digest).not.toBe(
    serializeRequestNote(note('yes', 'f'.repeat(32))).digest
  );
});

it('names the notes in a proposal, in any order, and never their words', () => {
  const base = createYOpsState({ budget: 5000 });
  const { effect } = createYOpsReplacementEffect({
    base,
    target: createYOpsState({ budget: 4500 }),
    expectedBase: describeTransitionObject(base),
  });
  const notes = ['one', 'two', 'three'].map((text, index) => ({
    edit: index + 1,
    digest: serializeRequestNote(note(text)).digest,
  }));
  const compile = (order: typeof notes) => {
    const compiled = compileProposalDraft({
      draft: { ...createHumanProposalDraft(), intent: requestNoteIntent(order) },
      effect,
      actor: { kind: 'human', id: 'user:ann' },
    });
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.issues));
    return compiled.proposal;
  };
  const proposal = compile(notes);
  expect(describeTransitionObject(compile([...notes].reverse()))).toEqual(
    describeTransitionObject(proposal)
  );
  expect(requestNoteReferences(proposal).sort((a, b) => a.edit - b.edit)).toEqual(notes);
  expect(JSON.stringify(proposal)).not.toContain('three');
  expect(writtenIntent(proposal.predicate.intent)).toBeNull();
});

it('leaves a proposal without notes as it was', () => {
  expect(requestNoteIntent([])).toEqual({ mode: 'unspecified' });
  expect(writtenIntent({ mode: 'authored', value: 'Lower the budget' })).toBe('Lower the budget');
});
