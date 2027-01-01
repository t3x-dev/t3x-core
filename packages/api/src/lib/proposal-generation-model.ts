import {
  buildTargetedReaskPrompt,
  decodeProposalGenerationOperation,
  decodeProposalGenerationValue,
  generationValueAtPath,
  type LLMPrompt,
  type LLMProvider,
  LLMProviderError,
  mapProviderErrorToExtractionFailure,
  ProposalGenerationDraftStructuredSchema,
  type ProposalGenerationDraftV1,
  ProposalGenerationModelDraftSchema,
  promptImageBlock,
} from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import {
  type ProposalGenerationModel,
  ProposalGenerationProviderError,
  type ProposalGenerationRequest,
  prepareWorkspaceProposal,
} from './proposal-generation';
import {
  evidenceQuotes,
  hasDeterministicSourceSupport,
} from './proposal-generation-posture-provider';
import { readGeneratedEdit } from './proposal-operation-intent';
import { resolveProviderAndModel } from './provider-resolver';
import {
  layoutInPlaces,
  type SemanticSchemaLayout,
  type SemanticSchemaLayoutNode,
  type SemanticSchemaLayoutSlot,
} from './semantic-schema-layout';

const OPENAI_PROPOSAL_OUTPUT = `
For the provider output, include alternatives (use [] when empty) and occurrence in every citation locator.
Give every operation all fields of its word, in this form, with null for a field that you do not need:
{"set":"<place>","to":<value>}
{"add":<value>,"in":"<place>","name":<text or null>,"before":<place or null>,"after":<place or null>}
{"remove":"<place>"}
{"rename":"<place>","to":"<new name>"}
{"move":"<place>","in":<place or null>,"name":<text or null>,"before":<place or null>,"after":<place or null>}
In "to" of set, "add", priorValue, and alternatives, emit scalars directly and encode mappings and arrays as {"valueJson":"<serialized JSON>"}.
Example: {"add":{"valueJson":"{\\"key\\":\\"doc\\",\\"slots\\":{},\\"children\\":[]}"},"in":"/content/trees","name":null,"before":null,"after":null}.
The server decodes the transport values before replay. Apply this encoding to the examples above.
`.trim();

/** True when a set overwrites a whole list or mapping that the Draft already holds. */
function replacesExistingContainer(
  operations: ProposalGenerationDraftV1['changes'][number]['operations'],
  current: Parameters<typeof generationValueAtPath>[0]
): boolean {
  return operations.some((operation) => {
    const edit = readGeneratedEdit(operation);
    if (edit?.word !== 'set') return false;
    const before = generationValueAtPath(current, edit.paths[0]!);
    return before !== null && typeof before === 'object' && Object.keys(before).length > 0;
  });
}

function statedClaimHasExactSupport(
  claim: ProposalGenerationDraftV1['intent'],
  sources: readonly { content: string }[]
): boolean {
  if (claim.mode !== 'stated') return true;
  return claim.evidencePointers.some((pointer) => {
    const source = sources[pointer.sourceIndex];
    const value = pointer.locator.value;
    if (!source || value === null || typeof value !== 'object' || Array.isArray(value))
      return false;
    const quote = (value as { quote?: unknown }).quote;
    return (
      typeof quote === 'string' && source.content.includes(quote) && quote.includes(claim.value)
    );
  });
}

function normalizeGeneratedClaims(
  value: unknown,
  sources: readonly { content: string }[]
): ProposalGenerationDraftV1 {
  const parsed = ProposalGenerationModelDraftSchema.parse(value);
  const normalize = (claim: ProposalGenerationDraftV1['intent']) =>
    claim.mode === 'stated' && !statedClaimHasExactSupport(claim, sources)
      ? { ...claim, mode: 'inferred' as const }
      : claim;
  return { ...parsed, intent: normalize(parsed.intent), rationale: normalize(parsed.rationale) };
}

function decodeStructuredDraft(value: unknown, rejected: Map<string, string>) {
  const draft = ProposalGenerationDraftStructuredSchema.parse(value);
  return {
    ...draft,
    alternatives: draft.alternatives.map(decodeProposalGenerationValue),
    changes: draft.changes.map((change) => ({
      ...change,
      operations: change.operations.map((operation, index) => {
        try {
          return decodeProposalGenerationOperation(operation);
        } catch {
          rejected.set(change.id, `Operation ${index + 1} contains invalid JSON`);
          // Retain a known place for dependency analysis. This group never reaches replay.
          if ('add' in operation)
            return {
              in: operation.in,
              ...(operation.name === null ? {} : { name: operation.name }),
            };
          if ('set' in operation) return { set: operation.set };
          return operation;
        }
      }),
      challenges: change.challenges.map((challenge) => {
        try {
          return { ...challenge, priorValue: decodeProposalGenerationValue(challenge.priorValue) };
        } catch {
          rejected.set(change.id, 'Challenge prior value contains invalid JSON');
          return challenge;
        }
      }),
    })),
  };
}

function explicitCardFields(instruction: string): { title: string; content: string } | null {
  const match = instruction.match(
    /(?:标题|名称)\s*(?:为|是|[:：])\s*(.+?)\s*(?:[,，]\s*|\s+)(?:内容|正文)\s*(?:为|是|[:：])\s*(.+?)\s*[。！!]?\s*$/u
  );
  const title = match?.[1]?.trim().replace(/^["“]|["”]$/g, '');
  const content = match?.[2]?.trim().replace(/^["“]|["”]$/g, '');
  // Only complete an unambiguous two-field request; let the model handle longer prose.
  return title && content && !/[，,；;]/u.test(content) ? { title, content } : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The slot of an appended collection item that should carry explicitly requested card content:
 * an unfilled free-text slot of that item's schema node, preferring required ones.
 */
function explicitContentSlot(
  node: SemanticSchemaLayoutNode,
  slots: Record<string, unknown>,
  titleSlot: string
): SemanticSchemaLayoutSlot | undefined {
  const candidates = node.slots.filter(
    (slot) =>
      slot.key !== titleSlot &&
      !(slot.key in slots) &&
      !slot.enum &&
      (slot.type === undefined || slot.type === 'string' || slot.type === 'array')
  );
  return candidates.find((slot) => slot.required) ?? candidates[0];
}

function completeExplicitCardContent(
  draft: ProposalGenerationDraftV1,
  instruction: string,
  layout: SemanticSchemaLayout
): ProposalGenerationDraftV1 {
  const requested = explicitCardFields(instruction);
  if (
    !requested ||
    JSON.stringify(draft.changes.flatMap((change) => change.operations)).includes(requested.content)
  )
    return draft;
  const collections = new Map(
    layout.nodes.filter((node) => node.repeated).map((node) => [`${node.path}/children`, node])
  );
  return {
    ...draft,
    changes: draft.changes.map((change) => ({
      ...change,
      operations: change.operations.map((operation) => {
        const edit = readGeneratedEdit(operation);
        const collection = edit?.toList ? collections.get(edit.paths[0]!) : undefined;
        const item = edit?.value;
        if (!collection || !isRecord(item) || !isRecord(item.slots)) return operation;
        const slots = item.slots;
        const titleSlot = Object.keys(slots).find((key) => slots[key] === requested.title);
        if (!titleSlot) return operation;
        const contentSlot = explicitContentSlot(collection, slots, titleSlot);
        if (!contentSlot) return operation;
        return {
          ...(operation as object),
          add: {
            ...item,
            slots: {
              ...slots,
              [contentSlot.key]:
                contentSlot.type === 'array' ? [requested.content] : requested.content,
            },
          },
        } as typeof operation;
      }),
    })),
  };
}

export async function defaultProposalGenerationModel(input: {
  db: AnyDB;
  projectId: string;
  request: ProposalGenerationRequest;
  signal?: AbortSignal;
}): Promise<ProposalGenerationModel> {
  const resolved = await resolveProviderAndModel({
    db: input.db,
    projectId: input.projectId,
    requestedProvider: input.request.requestedProvider,
    requestedModel: input.request.requestedModel,
    unavailableMessage: 'No configured Proposal generation provider is available',
  });
  if (!resolved.ok) throw new ProposalGenerationProviderError(resolved.message);
  return createProposalGenerationModel({ ...resolved, signal: input.signal });
}

/** Proposal generation over an already resolved provider: structured draft, trial apply, bounded re-ask. */
export function createProposalGenerationModel(resolved: {
  provider: Partial<LLMProvider>;
  signal?: AbortSignal;
  providerId: string;
  model: string;
}): ProposalGenerationModel {
  const provider = resolved.provider;
  if (!('generateStructured' in provider) || typeof provider.generateStructured !== 'function') {
    throw new ProposalGenerationProviderError(
      `Provider ${resolved.providerId} does not support strict structured generation`
    );
  }
  const usesOpenAIOutput =
    resolved.providerId === 'openai' ||
    ((resolved.providerId === 'openrouter' || resolved.providerId === 't3x-managed') &&
      /^(?:openai\/)?gpt-/i.test(resolved.model));
  const outputSchema = usesOpenAIOutput
    ? ProposalGenerationDraftStructuredSchema
    : ProposalGenerationModelDraftSchema;
  return {
    provider: resolved.providerId,
    model: resolved.model,
    async generate(generation) {
      const images = generation.images;
      const data = JSON.stringify({
        profile: generation.profile,
        context: generation.context,
        base: generation.base,
        ...(generation.authoring ? { authoring: generation.authoring } : {}),
        yschema: generation.yschema.value,
        schemaLayout: layoutInPlaces(generation.schemaLayout),
        sources: generation.sources.map((source, sourceIndex) => ({
          sourceIndex,
          resource: source.resource,
          title: source.title,
          content: source.content,
        })),
        instruction: generation.instruction,
        ...(generation.conversationTranscript
          ? { conversation: generation.conversationTranscript }
          : {}),
      });
      const basePrompt: LLMPrompt = {
        system: usesOpenAIOutput
          ? `${generation.prompt}\n\n${OPENAI_PROPOSAL_OUTPUT}`
          : generation.prompt,
        messages: [
          {
            role: 'user',
            content: images?.items.length
              ? [
                  { type: 'text', text: data },
                  ...images.items.flatMap((image, index) => [
                    {
                      type: 'text',
                      text: `Image memory ${images.memoryIndexOffset + index}: ${image.title ?? image.materialId}`,
                    },
                    promptImageBlock(image.resource.mediaType, image.data),
                  ]),
                ]
              : data,
          },
        ],
      };
      let prompt = basePrompt;
      for (let attempt = 1; ; attempt += 1) {
        try {
          resolved.signal?.throwIfAborted();
          const result = await provider.generateStructured!<unknown>(prompt, outputSchema, {
            model: resolved.model,
            temperature: 0,
            maxTokens: 16_000,
            signal: resolved.signal,
          });
          const rejected = new Map<string, string>();
          const raw = usesOpenAIOutput ? decodeStructuredDraft(result.data, rejected) : result.data;
          let draft = completeExplicitCardContent(
            normalizeGeneratedClaims(raw, generation.sources),
            generation.instruction,
            generation.schemaLayout
          );
          if (generation.authoring) {
            const workspace = { ...generation, authoring: generation.authoring };
            let trial = prepareWorkspaceProposal(draft, workspace, rejected);
            if (trial.ok && !('noChange' in trial)) {
              const unsupported = new Map<string, string>();
              for (const change of trial.draft.changes) {
                if (change.claimedOrigin !== 'source_backed') {
                  if (generation.profile.id === 'source_only')
                    unsupported.set(
                      change.id,
                      'Source-only mode requires verbatim source support.'
                    );
                  // Guided review always blocks this shape. Ask once for the exact edit;
                  // review still judges whatever comes back.
                  else if (
                    attempt === 1 &&
                    generation.profile.id === 'guided' &&
                    replacesExistingContainer(change.operations, workspace.authoring.current)
                  )
                    unsupported.set(
                      change.id,
                      'This replaces an entire existing list or mapping. Address only the fields that change, for example "/slots/containers/[name=web]/image" at its full place, and add new list entries. Use source_backed with an exact quote only for values a source states verbatim. Otherwise keep the change inferred.'
                    );
                  continue;
                }
                const quotes = evidenceQuotes(change.evidencePointers);
                if (
                  !quotes.length ||
                  !hasDeterministicSourceSupport(
                    change.operations,
                    quotes,
                    workspace.authoring.current
                  )
                ) {
                  unsupported.set(
                    change.id,
                    'Some introduced values have no verbatim support in the cited quotes. Cite each value including titles and numbers, and separate independent items. In Guided mode, assign inferred values an explicit basis. In Source only mode, omit unsupported items.'
                  );
                }
              }
              if (unsupported.size) {
                draft = trial.draft;
                const issues = draft.changes.flatMap(({ id }, index) => {
                  const reason = unsupported.get(id);
                  return reason ? [{ path: ['changes', index], message: `${id}: ${reason}` }] : [];
                });
                if (attempt === 1) {
                  throw new LLMProviderError(
                    resolved.providerId,
                    undefined,
                    'Generated change groups do not match their cited sources',
                    'SCHEMA_MISMATCH',
                    { jsonText: JSON.stringify(draft), issues }
                  );
                }
                trial = prepareWorkspaceProposal(draft, workspace, unsupported);
              }
            }
            if (!trial.ok) {
              const diagnostics = trial.issues
                .slice(0, 3)
                .map((issue) => issue.message)
                .join(' · ');
              throw new LLMProviderError(
                resolved.providerId,
                undefined,
                diagnostics ? `${trial.message}: ${diagnostics}` : trial.message,
                'SCHEMA_MISMATCH',
                {
                  jsonText: JSON.stringify(draft),
                  issues: trial.issues,
                }
              );
            }
            draft = trial.draft;
            const requestedContent = explicitCardFields(generation.instruction)?.content;
            if (
              !('noChange' in trial) &&
              requestedContent &&
              !JSON.stringify(trial.operations).includes(requestedContent)
            ) {
              throw new LLMProviderError(
                resolved.providerId,
                undefined,
                'Generated card omitted explicitly requested content',
                'SCHEMA_MISMATCH',
                {
                  jsonText: JSON.stringify(draft),
                  issues: [
                    {
                      path: ['changes', 'operations'],
                      message: `Include the user-supplied card content ${JSON.stringify(requestedContent)} in the schema-valid node, separately from its title.`,
                    },
                  ],
                }
              );
            }
          } else if (rejected.size) {
            throw new LLMProviderError(
              resolved.providerId,
              undefined,
              'Generated change groups could not be decoded',
              'SCHEMA_MISMATCH',
              {
                jsonText: JSON.stringify(raw),
                issues: [...rejected].map(([id, message]) => ({
                  path: ['changes'],
                  message: `${id}: ${message}`,
                })),
              }
            );
          }
          return {
            draft,
            usage: result.usage,
          };
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          const failure = mapProviderErrorToExtractionFailure(resolved.providerId, error);
          // Reuse extraction's bounded, error-specific repair, not publication retries.
          if (failure.retry.strategy !== 'targeted_reask' || attempt >= failure.retry.maxAttempts) {
            throw error;
          }
          prompt = buildTargetedReaskPrompt(basePrompt, failure, {}, 'ProposalGenerationDraft');
        }
      }
    },
  };
}
