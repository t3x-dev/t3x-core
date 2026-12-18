import {
  AssistantSchemaSettingsProposalInputSchema,
  WorkspaceClarificationSchema,
} from '@t3x-dev/api-client';
import {
  type DraftActionActor,
  type DraftYOp,
  nodeHistory,
  selectedActionView,
} from '@t3x-dev/application';
import { type LLMProvider, resolveNativeYOpsPath } from '@t3x-dev/core';
import { type AnyDB, findTurnsByConversation } from '@t3x-dev/storage';
import { z } from 'zod';
import {
  type ContentProposalGenerationModel,
  generateTransitionProposal,
  ProposalGenerationDraftError,
  ProposalGenerationNoChangeError,
} from '../proposal-generation';
import { defaultProposalGenerationModel } from '../proposal-generation-model';
import { publishWorkspaceAuthoringAction } from '../workspace-authoring';
import {
  actionFields,
  actionsByTurn,
  restoresSupersededValue,
  selectedField,
  selectedScalarPath,
} from './activity';
import { assertAssistantContextCurrent } from './context';
import type { AssistantInference, PreparedAssistantContext } from './contracts';
import { presentation, presentationIntent } from './presentation';
import type { createAssistantSchemaSettingsService } from './schema-settings';
import type { AssistantToolName } from './tool-policy';

export interface AssistantCapability {
  definition: Parameters<NonNullable<LLMProvider['generateWithTools']>>[1][number];
  execute(input: unknown, operationId: string): Promise<unknown>;
}
export type AssistantCapabilities = Record<string, AssistantCapability>;
function capability<T extends z.ZodType>(
  name: AssistantToolName,
  description: string,
  schema: T,
  execute: (input: z.infer<T>, operationId: string) => Promise<unknown>
): AssistantCapability {
  return {
    definition: { name, description, input_schema: z.toJSONSchema(schema) },
    execute: async (input, operationId) => execute(schema.parse(input), operationId),
  };
}
function bounded(value: unknown, ...fallbacks: unknown[]) {
  for (const result of [value, ...fallbacks])
    if (JSON.stringify(result).length <= 16_000) return result;
  return {
    partial: true,
    reason: 'Result exceeds context budget. Request a smaller node or history page.',
  };
}
/** Capabilities contain business calls; provider tool definitions are only their adapter. */
export interface AssistantCapabilityInput {
  db: AnyDB;
  prepared: PreparedAssistantContext;
  actor: DraftActionActor;
  inference: AssistantInference;
  authorize: (capability: 'read' | 'propose') => Promise<void>;
  exactEdit?: { operations: DraftYOp[]; reason?: string };
  schemaSettings?: ReturnType<typeof createAssistantSchemaSettingsService>;
  confirmedSettingsId?: string;
  proposal?: {
    posture: 'source_only' | 'guided' | 'recommend';
    requestedProvider?: string;
    requestedModel?: string;
    resolveModel?: () => Promise<ContentProposalGenerationModel>;
  };
}
export function createAssistantCapabilities(
  input: AssistantCapabilityInput
): AssistantCapabilities {
  const { prepared } = input;
  const history = new Map(prepared.recentFields);
  const focus = selectedField(prepared);
  const guard = () =>
    assertAssistantContextCurrent(input.db, prepared, () => input.authorize('read'));
  const version = {
    workspaceRevision: prepared.workspaceRevision,
    compositionRevision: prepared.compositionRevision,
    manifestDigest: prepared.manifestDigest,
  };
  const capabilities: AssistantCapabilities = {
    askClarification: capability(
      'askClarification',
      'Stop for one decision that blocks the edit. Give grounded options or [] for free text. Only include deferLabel if allowed. No confirmation for routine choices, new items or postponed facts. Call alone.',
      WorkspaceClarificationSchema,
      async (question) => {
        await guard();
        return { status: 'awaiting_answer', question };
      }
    ),
    readConversationHistory: capability(
      'readConversationHistory',
      'Read earlier original turns from this pinned source thread and their published actionIds for readAction. Assistant text is context only, never evidence. Use an empty cursor first, then only a returned nextCursor.',
      z.object({ cursor: z.string().max(2000).default('') }).strict(),
      async ({ cursor }) => {
        await guard();
        if (!prepared.input.conversationId) return { turns: [], nextCursor: null };
        const page = await findTurnsByConversation(input.db, {
          conversationId: prepared.input.conversationId,
          cursor,
          order: 'desc',
          limit: 5,
        });
        const actions = actionsByTurn(
          prepared,
          page.items.map((turn) => turn.turnHash)
        );
        return bounded({
          ...version,
          turns: page.items.map((turn) => ({
            hash: turn.turnHash,
            role: turn.role,
            content: turn.content,
            ...(turn.role === 'user' ? { actionIds: actions.get(turn.turnHash) ?? [] } : {}),
            evidenceEligible: turn.role === 'user',
          })),
          nextCursor: page.next_cursor,
        });
      }
    ),
    readSchema: capability(
      'readSchema',
      'Read the resolved Workspace schema; constraints are not source evidence.',
      z.object({}).strict(),
      async () => {
        await guard();
        return bounded({ ...version, schema: prepared.schema ?? null });
      }
    ),
    readBaseStructure: capability(
      'readBaseStructure',
      'Read a path in the original pinned Base, separately from current Draft.',
      z.object({ path: z.string().max(1000).default('') }).strict(),
      async ({ path }) => {
        await guard();
        return bounded({
          ...version,
          baseDigest: prepared.basis.baseDigest,
          path,
          value:
            path === '' ? prepared.ledger.base : resolveNativeYOpsPath(prepared.ledger.base, path),
        });
      }
    ),
    readStructure: capability(
      'readStructure',
      'Read an exact path in the pinned current Draft. Empty path returns its root. Reading a parent does not change currentTarget. Values are state, not source evidence.',
      z.object({ path: z.string().max(1000).default('') }).strict(),
      async ({ path }) => {
        await guard();
        const value =
          path === '' ? prepared.current : resolveNativeYOpsPath(prepared.current, path);
        return bounded({
          ...version,
          path,
          value,
          ...(focus ? { currentTarget: { path: focus.path, state: focus.state } } : {}),
          rootKeys:
            prepared.current && typeof prepared.current === 'object'
              ? Object.keys(prepared.current).slice(0, 100)
              : [],
        });
      }
    ),
    readAction: capability(
      'readAction',
      'Compare a published action with the current Draft. fields reports before, after and current for each operation path; missing values are absent. changedSince flags later differences. Optionally request one path.',
      z
        .object({
          actionId: z.string().min(1).max(200),
          path: z.string().min(1).max(1000).optional(),
        })
        .strict(),
      async ({ actionId, path }) => {
        await guard();
        const action = selectedActionView(prepared.ledger, actionId);
        if (!action) throw new TypeError('Unknown action');
        const fields = history.get(actionId) ?? actionFields(prepared, action.action);
        history.set(actionId, fields);
        const details = {
          ...version,
          action: {
            actionId: action.action.actionId,
            actor: action.action.actor,
            channel: action.action.channel,
            publishedAt: action.action.publishedAt,
            beforeRevision: action.action.beforeRevision,
            afterRevision: action.action.afterRevision,
            reason: action.action.reason,
          },
          fields: path ? fields.filter((field) => field.path === path) : fields,
        };
        if (path) return bounded(details);
        return bounded(
          { ...details, cards: action.cards },
          { ...details, partial: true, omitted: ['cards'] },
          {
            ...version,
            action: details.action,
            partial: true,
            paths: fields.map((field) => field.path),
            retrieve: 'readAction with path',
          }
        );
      }
    ),
    readNodeHistory: capability(
      'readNodeHistory',
      'Read a page of immutable node history and the separately labelled current value. Deleted nodes are not writable.',
      z
        .object({
          nodeId: z.string().min(1).max(1000),
          beforeSequence: z.number().int().positive().optional(),
          limit: z.number().int().min(1).max(10).default(5),
        })
        .strict(),
      async ({ nodeId, beforeSequence, limit }) => {
        await guard();
        const history = nodeHistory(prepared.ledger, nodeId, prepared.input.selectedActionId);
        const entries = history.entries
          .filter((entry) => beforeSequence === undefined || entry.sequence < beforeSequence)
          .slice(0, limit);
        return bounded({
          ...version,
          ...history,
          entries,
          nextBeforeSequence: entries.length === limit ? entries.at(-1)!.sequence : null,
        });
      }
    ),
    searchSources: capability(
      'searchSources',
      'Search only authorized selected original documents. Returns exact excerpts and source versions, never model-generated evidence.',
      z.object({ query: z.string().min(1).max(200) }).strict(),
      async ({ query }) => {
        await guard();
        return {
          ...version,
          scope: 'selected_documents',
          matches: prepared.sources
            .flatMap((source) => {
              const index = source.content.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
              if (index < 0) return [];
              const start = Math.max(0, index - 160),
                end = Math.min(source.content.length, index + query.length + 500);
              return [
                {
                  materialId: source.materialId,
                  resource: source.resource,
                  start,
                  end,
                  quote: source.content.slice(start, end),
                },
              ];
            })
            .slice(0, 8),
        };
      }
    ),
  };
  const rich = prepared.input.richMessages;
  if (rich) {
    capabilities.presentWorkspace = capability(
      'presentWorkspace',
      'Offer one grounded summary or side tool. Use preview for a short value or comparison, tool for deeper work. Never use to edit or confirm. Call alone after any reads.',
      presentationIntent,
      async (intent) => {
        await guard();
        return presentation(prepared, intent);
      }
    );
  }
  if (input.proposal) {
    const proposal = input.proposal;
    if (input.schemaSettings && !rich) {
      capabilities.showSchemaChangeCard = capability(
        'showSchemaChangeCard',
        'Show Schema confirmation cards in the Workspace timeline for an addition, edit, removal, rename or move. Call alone, after a separate readSchema step. Supply an entire requested Node subtree in one call; the server splits additions into independently confirmed Node and Slot cards. nodePath is the semantic parent path; name identifies the target. For a Node, definition uses {required, repeated, slots: {field: {type}}, requiredSlots: [field], children: {child: {slots: {field: {type}}}}}. Nested Nodes use children, never nodes; requiredSlots belongs to the Node, not a Slot. For a Slot use definition: {type, description, ...constraints} and top-level required. For edit supply only changed attributes in definition; omitted attributes remain unchanged. Set unsetAttributes to explicitly remove optional constraints. Rename uses newName; moving a Node/Slot uses targetNodePath and optionally newName. Removals use an empty definition. Also supports adding/editing/removing relation types and rules. Only stage cards and stop; no generation, Schema binding, content edit or Commit before human confirmation.',
        AssistantSchemaSettingsProposalInputSchema,
        async (settings, operationId) => {
          await input.authorize('propose');
          await guard();
          if (input.confirmedSettingsId)
            throw new TypeError('Use the confirmed settings instead of opening another card.');
          return {
            status: 'awaiting_confirmation',
            settings: await input.schemaSettings!.show(
              settings,
              operationId,
              prepared.turns?.find(
                (turn) => turn.hash === prepared.input.userTurnHash && turn.role === 'user'
              )?.content ??
                prepared.turns
                  ?.slice()
                  .reverse()
                  .find((turn) => turn.role === 'user')?.content
            ),
          };
        }
      );
    }
    // A focused field is the default for underspecified calls. A new instruction
    // can still name different targets. Never infer a whole subtree as a field.
    const selectedPath = selectedScalarPath(focus);
    const paths = z.array(z.string().min(1).max(1000)).min(1).max(32);
    capabilities.requestProposal = capability(
      'requestProposal',
      rich
        ? 'Prepare one content candidate for a user to inspect and explicitly apply. Use exact onlyPaths for fields. Call alone. This cannot save or commit.'
        : 'Request one edit to the current Draft. Call alone. Use exact onlyPaths for fields. Place new items in the fitting existing collection. Compose normally applies a valid content candidate to Draft separately. Set previewOnly only when the user wants to see it first. Schema requires confirmedSettingsId. This tool does not confirm publication or Commit.',
      z
        .object({
          instruction: z
            .string()
            .trim()
            .min(1)
            .max(5000)
            .describe(
              'Restate the edit in the user’s language. Include only settled values. Identify deferred decisions and unsupported details as exclusions, never field values.'
            ),
          target: (rich ? z.literal('content') : z.enum(['content', 'schema'])).default('content'),
          confirmedSettingsId: z.string().max(200).optional(),
          previewOnly: z
            .boolean()
            .default(false)
            .describe(
              rich
                ? 'This surface always previews the candidate before applying.'
                : 'Default false for an edit request. True only when the user wants to see the changes before applying them. Re-evaluate on every turn.'
            ),
          onlyPaths: (selectedPath ? paths.default([selectedPath]) : paths.optional()).describe(
            'Exact YOps operation paths for a focused edit. Append targets the collection children path, never a future item. Defaults to the selected scalar. Change targets only on request. Omit preserved fields.'
          ),
        })
        .strict(),
      async ({ instruction, target, confirmedSettingsId, previewOnly, onlyPaths }, operationId) => {
        await input.authorize('propose');
        await guard();
        if (target === 'schema') {
          if (
            !input.schemaSettings ||
            !confirmedSettingsId ||
            confirmedSettingsId !== input.confirmedSettingsId
          )
            throw new TypeError('Schema edits require the settings confirmed for this request.');
          return input.schemaSettings.propose(confirmedSettingsId);
        }
        if (input.confirmedSettingsId)
          throw new TypeError(
            'This confirmation authorizes a Schema candidate, not a content edit.'
          );
        const blocked = (message: string) => ({
          kind: 'content',
          status: 'blocked',
          operationId,
          message,
          ...version,
        });
        if (focus?.state === 'unavailable' && (!onlyPaths || onlyPaths.includes(focus.path)))
          return blocked(
            'The selected field is unavailable. Select the current field or specify another target.'
          );
        const request = {
          workspaceId: prepared.input.workspaceId,
          expectedRevision: prepared.workspaceRevision,
          posture: proposal.posture,
          // Generation also sees the original user turn. Keep its limits in
          // force even if the assistant paraphrased a pending decision as a value.
          instruction: [
            'Respect the original user turn over the proposed wording below. Leave deferred facts absent, even when required at Review. Do not write a placeholder, deadline or guess for a pending decision. Omit unsupported details unless the user approved a different destination.',
            ...(onlyPaths
              ? ['Only modify these exact operation paths: ' + JSON.stringify(onlyPaths)]
              : []),
            instruction,
          ].join('\n'),
          onlyPaths,
          requestedProvider: proposal.requestedProvider,
          requestedModel: proposal.requestedModel,
          // "Generate a proposal from this message" authorizes the current user turn.
          // Earlier chat remains readable context, but must not silently become mutation evidence.
          sourceTurnHashes: prepared.input.userTurnHash ? [prepared.input.userTurnHash] : [],
          sourceMaterialIds: prepared.sources.flatMap((source) =>
            source.materialId ? [source.materialId] : []
          ),
          imageMaterialIds: prepared.images.map((image) => image.materialId),
        };
        const userTurn = prepared.turns.find(
          (turn) => turn.role === 'user' && turn.hash === prepared.input.userTurnHash
        );
        const needsConfirmation =
          rich ||
          previewOnly === true ||
          /先(?:给我)?(?:看看|看一下|预览|确认)|(?:先别|暂不|不要)(?:直接)?(?:写入|应用|修改|改动)|\b(?:preview\s+only|show me first|don't apply)\b/iu.test(
            userTurn?.content ?? ''
          );
        const generated = await generateTransitionProposal({
          db: input.db,
          projectId: prepared.input.projectId,
          requestId: operationId,
          requester: input.actor,
          request,
          resolveModel:
            proposal.resolveModel ??
            (() =>
              defaultProposalGenerationModel({
                db: input.db,
                projectId: prepared.input.projectId,
                request,
              })),
          inference: {
            ...input.inference,
            runId: `${input.inference.runId}:proposal:${operationId}`,
          },
        }).catch((error) => {
          if (
            error instanceof ProposalGenerationDraftError &&
            error.issues.some((issue) => issue.code === 'OUT_OF_SCOPE')
          )
            return error;
          if (!(error instanceof ProposalGenerationNoChangeError)) throw error;
          return error;
        });
        if (generated instanceof ProposalGenerationDraftError) return blocked(generated.message);
        if (generated instanceof ProposalGenerationNoChangeError)
          return {
            kind: 'content',
            status: 'no_change',
            message: generated.message,
            warnings: generated.warnings,
            operationId,
            ...version,
          };
        const { groups = [] } = generated.view.generation ?? {};
        const warnings = [...(generated.view.generation?.warnings ?? [])];
        const rollback = restoresSupersededValue(history.values(), groups);
        if (rollback)
          warnings.push(
            'This would overwrite a later edit. Review the candidate before applying it to the Draft.'
          );
        // An append path identifies only the collection. The continuation needs
        // the actual proposed item to distinguish written and omitted details.
        const edits = groups.flatMap((group) => group.operations);
        return {
          kind: 'content',
          status: 'candidate',
          operationId,
          transitionId: generated.view.transitionId,
          paths: groups.flatMap((group) => group.paths).slice(0, 16),
          ...(JSON.stringify(edits).length <= 4_000
            ? { generatedEdits: edits }
            : { partial: true }),
          ...(needsConfirmation || rollback ? { previewOnly: true } : {}),
          reused: generated.reused,
          ...(warnings?.length ? { warnings } : {}),
          ...version,
        };
      }
    );
  }
  if (input.exactEdit) {
    const exact = structuredClone(input.exactEdit);
    capabilities.applyUserEdit = capability(
      'applyUserEdit',
      'Apply only the exact current-state edit already supplied and authorized by the user. You cannot change its operations or assert evidence.',
      z.object({}).strict(),
      async (_args, operationId) => {
        await input.authorize('propose');
        await guard();
        const saved = await publishWorkspaceAuthoringAction(input.db, {
          projectId: prepared.input.projectId,
          workspaceId: prepared.input.workspaceId,
          actionId: operationId,
          actor: input.actor,
          channel: 'manual',
          operations: exact.operations,
          reason: exact.reason,
          expectedRevision: prepared.compositionRevision,
          expectedWorkspaceRevision: prepared.workspaceRevision,
          expectedRefHead: prepared.basis.refHead,
        });
        return {
          status: saved.value.kind === 'no_change' ? 'no_change' : 'published',
          operationId,
          actionId: operationId,
          workspaceRevision: saved.draft.revision,
          compositionRevision: saved.value.ledger.compositionRevision,
          affectedNodeIds:
            selectedActionView(saved.value.ledger, operationId)?.cards.map((card) => card.nodeId) ??
            [],
        };
      }
    );
  }
  return capabilities;
}
