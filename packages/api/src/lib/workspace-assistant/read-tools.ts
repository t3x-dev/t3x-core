import { nodeHistory, selectedActionView } from '@t3x-dev/application';
import { resolveNativeYOpsPath } from '@t3x-dev/core';
import { type AnyDB, findTurnsByConversation } from '@t3x-dev/storage';
import { z } from 'zod';
import { actionFields, actionsByTurn } from './activity';
import type { AssistantCapabilities } from './contracts';
import type { ToolContext } from './tool-context';

export function bounded(value: unknown, ...fallbacks: unknown[]) {
  for (const result of [value, ...fallbacks])
    if (JSON.stringify(result).length <= 16_000) return result;
  return {
    partial: true,
    reason: 'Result exceeds context budget. Request a smaller node or history page.',
  };
}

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
      'Read the resolved Workspace schema; constraints are not source evidence.',
      z.object({}).strict(),
      async () => {
        return bounded({ ...version, schema: prepared.schema ?? null });
      }
    ),
    readBaseStructure: capability(
      'readBaseStructure',
      'Read a path in the original pinned Base, separately from current Draft.',
      z.object({ path: z.string().max(1000).default('') }).strict(),
      async ({ path }) => {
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
