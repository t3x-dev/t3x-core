import { randomBytes } from 'node:crypto';
import type { DraftActionLedger, DraftActionRecord } from '@t3x-dev/application';
import {
  type RequestNote,
  type RequestNoteReference,
  type RequestSource,
  serializeRequestNote,
} from '@t3x-dev/core';
import {
  type AnyDB,
  type ChangeSource,
  findMaterialFileDigests,
  keepRequestNotes,
  listChangeSources,
} from '@t3x-dev/storage';
import type { Digest } from '@t3x-dev/transition';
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
