import { createHash } from 'node:crypto';
import {
  canonicalizeProtocolValue,
  type Digest,
  type ProposalStatement,
  type ProtocolValue,
} from '@t3x-dev/transition';
import { z } from 'zod';
import type { ProposalDraft } from './draft';

export const REQUEST_NOTE_SCHEMA = 't3x/request-note/v1' as const;
export const REQUEST_NOTE_MEDIA_TYPE = 'application/vnd.t3x.request-note.v1+json' as const;

/** The intent of a commit whose words are in request notes. It is not a name people gave. */
export const REQUEST_NOTE_INTENT = 'Kept in the request notes of this commit.' as const;

const text = z.string().min(1);
const actor = z.strictObject({ kind: text, id: text });
const requestSourceSchema = z.strictObject({
  /** The exact words. Left out when only the message they are in is known. */
  text: text.optional(),
  /** A little of the original on each side of the words. */
  before: text.optional(),
  after: text.optional(),
  uri: text.optional(),
  /** Of the original file or message. */
  digest: text.optional(),
  name: text.optional(),
  page: z.number().int().positive().optional(),
  /** 'found': T3X found the words in the original. 'unreadable': it had no text to compare. */
  check: z.enum(['found', 'unreadable']).optional(),
});
const requestNoteSchema = z.strictObject({
  schema: z.literal(REQUEST_NOTE_SCHEMA),
  sources: z.array(requestSourceSchema).min(1),
  /** Who handed the words to T3X, and the person they acted for. */
  from: actor,
  for: actor.optional(),
  /** Random, so that nobody can guess short words from the digest. */
  salt: z.string().regex(/^[0-9a-f]{32}$/),
});

/**
 * What was asked for one edit, and where the words come from. A commit holds only the digest, so the
 * note can be removed without breaking the history.
 */
export type RequestNote = z.infer<typeof requestNoteSchema>;
export type RequestSource = z.infer<typeof requestSourceSchema>;

/** The exact bytes that are kept, and their digest. */
export function serializeRequestNote(note: RequestNote): { canonicalJson: string; digest: Digest } {
  const canonicalJson = canonicalizeProtocolValue(
    requestNoteSchema.parse(note) as unknown as ProtocolValue
  );
  return { canonicalJson, digest: digestRequestNote(canonicalJson) };
}

const digestRequestNote = (canonicalJson: string): Digest =>
  `sha256:${createHash('sha256').update(canonicalJson, 'utf8').digest('hex')}`;

/** The note, or null when these are not the bytes that the commit names. */
export function readRequestNote(canonicalJson: string, digest: string): RequestNote | null {
  if (digestRequestNote(canonicalJson) !== digest) return null;
  return requestNoteSchema.parse(JSON.parse(canonicalJson));
}

/** Which edit of the draft a note is about, by its number, and the digest of the note. */
export interface RequestNoteReference {
  edit: number;
  digest: Digest;
}

const NOTE_URI = /^t3x:\/\/request-notes\/([1-9]\d*)$/;

/** Names the notes in the intent of a proposal, where the commit protects their digests. */
export function requestNoteIntent(notes: readonly RequestNoteReference[]): ProposalDraft['intent'] {
  if (!notes.length) return { mode: 'unspecified' };
  return {
    mode: 'inferred',
    value: REQUEST_NOTE_INTENT,
    // The protocol keeps evidence as a sorted set.
    evidence: [...notes]
      .sort((left, right) => (left.digest < right.digest ? -1 : 1))
      .map(({ edit, digest }) => ({
        resource: {
          uri: `t3x://request-notes/${edit}`,
          mediaType: REQUEST_NOTE_MEDIA_TYPE,
          digest,
        },
        locator: { scheme: 'json-pointer', value: '' },
      })),
  };
}

/** The intent that somebody wrote, or null. The one that only names request notes says nothing. */
export function writtenIntent(intent: { mode: string; value?: string }): string | null {
  return intent.mode === 'unspecified' || intent.value === REQUEST_NOTE_INTENT
    ? null
    : (intent.value ?? null);
}

/** The notes that a proposal names. */
export function requestNoteReferences(proposal: ProposalStatement): RequestNoteReference[] {
  const { intent } = proposal.predicate;
  if (intent.mode === 'unspecified') return [];
  return intent.evidence.flatMap(({ resource: { uri, mediaType, digest } }) => {
    const edit = mediaType === REQUEST_NOTE_MEDIA_TYPE && NOTE_URI.exec(uri)?.[1];
    return edit ? [{ edit: Number(edit), digest }] : [];
  });
}
