import { randomBytes } from 'node:crypto';
import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import type { DraftActionLedger, DraftActionRecord } from '@t3x-dev/application';
import {
  type RequestNote,
  type RequestNoteReference,
  type RequestSource,
  readRequestNote,
  requestNoteReferences,
  serializeRequestNote,
} from '@t3x-dev/core';
import {
  type AnyDB,
  type ChangeSource,
  findMaterialFileDigests,
  findRequestNotes,
  keepRequestNotes,
  listChangeSources,
  withLocalIds,
} from '@t3x-dev/storage';
import type { Digest, ProposalStatement } from '@t3x-dev/transition';
import { standingActions } from './standing-actions';

/** What an app reported with its edit. T3X looked for the words only when they come from a file. */
function reported(
  { quote, url, file }: ChangeSource,
  digests: ReadonlyMap<string, string>
): RequestSource[] {
  const digest = file && digests.get(file.materialId);
  return [
    {
      text: quote,
      ...(url ? { uri: url } : {}),
      ...(file
        ? {
            name: file.name,
            ...(digest ? { digest: `sha256:${digest}` } : {}),
            ...(file.page ? { page: file.page } : {}),
            check: file.check,
            ...(file.before ? { before: file.before } : {}),
            ...(file.after ? { after: file.after } : {}),
          }
        : {}),
    },
  ];
}

/**
 * What a chat edit rests on. Words that were not quoted stay out of the note: the message can be in
 * a conversation that only one person may read.
 */
function cited({ generation }: DraftActionRecord): RequestSource[] {
  if (!generation) return [];
  const { bindings, context } = generation.preparation;
  const sources = new Map<string, RequestSource>();
  for (const { resource, locator } of bindings.flatMap(({ evidence }) => evidence ?? [])) {
    if (locator.scheme !== 't3x.text-quote/v1') continue;
    const { value } = locator;
    const quote = value && typeof value === 'object' && !Array.isArray(value) && value.quote;
    if (typeof quote !== 'string' || !quote) continue;
    sources.set(JSON.stringify([resource.uri, quote]), {
      text: quote,
      uri: resource.uri,
      digest: resource.digest,
      check: 'found',
    });
  }
  const quoted = new Set([...sources.values()].map(({ uri }) => uri));
  const request = context.sources.find(({ uri }) => /\/conversations\/[^/]+\/turns\//.test(uri));
  return [
    ...(request && !quoted.has(request.uri)
      ? [{ uri: request.uri, digest: request.digest } satisfies RequestSource]
      : []),
    ...sources.values(),
  ];
}

/**
 * Keep the words behind the edits that a commit of this draft would hold, and answer with
 * what the commit names. Edits that a person made by hand have no words, and T3X does not ask for them.
 */
export async function keepDraftRequestNotes(
  db: AnyDB,
  key: { projectId: string; workspaceId: string },
  ledger: DraftActionLedger
): Promise<RequestNoteReference[]> {
  const spoken = ledger.actions.filter(
    ({ channel }) => channel === 'mcp' || channel === 'assistant'
  );
  if (!spoken.length) return [];
  const standing = standingActions(ledger).filter((action) => spoken.includes(action));
  const sources = await listChangeSources(
    db,
    key,
    standing.map(({ actionId }) => actionId)
  );
  const files = await findMaterialFileDigests(
    db,
    [...sources.values()].flatMap(({ file }) => (file ? [file.materialId] : []))
  );
  const notes = standing.flatMap((action) => {
    const source = sources.get(action.actionId);
    const found = source ? reported(source, files) : cited(action);
    if (!found.length) return [];
    const { kind, id, delegator } = action.actor;
    const note: RequestNote = {
      schema: 't3x/request-note/v1',
      sources: found,
      from: { kind, id },
      ...(delegator ? { for: { kind: delegator.kind, id: delegator.id } } : {}),
      salt: randomBytes(16).toString('hex'),
    };
    const { canonicalJson, digest } = serializeRequestNote(note);
    return [{ actionId: action.actionId, digest, note: canonicalJson }];
  });
  // Preparing the same draft again finds the notes of the first time, so the digests stay the same.
  const kept = new Map(
    (await keepRequestNotes(db, key, notes)).map(({ actionId, digest }) => [actionId, digest])
  );
  return standing.flatMap(({ actionId, sequence }) => {
    const digest = kept.get(actionId);
    return digest ? [{ edit: sequence, digest: digest as Digest }] : [];
  });
}

export type CheckedWords = Pick<WorkspaceAuthoringAction, 'words' | 'wordsRemoval'>;

/** What a person reads: the words, and where they are. Nothing else can make them look changed. */
const readable = (sources: readonly RequestSource[]) =>
  JSON.stringify(
    sources.flatMap(({ text, before, after, uri, page }) =>
      text ? [[text, before, after, uri, page]] : []
    )
  );

/**
 * Hold the words that T3X shows for the edits of a commit against the notes that the commit names.
 * An older commit names none, and an edit by hand has no words, so nothing is said about those.
 */
export async function checkRequestNotes(
  db: AnyDB,
  projectId: string,
  proposal: ProposalStatement,
  actions: DraftActionLedger['actions'],
  shown: ReadonlyMap<string, ChangeSource>
): Promise<Map<string, CheckedWords>> {
  const references = requestNoteReferences(proposal);
  const saved = await findRequestNotes(
    db,
    projectId,
    references.map(({ digest }) => digest)
  );
  const notes = new Map(saved.map((row) => [row.digest, row]));
  const checked = new Map<string, CheckedWords>();
  for (const { edit, digest } of references) {
    const action = actions.find(({ sequence }) => sequence === edit);
    if (!action) continue;
    const row = notes.get(digest);
    if (row?.removal) {
      checked.set(action.actionId, { words: 'removed', wordsRemoval: row.removal });
      continue;
    }
    const note = row?.note ? readRequestNote(row.note, digest) : undefined;
    const source = shown.get(action.actionId);
    const words = source ? reported(source, new Map()) : cited(action);
    if (note === undefined) checked.set(action.actionId, { words: 'missing' });
    else if (note === null) checked.set(action.actionId, { words: 'changed' });
    // The note only points to a message, which the person who wrote it can open.
    else if (!note.sources.some(({ text }) => text)) continue;
    else if (!words.length) checked.set(action.actionId, { words: 'missing' });
    else
      checked.set(action.actionId, {
        words: readable(note.sources) === readable(words) ? 'same' : 'changed',
      });
  }
  return checked;
}

/** Two notes with the same words from the same place. Each note has its own salt. */
export const sameWords = (left: RequestNote, right: RequestNote) =>
  JSON.stringify(left.sources) === JSON.stringify(right.sources);

const MAX_REQUESTS = 20;
const MAX_WORDS = 600;
const short = (words: string) =>
  words.length > MAX_WORDS ? `${words.slice(0, MAX_WORDS - 1)}…` : words;

/** What was asked for the changes of a commit, read from its notes, for an app or the assistant. */
export async function readRequests(db: AnyDB, projectId: string, proposal: ProposalStatement) {
  const references = requestNoteReferences(proposal).sort((left, right) => left.edit - right.edit);
  const listed = references.slice(0, MAX_REQUESTS);
  const saved = await findRequestNotes(
    db,
    projectId,
    listed.map(({ digest }) => digest)
  );
  const notes = new Map(saved.map((row) => [row.digest, row]));
  const asked = listed.map(({ digest }) => {
    const row = notes.get(digest);
    if (row?.removal) return { words: 'removed' as const };
    if (!row?.note) return { words: 'missing' as const };
    const note = readRequestNote(row.note, digest);
    if (!note) return { words: 'changed' as const };
    return {
      words: 'same' as const,
      sources: note.sources.map(({ text, name, page, uri }) => ({
        ...(text ? { quote: short(text) } : {}),
        ...(name ? { file: name } : {}),
        ...(page ? { page } : {}),
        ...(uri ? { address: uri } : {}),
      })),
    };
  });
  return {
    ...(asked.length ? { asked: await withLocalIds(db, projectId, asked) } : {}),
    ...(references.length > listed.length ? { moreAsked: references.length - listed.length } : {}),
  };
}
