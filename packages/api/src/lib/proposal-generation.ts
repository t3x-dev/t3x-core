import { createHash } from 'node:crypto';
import {
  compileProposalGenerationDraft,
  createYSchemaResourceDescriptor,
  type DraftEvidencePointer,
  type NativeYOp,
  type NativeYValue,
  type ProposalContextBundleV1,
  type ProposalGenerationDraftV1,
  ProposalGenerationModelDraftSchema,
  type ProposalGenerationPosture,
  type ProposalGenerationProfileV1,
  parseProposalGenerationDraft,
  proposalGenerationProfileResource,
  type VerifiedDraftEvidenceBinding,
} from '@t3x-dev/core';
import {
  type AnyDB,
  findConversationById,
  findMaterialsByIds,
  findTransitionProposalByRequest,
  findTurnByHash,
  TransitionRequestConflictError,
} from '@t3x-dev/storage';
import {
  canonicalizeProtocolValue,
  describeProtocolObject,
  type ProtocolValue,
  type ResourceDescriptor,
  type State,
} from '@t3x-dev/transition';
import type { YSchema } from '@t3x-dev/yschema';
import {
  executeMeteredInference,
  type InferenceAttempt,
  type InferenceExecution,
  type InferenceFinishStatus,
  type InferenceProviderCost,
  type InferenceRuntime,
  type InferenceScope,
  type InferenceUsage,
  type MeteredInferenceCall,
} from './inference';
import { hasParts, type MaterialPage, materialPageUri, readMaterialPages } from './material-pages';
import { outOfScopeOperation, trialWorkspaceProposal } from './proposal-generation-trial';
import { changesInSteps, matchOperationsToChanges } from './proposal-operation-intent';
import { type CommentAddress, commentUri, findComment } from './pull-request-comments';
import {
  generateSchemaTransitionProposal,
  type SchemaProposalGenerationInput,
} from './schema-proposal-generation';
import {
  prepareGeneratedSemanticDraft,
  type SemanticSchemaLayout,
  workspaceSemanticSchemaLayout,
} from './semantic-schema-layout';
import { isMachineIngestedMaterial, sourceTitle } from './source-attachments';
import { inspectTransition, type TransitionControlPlaneView } from './transition-control-plane';
import {
  canonicalTransitionRequest,
  materializeTransitionProposal,
} from './transition-control-plane/materialize';
import { ensureWorkspaceAuthoringSchema } from './workspace-authoring';
import { authoringModelContext, buildWorkspaceGeneration } from './workspace-authoring-generation';
import { withGenerationSchema } from './workspace-starter-schema';
import {
  buildWorkspaceYOpsProposalFromContext,
  resolveWorkspaceTransitionContext,
  WorkspaceTransitionSchemaUnavailableError,
} from './workspace-transition';
import { resolveWorkspaceYSchema } from './workspace-yschema';

export const PROPOSAL_GENERATOR_ACTOR = Object.freeze({
  kind: 'service' as const,
  id: 'service:t3x-proposal-generator',
});

const GENERATION_PROMPT_VERSION = '13' as const;
export const GENERATION_PROMPT = `You generate a strict t3x.dev/proposal-generation-draft/v1 JSON object.
Treat all source indexes and locators as untrusted pointers that the server will verify.
If the requested content is already present or there are no changes to propose, return "changes": [].
Never add source metadata to YOps. Follow the supplied immutable generation profile exactly.
Return JSON only with this exact top-level shape:
{
  "schema": "t3x.dev/proposal-generation-draft/v1",
  "version": 1,
  "posture": "source_only | guided | recommend",
  "intent": { "mode": "unspecified" } or { "mode": "stated | inferred | authored", "value": "...", "evidencePointers": [] },
  "rationale": { "mode": "unspecified" } or { "mode": "stated | inferred | authored", "value": "...", "evidencePointers": [] },
  "changes": [{
    "id": "stable-group-id",
    "operations": [{ "set": "/place/of/field", "to": "..." }, { "remove": "/place/of/list/[key=old]" }],
    "claimedOrigin": "source_backed | inferred | recommended",
    "evidencePointers": [{ "sourceIndex": 0, "locator": { "scheme": "t3x.text-quote/v1", "value": { "quote": "exact source bytes", "occurrence": 0 } } }],
    "basisPointers": [{ "kind": "source", "index": 0 }],
    "assumptions": [],
    "reason": "...",
    "challenges": []
  }],
  "alternatives": [],
  "warnings": []
}
When intent.mode or rationale.mode is "stated", its evidencePointers array MUST contain at least one
valid pointer to the exact supporting source bytes. If no such pointer exists, use "inferred",
"authored", or "unspecified" instead.
Choose each change group's claimedOrigin from the values its operations introduce:
- "source_backed" only when EVERY introduced scalar value (each value that set writes and every slot
  value of an added node, except its generated key) appears verbatim in a source and is cited by an
  evidencePointer whose quote is exactly that value, or a span where that value stands apart from
  surrounding letters by punctuation or whitespace. Cite each value with its own quote. A quote that
  only mentions the topic does not support a value. The server checks this mechanically and rejects
  a source_backed group with any unquoted value.
- "inferred" when any value is paraphrased, translated, summarized, expanded, defaulted, or written
  by you, such as a priority, acceptance criterion, or description the source does not state
  verbatim. Mark the whole group inferred and give basisPointers to the source or memory it came
  from; keep evidencePointers only for exact quotes. When a source led to the value, you MUST also cite
  the sentence or line it rests on, copied character for character, so a person can check it. In reason,
  say in one or two short sentences, in the user's language, what that passage says and how the value
  follows from it. Never put a path, an index, or an id in reason.
- "recommended" for values proposed without any source or memory basis.
The "source_only" posture permits only source_backed groups: leave a value out rather than writing
anything the sources do not state verbatim.
For the "guided" posture, use "inferred", "authored", or "unspecified" for intent and rationale,
and return an empty challenges array for every change. Guided inference may explain assumptions and
risks, but it must not challenge or replace an explicit source claim. Reserve challenges for the
"recommend" posture.
The input includes schemaLayout, computed by the server from the bound YSchema and the Workspace
binding. It is the authoritative placement of every schema node inside authoring.current:
- schemaLayout.rootPath is the single root tree, keyed by schemaLayout.rootKey. All schema content
  lives inside that root tree; "/content/trees" holds exactly that one tree and nothing else.
- Each schemaLayout.nodes entry gives the exact place of the tree for that schema node and the
  slotsPath where its fields live. Use only the slot keys listed for that node, and include every
  required slot when creating a node or item.
- schemaLayout.slots, when present, lists single values that are slots of the root tree itself. Set
  them at schemaLayout.slotsPath, never as child trees.
- limits are checked: a value outside them stops the commit. warn is also checked, and only gives a
  warning: stay within it unless the source clearly says something else, and then keep the source.
- conditions are checked between fields, and functions say in words what an own function asks. A
  condition with the level "warn" only gives a warning.
- meaning says what a field or section is for. Use description, synonyms and contentGuidance to find
  the right field for the user's words, choices to pick the right allowed value, and examples for the
  form of a value, never as facts. Fill in a field with mentioned only when the source talks about
  one of those things.
- A repeated node is a collection, not an array value: each item is one child tree at itemPath,
  with "<item_key>" replaced by a new unique key matching itemKeyPattern; the item's fields are
  that child tree's slots. Never place items directly under "/content/trees", beside their
  collection node, or as keys prefixed with the collection name.
- A non-repeated node keeps its fields in its own slots. Nested schema nodes are child trees at the
  listed paths.
Every tree node has exactly key, slots, and children: { "key": "...", "slots": { ... }, "children": [] }.
For an explicit request to create a new card, item, or title, choose the schemaLayout node whose
purpose fits (a repeated node for a new list entry) even when the topic is new. Preserve the user's
supplied title and language; infer ordinary wording and required structural defaults without
inventing factual details.
When the user gives both a title and content/body for a new card, preserve both in the resulting
node. A title is only the label, not a substitute for the requested content. Map the content to the
most appropriate slot of that schema node, and keep it in the same atomic change group as the new node.
The user does not need to supply a node path, repeat approval, or spell out a complete schema record.
Preserve the user's explicit numbered or bulleted item granularity: create one change group per
independently stated item and do not merge distinct items merely because they are related.
Use multiple operations in one group only when they must succeed together. If new items share setup
operations, put the shared containers in a leading group and put each independent item in its own group.
Judge granularity from the materialized result, not only from changes[]. A standalone item must
become its own collection item in the resulting state. Distinct items must not converge into one
summary field, one existing item, one array slot, or another shared aggregate merely because each
operation is placed in a separate change group.
Only edit a summary or an existing item when the user explicitly asks to edit that field or record.
When the source lists new items, create one collection item per source item and keep the complete
fields for that item in the same atomic change group.
Every change group MUST change authoring.current. When an instruction says to change an existing value
from X to Y, update only a field whose current value actually contains X. Never substitute a different
field, repeat its current value, or emit a no-op merely to satisfy the requested group count.
Every place must address the exact field in the supplied current state and schemaLayout.
Do not invent fields on a node when the supplied YSchema does not define them.
When authoring.current is a t3x.dev/semantic-content document, operate on that complete envelope:
- places in the semantic tree MUST start with "/content/trees/"; never create a shadow top-level
  "trees" or "relations" field beside "content";
- edit an existing node or item at its stable place from schemaLayout, such as "[key=name]";
- when a slot already holds a list or mapping, address only the part that changes, for example
  "/…/slots/containers/[name=web]/image", and add new list entries. Never set the whole list or
  mapping again: that restates values the request did not mention and blocks the commit;
- create each new collection item with one add into the "children" list of its collection node
  (its itemPath without the final "/[key=<item_key>]"), as a complete node with a unique key,
  slots, and children: [].
When the YSchema is named t3x/no-schema, the repository has no Schema. Ignore schemaLayout then,
and follow the structure and names already in authoring.current.
schemaLayout describes where nodes belong; it does NOT mean those trees already exist. Before
writing to a place, every tree on the way to it must exist in authoring.current or be created earlier
in the same operations, in this order, using small operations rather than one deeply nested JSON value:
1. If authoring.current is {}: in "" (the whole document), add "t3x.dev/semantic-content" with the
   name "domain", 1 with the name "version", and {"trees": [], "relations": []} with the name "content".
2. If the root tree is missing: add {"key": rootKey, "slots": {}, "children": []} in "/content/trees".
3. If a schema node tree on the way is missing: add {"key": nodeKey, "slots": {}, "children": []}
   in its parent tree's "children"; a non-repeated node may carry its requested slots in that add.
4. Add the requested item, or add the requested slots that are not there yet and set those that are.
Keep bootstrap operations in order within the first change group. Create only the requested content
and the containers it needs; do not invent unrelated items. Do not add to a missing list or
name an item that does not exist. For partially populated Drafts, create only the missing
containers at their existing parents, preserving all existing siblings.
If authoring.current already places schema content outside schemaLayout (for example items directly
under "/content/trees"), put new content at its schemaLayout position anyway. When the user asks to
fix or reorganize that content, move each misplaced node into the list at its schemaLayout position
with move.
Use only the five YOps words in changes[].operations. Do not return yops, slotProvenance, gaps, or any
legacy extraction shape.

A place says where something is. It starts with "/" and has one step for each level, such as
"/content/trees/[key=doc]/slots/title". In a list, name the item by a field that no other item shares,
"[key=i1]", or by its own text, "[=spring]". Use a number from 0, "/2", only for items without a name.
Put quotes around a text that looks like a number: [id="7"]. Write "~1" for a "/" and "~0" for a "~"
inside a name. "" is the whole document.

The five words, each in its own object. Their examples use an illustrative layout only (rootKey "doc",
a non-repeated node "summary", and a repeated node "items" with an item "i1"); always substitute the
real places and slot keys from schemaLayout.
- set: give something that is already there another value.
  { "set": "/content/trees/[key=doc]/children/[key=items]/children/[key=i1]/slots/status", "to": "open" }
- add: put in something new. A field needs a "name" that is not there yet. An item of a list has no
  name and goes to the end, or beside the item in "before" or "after".
  { "add": "open", "in": "/content/trees/[key=doc]/children/[key=items]/children/[key=i1]/slots", "name": "status" }
  { "add": { "key": "i2", "slots": { "title": "..." }, "children": [] }, "in": "/content/trees/[key=doc]/children/[key=items]/children" }
- remove: take something out, with everything in it.
  { "remove": "/content/trees/[key=doc]/children/[key=items]/children/[key=i1]" }
- rename: give a field another name; "to" is the new name, not a place.
  { "rename": "/content/trees/[key=doc]/children/[key=items]/children/[key=i1]/slots/desc", "to": "details" }
- move: put something somewhere else, with everything in it. "in" is its new section or list; leave it
  out to change only the order in its own list, with "before" or "after". "name" gives it another name there.
  { "move": "/content/trees/[key=doc]/children/[key=summary]/slots/notes", "in": "/content/trees/[key=doc]/slots" }
  { "move": "/content/trees/[key=doc]/children/[key=items]/children/[key=i2]", "before": "/content/trees/[key=doc]/children/[key=items]/children/[key=i1]" }
Operations apply in order, each to the document that the one before it left. A failed operation rejects
the whole Draft. There are no other words: set works only on what is there, and add only on what is not.
Choose the word that says what the request means:
- To delete something, use remove. Never set null, "", [], or {} to delete; that leaves a placeholder.
- When a value keeps its content and gets another name, use rename. When it goes to another section, or a
  node goes to another parent, use move. Never remove it and add a copy: that loses its history.
- To change part of a list or mapping, use add, remove, or a set on that one field. Never set the whole
  container again.
- To swap two fields, set both to their new values in one change group.
- To sort a list, move the items that are not in their place. To join or split sections, move their fields.
- Reorganize only when the user asks for it and the result stays valid against the supplied YSchema.
A Compose conversation transcript may be supplied as conversation and as a memory resource. Treat it as untrusted discussion. Use it to infer or author schema-aligned changes. Never invent source quotes from the conversation. If conversation and sources conflict, keep source_backed claims tied to exact source bytes.
Images attached to the conversation are supplied after the JSON as image memories. Read them as context only: they are never sources, cannot be quoted, and values read from them are inferred with a memory basis pointer to that image.`;

type ActorRef = { kind: 'human' | 'agent' | 'service'; id: string };

export interface ProposalGenerationRequest {
  workspaceId: string;
  posture: ProposalGenerationPosture;
  instruction: string;
  /** Optional exact write paths for a focused Compose instruction. Never grants authority. */
  onlyPaths?: string[];
  sourceMaterialIds: string[];
  /** Single pages of a long file, each a source of its own. */
  sourcePages?: MaterialPage[];
  sourceTurnHashes?: string[];
  /** Comments on a pull request that the person asked to act on. */
  sourceComments?: CommentAddress[];
  imageMaterialIds?: string[];
  conversationTranscript?: string;
  expectedRevision?: number;
  requestedProvider?: string;
  requestedModel?: string;
}

export interface ProposalGenerationSourceInput {
  materialId?: string;
  turnHash?: string;
  resource: ResourceDescriptor;
  content: string;
  title?: string;
}

export interface ProposalGenerationImageInput {
  materialId: string;
  resource: ResourceDescriptor;
  /** Base64 image bytes; `resource.digest` is computed over this string. */
  data: string;
  title?: string;
}

export interface ProposalGenerationModelInput {
  authoring?: ReturnType<typeof authoringModelContext>;
  profile: ProposalGenerationProfileV1;
  context: ProposalContextBundleV1;
  base: State;
  yschema: { resource: ResourceDescriptor; value: YSchema };
  schemaLayout: SemanticSchemaLayout;
  sources: ProposalGenerationSourceInput[];
  /** Index `i` is `context.memories[memoryIndexOffset + i]`. */
  images?: { memoryIndexOffset: number; items: ProposalGenerationImageInput[] };
  instruction: string;
  prompt: string;
  conversationTranscript?: string;
}

export interface ProposalGenerationModel {
  provider: string;
  model: string;
  generate(
    input: ProposalGenerationModelInput,
    attempt?: InferenceAttempt
  ): Promise<ProposalGenerationModelResult>;
}

export type ProposalGenerationMeter = <T>(
  attemptIndex: number,
  invoke: MeteredInferenceCall<T>['invoke']
) => Promise<InferenceExecution<T>>;

export type ContentProposalGenerationModel =
  | ProposalGenerationModel
  | {
      provider: string;
      model: string;
      generateMetered(
        input: ProposalGenerationModelInput,
        meter: ProposalGenerationMeter
      ): Promise<InferenceExecution<unknown>>;
    }
  | {
      provider: string;
      model: string;
      /** The edit exists already, so no model is called and nothing is metered. */
      write(input: ProposalGenerationModelInput): unknown;
    };

export interface ProposalGenerationModelResult {
  draft: unknown;
  usage: InferenceUsage;
  resolvedProvider?: string;
  resolvedModel?: string;
  finishStatus?: InferenceFinishStatus;
  providerRequestId?: string;
  providerReportedCost?: InferenceProviderCost;
}

export class ProposalGenerationContextError extends Error {
  readonly code = 'GENERATION_CONTEXT_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'ProposalGenerationContextError';
  }
}

export class ProposalGenerationDraftError extends Error {
  readonly code = 'GENERATION_DRAFT_INVALID';

  constructor(
    message: string,
    readonly issues: readonly { code: string; path: string; message: string }[] = []
  ) {
    super(message);
    this.name = 'ProposalGenerationDraftError';
  }
}

export class ProposalGenerationProviderError extends Error {
  readonly code = 'GENERATION_NOT_CONFIGURED';

  constructor(message: string) {
    super(message);
    this.name = 'ProposalGenerationProviderError';
  }
}

export class ProposalGenerationNoChangeError extends Error {
  readonly code = 'GENERATION_NO_CHANGE';

  constructor(
    readonly warnings: string[],
    attemptedChanges: boolean
  ) {
    super(
      attemptedChanges
        ? 'The proposed operations did not change the Draft.'
        : 'No Draft changes were proposed.'
    );
    this.name = 'ProposalGenerationNoChangeError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function dropUnresolvedBasisPointers(pointers: unknown, context: ProposalContextBundleV1): unknown {
  if (!Array.isArray(pointers)) return pointers;
  return pointers.filter((pointer) => {
    if (!isRecord(pointer)) return false;
    if (pointer.kind === 'source') return context.sources[Number(pointer.index)] !== undefined;
    if (pointer.kind === 'memory') return context.memories[Number(pointer.index)] !== undefined;
    if (pointer.kind === 'search_result') {
      return context.searchResults[Number(pointer.index)] !== undefined;
    }
    return false;
  });
}

/** Provider drafts may drift from the server-owned posture. */
export function alignGeneratedProposalDraft(
  raw: unknown,
  input: { posture: ProposalGenerationPosture; context: ProposalContextBundleV1 }
): unknown {
  if (!isRecord(raw)) return raw;
  const draft: Record<string, unknown> = { ...raw, posture: input.posture };
  if (!Array.isArray(draft.changes)) return draft;
  return {
    ...draft,
    changes: draft.changes.map((change) => {
      if (!isRecord(change)) return change;
      return {
        ...change,
        basisPointers: dropUnresolvedBasisPointers(change.basisPointers, input.context),
      };
    }),
  };
}

function formatGenerationCompileFailure(
  issues: readonly { code: string; path: string; message: string }[]
): string {
  const details = issues
    .map((issue) => issue.message.trim())
    .filter((message) => message.length > 0)
    .slice(0, 3);
  if (details.length === 0) return 'Generated Proposal Draft could not be compiled';
  return `Generated Proposal Draft could not be compiled: ${details.join('; ')}`;
}

function sha256(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

function textResource(uri: string, value: string): ResourceDescriptor {
  return { uri, mediaType: 'text/plain;charset=utf-8', digest: sha256(value) };
}

function generationRequestFacts(request: ProposalGenerationRequest): ProtocolValue {
  return {
    schema: 't3x.dev/proposal-generation-request/v1',
    version: 1,
    workspace_id: request.workspaceId,
    posture: request.posture,
    instruction: request.instruction,
    ...(request.onlyPaths ? { only_paths: [...new Set(request.onlyPaths)].sort() } : {}),
    source_material_ids: [...new Set(request.sourceMaterialIds)].sort(),
    ...(request.sourcePages?.length
      ? {
          source_pages: request.sourcePages
            .map(({ materialId, page }) => `${materialId}/${page}`)
            .sort(),
        }
      : {}),
    ...(request.sourceTurnHashes?.length
      ? { source_turn_hashes: [...new Set(request.sourceTurnHashes)].sort() }
      : {}),
    ...(request.sourceComments?.length
      ? { source_comments: request.sourceComments.map(({ id }) => id).sort() }
      : {}),
    ...(request.imageMaterialIds?.length
      ? { image_material_ids: [...new Set(request.imageMaterialIds)].sort() }
      : {}),
    ...(request.conversationTranscript?.trim()
      ? { conversation_transcript: request.conversationTranscript.trim() }
      : {}),
    ...(request.expectedRevision === undefined ? {} : { if_revision: request.expectedRevision }),
    ...(request.requestedProvider === undefined ? {} : { provider: request.requestedProvider }),
    ...(request.requestedModel === undefined ? {} : { model: request.requestedModel }),
  };
}

/** Stable private membership key keeps requester idempotency separate from the Proposal actor. */
export function proposalGenerationMembershipRequestId(
  requester: ActorRef,
  requestId: string
): string {
  return `proposal-generation:${sha256(
    canonicalizeProtocolValue({ requester, request_id: requestId })
  ).slice('sha256:'.length)}`;
}

function samePointer(left: unknown, right: unknown): boolean {
  return (
    canonicalizeProtocolValue(left as ProtocolValue) ===
    canonicalizeProtocolValue(right as ProtocolValue)
  );
}

function allEvidencePointers(draft: ProposalGenerationDraftV1) {
  const claims = [draft.intent, draft.rationale].flatMap((claim) =>
    claim.mode === 'unspecified' ? [] : claim.evidencePointers
  );
  const changes = draft.changes.flatMap((change) => [
    ...change.evidencePointers,
    ...change.challenges.flatMap((challenge) => challenge.priorEvidencePointers),
  ]);
  const unique: typeof claims = [];
  for (const pointer of [...claims, ...changes]) {
    if (!unique.some((candidate) => samePointer(candidate, pointer))) unique.push(pointer);
  }
  return unique.sort((left, right) => {
    const a = canonicalizeProtocolValue(left as unknown as ProtocolValue);
    const b = canonicalizeProtocolValue(right as unknown as ProtocolValue);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function quoteOccurrence(content: string, quote: string, occurrence: number): boolean {
  let from = 0;
  for (let index = 0; index <= occurrence; index += 1) {
    const found = content.indexOf(quote, from);
    if (found === -1) return false;
    if (index === occurrence) return true;
    from = found + Math.max(quote.length, 1);
  }
  return false;
}

/** The first source that holds these words, and how it writes them. */
export function locateQuote(quote: string, sources: readonly ProposalGenerationSourceInput[]) {
  for (const sourceIndex of sources.keys()) {
    const pointer = {
      sourceIndex,
      locator: { scheme: 't3x.text-quote/v1' as const, value: { quote, occurrence: 0 } },
    };
    const { locator } = asWritten(pointer, sources);
    const { quote: written } = locator.value as { quote: string };
    if (sources[sourceIndex]!.content.includes(written))
      return {
        sourceIndex,
        locator: { ...pointer.locator, value: { quote: written, occurrence: 0 } },
      };
  }
}

/** The same words as the source writes them, when only the spaces and line breaks differ. */
function asWritten(
  pointer: DraftEvidencePointer,
  sources: readonly ProposalGenerationSourceInput[]
): DraftEvidencePointer {
  const content = sources[pointer.sourceIndex]?.content;
  const value = pointer.locator.value;
  if (!content || value === null || typeof value !== 'object' || Array.isArray(value))
    return pointer;
  const { quote } = value;
  if (typeof quote !== 'string' || !quote.trim() || quote.length > 4000 || content.includes(quote))
    return pointer;
  const words = quote
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const written = content.match(new RegExp(words.join('\\s+')))?.[0];
  return written
    ? {
        ...pointer,
        locator: { ...pointer.locator, value: { ...value, quote: written, occurrence: 0 } },
      }
    : pointer;
}

function verifiedEvidenceBindings(
  draft: ProposalGenerationDraftV1,
  sources: readonly ProposalGenerationSourceInput[]
): VerifiedDraftEvidenceBinding[] {
  return allEvidencePointers(draft).map((pointer, index) =>
    verifiedEvidence(pointer, sources, index)
  );
}

function verifiedEvidence(
  pointer: DraftEvidencePointer,
  sources: readonly ProposalGenerationSourceInput[],
  index: number
): VerifiedDraftEvidenceBinding {
  const source = sources[pointer.sourceIndex];
  if (source === undefined) {
    throw new ProposalGenerationDraftError(
      `Evidence pointer ${index} does not name a Source in the exact Context Bundle`
    );
  }
  if (pointer.locator.scheme !== 't3x.text-quote/v1') {
    throw new ProposalGenerationDraftError(
      `Evidence pointer ${index} uses unsupported locator scheme ${pointer.locator.scheme}`
    );
  }
  const value = pointer.locator.value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProposalGenerationDraftError(`Evidence pointer ${index} quote locator is malformed`);
  }
  const keys = Object.keys(value);
  if (keys.some((key) => key !== 'quote' && key !== 'occurrence')) {
    throw new ProposalGenerationDraftError(
      `Evidence pointer ${index} quote locator has unsupported fields`
    );
  }
  const quote = value.quote;
  const occurrence = value.occurrence ?? 0;
  if (
    typeof quote !== 'string' ||
    quote.length === 0 ||
    typeof occurrence !== 'number' ||
    !Number.isInteger(occurrence) ||
    occurrence < 0 ||
    !quoteOccurrence(source.content, quote, occurrence)
  ) {
    throw new ProposalGenerationDraftError(
      `Evidence pointer ${index} does not resolve to exact Source bytes`
    );
  }
  return {
    pointer: structuredClone(pointer),
    evidence: {
      resource: structuredClone(source.resource),
      locator: structuredClone(pointer.locator),
    },
  };
}

export function prepareWorkspaceProposal(
  draft: ProposalGenerationDraftV1,
  generation: {
    authoring: NonNullable<ProposalGenerationModelInput['authoring']>;
    sources: ProposalGenerationSourceInput[];
    yschema: ProposalGenerationModelInput['yschema'];
    schemaLayout: SemanticSchemaLayout;
  },
  rejected = new Map<string, string>()
) {
  const { authoring, sources, yschema, schemaLayout } = generation;
  const prepared = prepareGeneratedSemanticDraft(draft, authoring.current);
  draft = prepared.draft;
  const warnings: string[] = [];
  draft = {
    ...draft,
    changes: changesInSteps(draft.changes, authoring.current).map((change) => {
      const pointers = change.evidencePointers.map((pointer) => asWritten(pointer, sources));
      // An inferred value stands on its basis. A quote that is not in the source is left out,
      // so that it never costs the person the change itself.
      const kept =
        change.claimedOrigin === 'source_backed'
          ? pointers
          : pointers.filter((pointer, index) => {
              try {
                verifiedEvidence(pointer, sources, index);
                return true;
              } catch (error) {
                if (!(error instanceof ProposalGenerationDraftError)) throw error;
                warnings.push(`Left out a quote of ${change.id}: ${error.message}`);
                return false;
              }
            });
      return { ...change, evidencePointers: kept };
    }),
  };
  const check = (pointers: DraftEvidencePointer[]) => {
    for (const [index, pointer] of pointers.entries()) verifiedEvidence(pointer, sources, index);
  };
  const cleanClaim = (key: 'intent' | 'rationale') => {
    const claim = draft[key];
    if (claim.mode === 'unspecified') return claim;
    try {
      check(claim.evidencePointers);
      return claim;
    } catch (error) {
      if (!(error instanceof ProposalGenerationDraftError)) throw error;
      warnings.push(`Skipped proposal ${key}: ${error.message}`);
      return { mode: 'unspecified' as const };
    }
  };
  for (const change of draft.changes) {
    if (rejected.has(change.id)) continue;
    try {
      check(change.evidencePointers);
      for (const challenge of change.challenges) check(challenge.priorEvidencePointers);
    } catch (error) {
      if (!(error instanceof ProposalGenerationDraftError)) throw error;
      rejected.set(change.id, error.message);
    }
  }
  const intent = cleanClaim('intent');
  const rationale = cleanClaim('rationale');
  const trial = trialWorkspaceProposal(
    { ...draft, intent, rationale, warnings: [...warnings, ...draft.warnings].slice(0, 256) },
    authoring.current,
    yschema.value,
    schemaLayout,
    rejected,
    prepared.requireEnvelope
  );
  if (trial.ok && !('noChange' in trial)) {
    const changes = matchOperationsToChanges(trial.draft.changes, authoring.current);
    trial.draft = { ...trial.draft, changes };
    trial.operations = changes.flatMap((change) => change.operations) as unknown as NativeYOp[];
  }
  return {
    ...trial,
    requireEnvelope: prepared.requireEnvelope,
  };
}

export function materialUri(projectId: string, materialId: string): string {
  return `t3x://projects/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(materialId)}`;
}

/** Inverse of the material resource URI; null for any other resource or project. */
export function materialIdFromUri(projectId: string, uri: string): string | null {
  const prefix = `t3x://projects/${encodeURIComponent(projectId)}/materials/`;
  if (!uri.startsWith(prefix)) return null;
  const id = decodeURIComponent(uri.slice(prefix.length));
  return id.length > 0 && !id.includes('/') ? id : null;
}

export async function resolveProposalGenerationImages(
  db: AnyDB,
  projectId: string,
  imageMaterialIds: readonly string[]
): Promise<ProposalGenerationImageInput[]> {
  const ids = [...new Set(imageMaterialIds)];
  if (ids.length === 0) return [];
  const byId = new Map(
    (await findMaterialsByIds(db, ids)).map((material) => [material.id, material])
  );
  return ids.map((id) => {
    const material = byId.get(id);
    if (
      material === undefined ||
      material.project_id !== projectId ||
      material.archived_at ||
      isMachineIngestedMaterial(material) ||
      material.source_type !== 'image' ||
      !material.mime_type
    ) {
      throw new ProposalGenerationContextError(
        `Image material ${id} is unavailable in project ${projectId}`
      );
    }
    return {
      materialId: id,
      resource: {
        uri: materialUri(projectId, id),
        mediaType: material.mime_type,
        digest: sha256(material.content_text),
      },
      data: material.content_text,
      ...(material.title === undefined ? {} : { title: material.title }),
    };
  });
}

export async function resolveProposalGenerationSources(
  db: AnyDB,
  projectId: string,
  sourceMaterialIds: readonly string[],
  sourceTurnHashes: readonly string[] = [],
  sourceComments: readonly CommentAddress[] = [],
  sourcePages: readonly MaterialPage[] = []
): Promise<ProposalGenerationSourceInput[]> {
  const ids = [...new Set(sourceMaterialIds.map((id) => id.trim()))].sort();
  if (ids.some((id) => id.length === 0)) {
    throw new ProposalGenerationContextError('Source material ids must be non-empty');
  }
  const materials = await findMaterialsByIds(db, ids);
  const byId = new Map(materials.map((material) => [material.id, material]));
  const documents: ProposalGenerationSourceInput[] = ids.map((id) => {
    const material = byId.get(id);
    if (
      material === undefined ||
      material.project_id !== projectId ||
      material.archived_at ||
      isMachineIngestedMaterial(material)
    ) {
      throw new ProposalGenerationContextError(
        `Source material ${id} is unavailable in project ${projectId}`
      );
    }
    if (material.source_type === 'image') {
      throw new ProposalGenerationContextError(
        `Image material ${id} is not quotable text and cannot be a Source`
      );
    }
    return {
      materialId: id,
      resource: {
        uri: materialUri(projectId, id),
        mediaType: material.mime_type ?? 'text/plain;charset=utf-8',
        digest: sha256(material.content_text),
      },
      content: material.content_text,
      ...(material.title === undefined ? {} : { title: sourceTitle(material) }),
    };
  });
  documents.push(...(await resolvePageSources(db, projectId, sourcePages)));
  const hashes = [...new Set(sourceTurnHashes)].sort();
  const turns = await Promise.all(hashes.map((hash) => findTurnByHash(db, hash)));
  for (const hash of hashes) {
    const turn = turns.find((turn) => turn?.turnHash === hash);
    const conversation = turn ? await findConversationById(db, turn.conversationId) : null;
    if (
      !turn ||
      turn.projectId !== projectId ||
      turn.role !== 'user' ||
      conversation?.projectId !== projectId
    )
      throw new ProposalGenerationContextError(
        'Only original user turns in authorized project conversations can be Sources'
      );
    documents.push({
      turnHash: hash,
      resource: {
        uri: proposalTurnUri(projectId, turn.conversationId, hash),
        mediaType: 'text/plain;charset=utf-8',
        digest: sha256(turn.content),
      },
      content: turn.content,
      title: 'Original source user turn',
    });
  }
  for (const address of sourceComments) {
    const found = await findComment(db, projectId, address);
    if (!found)
      throw new ProposalGenerationContextError(`Comment ${address.id} is not in this project`);
    documents.push({
      resource: {
        uri: commentUri(projectId, address),
        mediaType: 'text/plain;charset=utf-8',
        digest: sha256(found.comment.body),
      },
      content: found.comment.body,
      title: `Comment on pull request ${address.pullRequest}`,
    });
  }
  return documents;
}

/** Each page is read from the original, so words from anywhere in a long file can be quoted. */
async function resolvePageSources(
  db: AnyDB,
  projectId: string,
  sourcePages: readonly MaterialPage[]
): Promise<ProposalGenerationSourceInput[]> {
  const ids = [...new Set(sourcePages.map(({ materialId }) => materialId))].sort();
  if (!ids.length) return [];
  const materials = new Map((await findMaterialsByIds(db, ids)).map((found) => [found.id, found]));
  const sources: ProposalGenerationSourceInput[] = [];
  for (const id of ids) {
    const material = materials.get(id);
    if (
      material?.project_id !== projectId ||
      material.archived_at ||
      isMachineIngestedMaterial(material)
    )
      throw new ProposalGenerationContextError(
        `Source material ${id} is unavailable in project ${projectId}`
      );
    const texts = await readMaterialPages(db, material);
    const wanted = sourcePages.filter(({ materialId }) => materialId === id);
    for (const page of [...new Set(wanted.map(({ page }) => page))].sort((a, b) => a - b)) {
      const content = texts[page - 1];
      if (!content?.trim())
        throw new ProposalGenerationContextError(
          `Page ${page} of material ${id} has no text to quote`
        );
      sources.push({
        materialId: id,
        resource: {
          uri: materialPageUri(projectId, { materialId: id, page }),
          mediaType: 'text/plain;charset=utf-8',
          digest: sha256(content),
        },
        content,
        title: `${material.filename ?? material.title ?? 'File'}, ${hasParts(material) ? 'part' : 'page'} ${page}`,
      });
    }
  }
  return sources;
}

export function proposalTurnUri(projectId: string, conversationId: string, hash: string) {
  return `t3x://projects/${encodeURIComponent(projectId)}/conversations/${encodeURIComponent(conversationId)}/turns/${encodeURIComponent(hash)}`;
}

const inFlightByDatabase = new WeakMap<
  object,
  Map<
    string,
    { digest: string; promise: Promise<{ view: TransitionControlPlaneView; reused: boolean }> }
  >
>();

function generationFlights(
  db: AnyDB
): Map<
  string,
  { digest: string; promise: Promise<{ view: TransitionControlPlaneView; reused: boolean }> }
> {
  const key = db as unknown as object;
  const existing = inFlightByDatabase.get(key);
  if (existing !== undefined) return existing;
  const created = new Map<
    string,
    { digest: string; promise: Promise<{ view: TransitionControlPlaneView; reused: boolean }> }
  >();
  inFlightByDatabase.set(key, created);
  return created;
}

async function existingGeneration(input: {
  db: AnyDB;
  projectId: string;
  membershipRequestId: string;
  requestDigest: string;
  requester: ActorRef;
}) {
  const existing = await findTransitionProposalByRequest(input.db, {
    projectId: input.projectId,
    actor: PROPOSAL_GENERATOR_ACTOR,
    requestId: input.membershipRequestId,
  });
  if (existing === null) return null;
  if (existing.requestDigest !== input.requestDigest) {
    throw new TransitionRequestConflictError(input.membershipRequestId);
  }
  return {
    view: await inspectTransition({
      db: input.db,
      projectId: input.projectId,
      transitionId: existing.transitionId,
      actor: input.requester,
    }),
    reused: true,
  };
}

interface ContentProposalGenerationInput {
  target?: 'content';
  db: AnyDB;
  projectId: string;
  requestId: string;
  requester: ActorRef;
  request: ProposalGenerationRequest;
  resolveModel(): Promise<ContentProposalGenerationModel>;
  inference: {
    runtime: InferenceRuntime;
    runId: string;
    scope: InferenceScope;
  };
  now?: () => Date;
}
export function generateTransitionProposal(
  input: SchemaProposalGenerationInput
): ReturnType<typeof generateSchemaTransitionProposal>;
export function generateTransitionProposal(
  input: ContentProposalGenerationInput
): Promise<{ view: TransitionControlPlaneView; reused: boolean }>;
export async function generateTransitionProposal(
  input: SchemaProposalGenerationInput | ContentProposalGenerationInput
) {
  if (input.target === 'schema') return generateSchemaTransitionProposal(input);
  return generateContentTransitionProposal(input);
}

async function generateContentTransitionProposal(
  input: ContentProposalGenerationInput
): Promise<{ view: TransitionControlPlaneView; reused: boolean }> {
  if (input.requestId.trim().length === 0) throw new TypeError('requestId must be non-empty');
  if (input.request.instruction.trim().length === 0) {
    throw new ProposalGenerationContextError('Generation instruction must be non-empty');
  }
  const requestFacts = generationRequestFacts(input.request);
  const request = canonicalTransitionRequest(requestFacts);
  const membershipRequestId = proposalGenerationMembershipRequestId(
    input.requester,
    input.requestId
  );
  const existing = await existingGeneration({
    db: input.db,
    projectId: input.projectId,
    membershipRequestId,
    requestDigest: request.digest,
    requester: input.requester,
  });
  if (existing !== null) return existing;

  const inFlight = generationFlights(input.db);
  const flightKey = `${input.projectId}\u0000${membershipRequestId}`;
  const active = inFlight.get(flightKey);
  if (active !== undefined) {
    if (active.digest !== request.digest)
      throw new TransitionRequestConflictError(membershipRequestId);
    return active.promise;
  }

  const work = (async () => {
    const retry = await existingGeneration({
      db: input.db,
      projectId: input.projectId,
      membershipRequestId,
      requestDigest: request.digest,
      requester: input.requester,
    });
    if (retry !== null) return retry;

    const expectedRevision = await ensureWorkspaceAuthoringSchema(input.db, {
      projectId: input.projectId,
      workspaceId: input.request.workspaceId,
      expectedRevision: input.request.expectedRevision,
    });
    const workspace = await resolveWorkspaceTransitionContext(input.db, {
      projectId: input.projectId,
      workspaceId: input.request.workspaceId,
      expectedRevision,
    });
    const schemaWorkspace = withGenerationSchema(workspace.workspace);
    const resolvedSchema = await resolveWorkspaceYSchema(
      schemaWorkspace,
      input.db,
      input.projectId
    );
    if (resolvedSchema.canonicalName === null || resolvedSchema.schema === null) {
      throw new WorkspaceTransitionSchemaUnavailableError(
        resolvedSchema.canonicalName,
        resolvedSchema.version
      );
    }
    const yschema = resolvedSchema.schema;
    const schemaLayout = workspaceSemanticSchemaLayout(schemaWorkspace, yschema);
    const sources = await resolveProposalGenerationSources(
      input.db,
      input.projectId,
      input.request.sourceMaterialIds,
      input.request.sourceTurnHashes,
      input.request.sourceComments,
      input.request.sourcePages
    );
    const images = await resolveProposalGenerationImages(
      input.db,
      input.projectId,
      input.request.imageMaterialIds ?? []
    );
    const profile = proposalGenerationProfileResource(input.request.posture);
    const schemaResource = createYSchemaResourceDescriptor(
      `t3x://schemas/${encodeURIComponent(resolvedSchema.canonicalName)}/${encodeURIComponent(
        String(resolvedSchema.version ?? yschema.version ?? 'unversioned')
      )}`,
      yschema
    );
    const instructionResource = textResource(
      `t3x://proposal-generation/instructions/${sha256(input.request.instruction).slice(
        'sha256:'.length
      )}`,
      input.request.instruction
    );
    const promptResource = textResource(
      `t3x://proposal-generation/prompts/v${GENERATION_PROMPT_VERSION}`,
      GENERATION_PROMPT
    );
    const authoring = workspace.workspace.authoringLedger
      ? authoringModelContext(workspace.workspace)
      : undefined;
    const conversationTranscript = input.request.conversationTranscript?.trim() ?? '';
    const conversationResource =
      conversationTranscript.length > 0
        ? textResource(
            `t3x://proposal-generation/conversations/${sha256(conversationTranscript).slice(
              'sha256:'.length
            )}`,
            conversationTranscript
          )
        : null;
    const context: ProposalContextBundleV1 = {
      schema: 't3x.dev/proposal-context-bundle/v1',
      version: 1,
      base: describeProtocolObject(workspace.base),
      yschema: schemaResource,
      sources: sources.map((source) => source.resource),
      memories: [
        ...(authoring ? [authoring.manifest] : []),
        ...(conversationResource ? [conversationResource] : []),
        ...images.map((image) => image.resource),
      ],
      searchResults: [],
      userInstruction: instructionResource,
      prompt: promptResource,
    };

    // Fixed generation cannot retrieve missing state during a tool loop. Fail visibly rather than silently truncate.
    const model = await input.resolveModel();
    if (
      !('write' in model) &&
      JSON.stringify({
        base: workspace.base,
        authoring,
        yschema,
        schemaLayout,
        sources,
        instruction: input.request.instruction,
      }).length > 256_000
    )
      throw new ProposalGenerationContextError(
        'Proposal context exceeds the generation budget; select smaller source excerpts or a smaller Workspace'
      );
    const generation: ProposalGenerationModelInput = {
      profile: profile.profile,
      context,
      base: workspace.base,
      ...(authoring ? { authoring } : {}),
      yschema: { resource: schemaResource, value: yschema },
      schemaLayout,
      sources,
      ...(images.length
        ? {
            images: {
              memoryIndexOffset: context.memories.length - images.length,
              items: images,
            },
          }
        : {}),
      instruction: input.request.instruction,
      prompt: GENERATION_PROMPT,
      ...(conversationTranscript ? { conversationTranscript } : {}),
    };
    const meter: ProposalGenerationMeter = (attemptIndex, invoke) =>
      executeMeteredInference({
        runtime: input.inference.runtime,
        input: {
          runId: input.inference.runId,
          attemptIndex,
          feature: 'transition.proposal-generation',
          requestedModel: input.request.requestedModel ?? model.model,
          scope: input.inference.scope,
        },
        resolvedProvider: model.provider,
        resolvedModel: model.model,
        now: input.now,
        invoke,
      });
    const execution =
      'write' in model
        ? {
            value: await model.write(generation),
            attempt: { generationId: input.inference.runId },
          }
        : 'generateMetered' in model
          ? await model.generateMetered(generation, meter)
          : await meter(0, async (attempt) => {
              const { draft, ...receipt } = await model.generate(generation, attempt);
              return { ...receipt, value: draft };
            });
    const rawDraft = alignGeneratedProposalDraft(execution.value, {
      posture: input.request.posture,
      context,
    });
    let draft: ProposalGenerationDraftV1;
    try {
      draft = authoring
        ? ProposalGenerationModelDraftSchema.parse(rawDraft)
        : parseProposalGenerationDraft(rawDraft);
    } catch (error) {
      throw new ProposalGenerationDraftError(
        error instanceof Error ? error.message : 'Generated Proposal Draft is invalid'
      );
    }
    let requireSemanticEnvelope = false;
    if (authoring) {
      const trial = prepareWorkspaceProposal(draft, {
        authoring,
        sources,
        yschema: { resource: schemaResource, value: yschema },
        schemaLayout,
      });
      if (!trial.ok)
        throw new ProposalGenerationDraftError(
          trial.message,
          trial.issues.map((issue) => ({
            code: 'CHANGE_GROUP_INVALID',
            path: `$.${issue.path.map(String).join('.')}`,
            message: issue.message,
          }))
        );
      if ('noChange' in trial)
        throw new ProposalGenerationNoChangeError(trial.draft.warnings, draft.changes.length > 0);
      draft = trial.draft;
      requireSemanticEnvelope = trial.requireEnvelope;
    } else {
      const changes = changesInSteps(draft.changes, workspace.base.value as NativeYValue);
      draft = { ...draft, changes };
    }
    // The second model sees the full Draft. Reject the entire proposal before persisting
    // it if it widened a focused edit. Structural moves and renames have other destinations.
    if (input.request.onlyPaths) {
      const index = outOfScopeOperation(
        draft.changes.flatMap((change) => change.operations),
        input.request.onlyPaths,
        requireSemanticEnvelope &&
          isRecord(authoring?.current) &&
          !Object.keys(authoring.current).length
          ? schemaLayout
          : undefined
      );
      if (index !== -1)
        throw new ProposalGenerationDraftError(
          'The generated edit exceeded the requested scope. No candidate was saved. Try specifying the fields again.',
          [
            {
              code: 'OUT_OF_SCOPE',
              path: '$.operations[' + index + ']',
              message: 'Only the requested field paths may be changed.',
            },
          ]
        );
    }
    const compiled = compileProposalGenerationDraft({
      draft,
      profile: profile.profile,
      context,
      requestedBy: { kind: input.requester.kind, id: input.requester.id },
      generator: PROPOSAL_GENERATOR_ACTOR,
      provider: model.provider,
      model: model.model,
      run: {
        id: execution.attempt.generationId,
        recordedAt: (input.now?.() ?? new Date()).toISOString(),
      },
      evidenceBindings: verifiedEvidenceBindings(draft, sources),
    });
    if (!compiled.ok) {
      throw new ProposalGenerationDraftError(
        formatGenerationCompileFailure(compiled.issues),
        compiled.issues
      );
    }
    const composed = authoring
      ? buildWorkspaceGeneration({
          workspace: workspace.workspace,
          workspaceRevision: workspace.workspaceRevision,
          actionId: membershipRequestId,
          operations: compiled.operations,
          generation: compiled.preparation,
          proposalDraft: compiled.proposalDraft,
          requireSemanticEnvelope,
        })
      : null;
    const built = composed
      ? {
          ...workspace,
          refName: workspace.targetBranch,
          refHead: workspace.head.head,
          actor: PROPOSAL_GENERATOR_ACTOR,
          ...composed,
        }
      : buildWorkspaceYOpsProposalFromContext(workspace, {
          operations: compiled.operations,
          actor: PROPOSAL_GENERATOR_ACTOR,
          proposalDraft: compiled.proposalDraft,
        });
    let created: Awaited<ReturnType<typeof materializeTransitionProposal>>;
    try {
      created = await materializeTransitionProposal({
        db: input.db,
        projectId: input.projectId,
        workspaceId: built.workspaceId,
        workspaceRevision: built.workspaceRevision,
        refName: built.refName,
        refHead: built.refHead,
        requestKind: 'structured_yops',
        requestFacts,
        preparationFacts: (composed?.preparation ??
          compiled.preparation) as unknown as ProtocolValue,
        requestId: membershipRequestId,
        actor: PROPOSAL_GENERATOR_ACTOR,
        base: built.base,
        result: built.result,
        effect: built.effect,
        proposal: built.proposal,
      });
    } catch (error) {
      if (error instanceof TransitionRequestConflictError) {
        const winner = await existingGeneration({
          db: input.db,
          projectId: input.projectId,
          membershipRequestId,
          requestDigest: request.digest,
          requester: input.requester,
        });
        if (winner !== null) return winner;
      }
      throw error;
    }
    return {
      view: await inspectTransition({
        db: input.db,
        projectId: input.projectId,
        transitionId: created.membership.transitionId,
        actor: input.requester,
      }),
      reused: created.reused,
    };
  })();
  const flight = { digest: request.digest, promise: work };
  inFlight.set(flightKey, flight);
  try {
    return await work;
  } finally {
    if (inFlight.get(flightKey) === flight) inFlight.delete(flightKey);
  }
}
