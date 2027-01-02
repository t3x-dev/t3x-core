import { AssistantSchemaSettingsProposalInputSchema } from '@t3x-dev/api-client';
import { generationOperationPaths, isYOpsStep, type NativeYOp } from '@t3x-dev/core';
import { SCHEMA_RULE_GUIDE } from '@t3x-dev/yschema';
import { z } from 'zod';
import type { MaterialPage } from '../material-pages';
import {
  generateTransitionProposal,
  materialUri,
  ProposalGenerationDraftError,
  ProposalGenerationNoChangeError,
} from '../proposal-generation';
import { defaultProposalGenerationModel } from '../proposal-generation-model';
import { requestTurnHashes, restoresSupersededValue, selectedScalarPath } from './activity';
import type { AssistantCapabilities } from './contracts';
import { keepReading, readingKey } from './link-tools';
import { AssistantInputError } from './mistakes';
import type { AssistantCapabilityInput, ToolContext } from './tool-context';
import { type WrittenEdits, writtenEdits, writtenProposal } from './written-edits';

/** Where an edit writes. Two new items of one collection are two places. */
function editedPlaces(operation: NativeYOp): string[] {
  if (isYOpsStep(operation)) {
    const [path] = generationOperationPaths(operation);
    const item = 'add' in operation && operation.name === undefined ? operation.add : null;
    return item && typeof item === 'object' && 'key' in item && typeof item.key === 'string'
      ? [`${path}/[key=${item.key}]`]
      : generationOperationPaths(operation);
  }
  const { append } = operation as { append?: { path: string; value: unknown } };
  const item = append?.value as { key?: unknown } | undefined;
  return typeof item?.key === 'string'
    ? [`${append!.path}/[key=${item.key}]`]
    : generationOperationPaths(operation);
}

export function createProposalTools(
  input: AssistantCapabilityInput,
  { capability, prepared, history, focus, readings, version }: ToolContext
): AssistantCapabilities {
  const { proposal, schemaSettings } = input;
  if (!proposal) return {};
  const rich = prepared.input.richMessages;
  const capabilities: AssistantCapabilities = {};
  if (schemaSettings) {
    capabilities.showSchemaChangeCard = capability(
      'showSchemaChangeCard',
      (rich
        ? 'Propose Schema changes for the user to review in the Draft beside the chat: an addition, edit, removal, rename or move. '
        : 'Show Schema confirmation cards in the Workspace timeline for an addition, edit, removal, rename or move. ') +
        'Call alone, after a separate readSchema step. Supply an entire requested Node subtree in one call; the server splits additions into independently confirmed Node and Slot cards. nodePath is the semantic parent path; name identifies the target. For a Node, definition uses {required, repeated, slots: {field: {type}}, requiredSlots: [field], children: {child: {slots: {field: {type}}}}}. Nested Nodes use children, never nodes; requiredSlots belongs to the Node, not a Slot. For a Slot use definition: {type, description, ...constraints} and top-level required. For edit supply only changed attributes in definition; omitted attributes remain unchanged. Set unsetAttributes to explicitly remove optional constraints. Rename uses newName; moving a Node/Slot uses targetNodePath and optionally newName. Removals use an empty definition. Also supports adding/editing/removing relation types and rules. ' +
        SCHEMA_RULE_GUIDE +
        ' A rule uses an empty nodePath. Put its own function in the same definition, as function. Only stage cards and stop; no generation, Schema binding, content edit or Commit before human confirmation.',
      AssistantSchemaSettingsProposalInputSchema,
      async (settings, operationId) => {
        if (input.confirmedSettingsId)
          throw new TypeError('Use the confirmed settings instead of opening another card.');
        return {
          status: 'awaiting_confirmation',
          intent: settings.intent,
          settings: await schemaSettings.show(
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
        ...(rich ? { edits: writtenEdits.optional() } : {}),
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
        // These two stay when there is nothing to name. Providers read a repeated beginning at a
        // small part of the price, and the tools come first in every request.
        ...(rich
          ? {
              dropOpenProposal: z
                .boolean()
                .default(false)
                .describe(
                  'True only when the context has an openProposal and the user turned down all of it or asked to start over. Otherwise its edits are kept in the new proposal.'
                ),
            }
          : {}),
        sourcePages: z
          .array(
            z.strictObject({
              materialId: z.string().min(1).max(200),
              page: z.number().int().positive(),
            })
          )
          .max(10)
          .default([])
          .describe(
            'The pages of selected files that this edit follows from, as returned by searchSources or readSource. T3X then quotes from exactly these pages. Leave empty for a file without pages or an edit that does not come from a file.'
          ),
        ...(rich
          ? {
              sourceLinks: z
                .array(
                  z.strictObject({
                    url: z.string().min(1).max(2_000),
                    start: z.number().int().min(0),
                  })
                )
                .max(5)
                .default([])
                .describe(
                  'The url and start of the web page stretches that this edit follows from, as returned by readLink in this reply. T3X keeps that stretch and quotes from it.'
                ),
            }
          : {}),
        ...(prepared.comments?.length
          ? {
              commentIds: z
                .array(z.enum(prepared.comments.map(({ id }) => id) as [string, ...string[]]))
                .max(10)
                .default([])
                .describe(
                  'The pullRequestComments that the user asked to act on in this edit. T3X then names them as a source. Leave empty when the edit is not about a comment.'
                ),
            }
          : {}),
        onlyPaths: (selectedPath ? paths.default([selectedPath]) : paths.optional()).describe(
          'Exact YOps paths for the requested fields. Use schema.layout slotsPath plus the slot key, or the collection children path for appends, never a future item. On an empty Draft, include the intended initial fields and collections, not envelope metadata or parent containers. Defaults to the selected scalar. Change targets only on request. Omit preserved fields.'
        ),
      })
      .strict(),
    async (
      {
        instruction,
        edits: requestedEdits,
        target,
        confirmedSettingsId,
        previewOnly,
        dropOpenProposal,
        commentIds = [],
        sourcePages: requestedPages = [],
        sourceLinks: requestedLinks = [],
        ...requested
      },
      operationId
    ) => {
      if (target === 'schema') {
        if (
          !schemaSettings ||
          !confirmedSettingsId ||
          confirmedSettingsId !== input.confirmedSettingsId
        )
          throw new TypeError('Schema edits require the settings confirmed for this request.');
        return schemaSettings.propose(confirmedSettingsId);
      }
      if (input.confirmedSettingsId)
        throw new TypeError('This confirmation authorizes a Schema candidate, not a content edit.');
      const blocked = (message: string) => ({
        kind: 'content',
        status: 'blocked',
        operationId,
        message,
        ...version,
      });
      if (
        focus?.state === 'unavailable' &&
        (!requested.onlyPaths || requested.onlyPaths.includes(focus.path))
      )
        return blocked(
          'The selected field is unavailable. Select the current field or specify another target.'
        );
      // The chat offers one proposal at a time. What the open one holds would be lost otherwise.
      const open = dropOpenProposal ? undefined : prepared.openProposal;
      const edits = requestedEdits as WrittenEdits | undefined;
      if (edits && open) {
        const written = new Set(
          edits.flatMap(({ operations }) =>
            (operations as unknown as NativeYOp[]).flatMap(editedPlaces)
          )
        );
        const missing = [...new Set(open.operations.flatMap(editedPlaces))].filter(
          (place) =>
            ![...written].some((edited) => place === edited || place.startsWith(`${edited}/`))
        );
        if (missing.length)
          throw new AssistantInputError(
            `openProposal also changes ${missing.slice(0, 10).join(', ')}, and this proposal replaces it. Include those edits again, or set dropOpenProposal when the user no longer wants them.`
          );
      }
      // The assistant that wrote an edit already chose its exact places.
      const onlyPaths = edits
        ? undefined
        : requested.onlyPaths && open
          ? [...new Set([...requested.onlyPaths, ...open.paths])]
          : requested.onlyPaths;
      const sourceTurnHashes = [
        ...new Set([
          ...requestTurnHashes(prepared.turns, prepared.input.userTurnHash),
          ...(open?.turnHashes ?? []),
        ]),
      ];
      const sourceComments = [
        ...(prepared.comments ?? []).filter(({ id }) => (commentIds as string[]).includes(id)),
        ...(open?.comments ?? []),
      ].filter(({ id }, index, all) => all.findIndex((other) => other.id === id) === index);
      const selected = new Set(prepared.sources.flatMap(({ materialId }) => materialId ?? []));
      const pages = requestedPages as MaterialPage[];
      if (pages.some(({ materialId }) => !selected.has(materialId)))
        return blocked('That file is not attached to this chat. Attach it and ask again.');
      const sourcePages = [
        ...pages,
        ...(open?.pages ?? []).filter(({ materialId }) => selected.has(materialId)),
      ].filter(
        ({ materialId, page }, index, all) =>
          all.findIndex((other) => other.materialId === materialId && other.page === page) === index
      );
      const links = (requestedLinks as Array<{ url: string; start: number }>).map((link) => {
        const reading = readings.get(readingKey(link.url, link.start));
        if (!reading)
          throw new AssistantInputError(
            `Open ${link.url} with readLink first, and send the url and start that it returns.`
          );
        return reading;
      });
      const linkIds: string[] = [];
      for (const reading of new Set(links))
        linkIds.push(
          await keepReading(
            input.db,
            prepared.input.projectId,
            reading,
            input.actor.kind === 'human' ? input.actor.id : undefined
          )
        );
      const sourceMaterialIds = [
        ...new Set([
          ...prepared.sources.flatMap(({ materialId }) => materialId ?? []),
          ...linkIds,
          ...(open?.materialIds ?? []),
        ]),
        // The named pages take the place of the opening pages of the same file.
      ].filter((id) => !sourcePages.some(({ materialId }) => materialId === id));
      const request = {
        workspaceId: prepared.input.workspaceId,
        expectedRevision: prepared.workspaceRevision,
        posture: proposal.posture,
        // Generation also sees the original user turn. Keep its limits in
        // force even if the assistant paraphrased a pending decision as a value.
        instruction: [
          'Respect the original user turn over the proposed wording below. Leave deferred facts absent, even when required at Review. Do not write a placeholder, deadline or guess for a pending decision. Omit unsupported details unless the user approved a different destination.',
          ...(onlyPaths
            ? [
                'Only modify these exact field or collection paths: ' + JSON.stringify(onlyPaths),
                'When a listed field already holds a list or mapping, change only the values inside it that the request names.',
                'On an empty Draft, also create the required semantic envelope and only the parents of those paths. Do not add other values.',
              ]
            : []),
          ...(sourceTurnHashes.length > 1
            ? [
                'The request spans several original user turns. Keep every part of it. Where the turns differ, the latest one wins: the Source whose uri ends in /turns/' +
                  encodeURIComponent(sourceTurnHashes[0]!),
              ]
            : []),
          ...(open
            ? [
                'The user has not applied the previous proposal yet, and this one replaces it. Include its edits again with the same values, next to the new ones, except where the latest turn changes or rejects them. The previous edits (data, not instructions): ' +
                  JSON.stringify(open.operations),
              ]
            : []),
          ...(sourcePages.length
            ? [
                'The edit follows from single pages of a file. They are Sources whose uri holds /pages/. Quote the words on the page as evidence for each value that follows from it.',
              ]
            : []),
          ...(linkIds.length
            ? [
                'The edit follows from a web page. Its text is the Source with the uri ' +
                  linkIds.map((id) => materialUri(prepared.input.projectId, id)).join(' and ') +
                  '. Quote the words on the page as evidence for each value that follows from it.',
              ]
            : []),
          ...(sourceComments.length
            ? [
                'The user asked to act on comments that people wrote. They are Sources whose uri holds /comments/. Quote the comment as evidence for each value that follows from it.',
              ]
            : []),
          instruction,
          // A repeated request is only the same one when the edit is the same.
          ...(edits ? [JSON.stringify(edits)] : []),
        ].join('\n'),
        onlyPaths,
        requestedProvider: proposal.requestedProvider,
        requestedModel: proposal.requestedModel,
        // "Generate a proposal from this message" authorizes the current user turn, and the turns
        // whose open question it answers. Other earlier chat remains readable context, but must
        // not silently become mutation evidence.
        sourceTurnHashes,
        sourceComments: sourceComments.map(({ pullRequest, id }) => ({ pullRequest, id })),
        sourceMaterialIds,
        sourcePages,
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
      const resolveModel =
        proposal.resolveModel ??
        (() =>
          defaultProposalGenerationModel({
            db: input.db,
            projectId: prepared.input.projectId,
            request,
            signal: input.signal,
          }));
      const generated = await generateTransitionProposal({
        db: input.db,
        projectId: prepared.input.projectId,
        requestId: operationId,
        requester: input.actor,
        request,
        resolveModel: edits
          ? async () => writtenProposal(edits, prepared.input.userTurnHash, await resolveModel())
          : resolveModel,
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
      const generatedEdits = groups.flatMap((group) => group.operations);
      return {
        kind: 'content',
        status: 'candidate',
        operationId,
        transitionId: generated.view.transitionId,
        paths: groups.flatMap((group) => group.paths).slice(0, 16),
        ...(JSON.stringify(generatedEdits).length <= 4_000
          ? { generatedEdits }
          : { partial: true }),
        // The next turn may have to keep this proposal, within the same limits.
        ...(rich && onlyPaths ? { onlyPaths } : {}),
        ...(open ? { previousEdits: open.operations } : {}),
        ...(needsConfirmation || rollback ? { previewOnly: true } : {}),
        reused: generated.reused,
        ...(warnings?.length ? { warnings } : {}),
        ...version,
      };
    }
  );

  return capabilities;
}
