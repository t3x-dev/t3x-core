import { type DraftDocument, nodeHistory, selectedActionView } from '@t3x-dev/application';
import { type AnyDB, findTurnsByConversation } from '@t3x-dev/storage';
import { z } from 'zod';
import { actionFields, actionsByTurn } from './activity';
import type { AssistantCapabilities } from './contracts';
import { RESULT_CHARS, readPart, searchDocument } from './document-parts';
import type { ToolContext } from './tool-context';

export function bounded(value: unknown, ...fallbacks: unknown[]) {
  for (const result of [value, ...fallbacks])
    if (JSON.stringify(result).length <= RESULT_CHARS) return result;
  return {
    partial: true,
    reason: 'Result exceeds context budget. Request a smaller node or history page.',
  };
}

const partInput = z
  .object({
    path: z.string().max(1000).default(''),
    from: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe('Leave at 0. Only send the nextFrom of an earlier result to read on.'),
  })
  .strict();
const LARGE_PARTS =
  'A part that is too large returns an outline with paths to open next, or a stretch of a long text, and nextFrom when there is more.';

export function createReadTools(
  db: AnyDB,
  { capability, prepared, history, focus, version }: ToolContext
): AssistantCapabilities {
  return {
    readConversationHistory: capability(
      'readConversationHistory',
      'Read earlier original turns from this pinned source thread and their published actionIds for readAction. Assistant text is context only, never evidence. Use an empty cursor first, then only a returned nextCursor.',
      z.object({ cursor: z.string().max(2000).default('') }).strict(),
      async ({ cursor }) => {
        if (!prepared.input.conversationId) return { turns: [], nextCursor: null };
        const page = await findTurnsByConversation(db, {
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
      `Read the resolved Workspace schema, or the part of its definition at a path. ${LARGE_PARTS} Constraints are not source evidence.`,
      partInput,
      async ({ path, from }) => {
        if (!prepared.schema) return { ...version, schema: null };
        const { value, ...schema } = prepared.schema;
        // The definition comes from JSON, so it is a document like any other.
        const definition = JSON.parse(JSON.stringify(value)) as DraftDocument;
        if (path === '' && from === 0) {
          const whole = { ...version, schema: prepared.schema };
          if (JSON.stringify(whole).length <= RESULT_CHARS) return whole;
        }
        return {
          ...version,
          schema: { canonicalName: schema.canonicalName, version: schema.version },
          definition: readPart(definition, path, from),
        };
      }
    ),
    readBaseStructure: capability(
      'readBaseStructure',
      `Read a path in the original pinned Base, separately from current Draft. ${LARGE_PARTS}`,
      partInput,
      async ({ path, from }) => ({
        ...version,
        baseDigest: prepared.basis.baseDigest,
        ...readPart(prepared.ledger.base, path, from),
      })
    ),
    readStructure: capability(
      'readStructure',
      `Read an exact path in the pinned current Draft. Empty path returns its root. ${LARGE_PARTS} Reading a parent does not change currentTarget. Values are state, not source evidence.`,
      partInput,
      async ({ path, from }) => {
        const part = {
          ...version,
          ...readPart(prepared.current, path, from),
          ...(focus ? { currentTarget: { path: focus.path, state: focus.state } } : {}),
        };
        const rootKeys =
          prepared.current && typeof prepared.current === 'object'
            ? Object.keys(prepared.current).slice(0, 100)
            : [];
        return bounded({ ...part, rootKeys }, part);
      }
    ),
    searchStructure: capability(
      'searchStructure',
      'Find words in the names and values of the pinned current Draft. Returns the exact path and nearby text of each match. Use it first when a large Draft is not shown in full, then readStructure for the part that matters.',
      z.object({ query: z.string().trim().min(1).max(200), from: partInput.shape.from }).strict(),
      async ({ query, from }) =>
        bounded({ ...version, ...searchDocument(prepared.current, query, from) })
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
}
