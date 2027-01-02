import type {
  AssistantSchemaSettingsInput,
  ReportedChangeSourceInput,
  TransitionProtocolValue,
} from '@t3x-dev/api-client';
import { SCHEMA_RULE_GUIDE } from '@t3x-dev/yschema';
/** t3x_edit — compatibility name for a structured_yops Transition proposal. */

import { proposeTransitionHandler, withTransitionApi } from '../transition/index.js';
import { fail, type ToolDef, type ToolHandler } from '../types.js';

export const editDef: ToolDef = {
  name: 't3x_edit',
  description: [
    'Propose structured YOps, save an immutable current-Draft action, apply one exact Schema action, or explicitly reconcile a Draft after its branch advances.',
    'mode=initialize_draft starts a pinned authoring ledger; legacy edits require an explicit legacy_document snapshot.',
    'Draft mode requires both current revisions and expected_ref_head. Read t3x_query workspace_activity first.',
    'Draft save appends one atomic action; it does not rewrite history, decide, commit or claim verified source evidence.',
    'Default mode=proposal prepares a pending Transition without changing the Draft.',
    'Use verify_transition, decide_transition, and commit_transition to complete the lifecycle.',
  ].join('\n'),
  inputSchema: {
    type: 'object',
    properties: {
      mode: {
        type: 'string',
        enum: [
          'proposal',
          'draft',
          'schema',
          'initialize_draft',
          'sync_preview',
          'sync_adopt',
          'sync_cancel',
          'sync_discard',
          'sync_resolve',
        ],
        description: 'Default proposal preserves the existing pending Transition workflow.',
      },
      expected_revision: {
        type: 'integer',
        minimum: 0,
        description: 'Current composition revision for a Draft save.',
      },
      expected_workspace_revision: {
        type: 'integer',
        minimum: 1,
        description: 'Current persisted Workspace revision.',
      },
      expected_ref_head: {
        type: ['string', 'null'],
        description: 'Pinned Commit digest; null means an empty ref.',
      },
      preparation_digest: {
        type: 'string',
        description: 'Exact digest returned by sync_preview for an explicit sync decision.',
      },
      resolutions: {
        type: 'array',
        items: { type: 'object' },
        description:
          'For sync_resolve, one base, ours, theirs or custom choice for every preview conflict.',
      },
      legacy_document: {
        description:
          'Explicit snapshot of pre-ledger Draft edits. Imported history is marked unknown.',
      },
      schema_settings: {
        type: 'object',
        description:
          'One exact Schema action using the same confirmation and application service as Workspace chat: {action, nodePath, name, definition, required, intent}. action is add, edit, remove, rename or move, then _node, _slot, _relation or _rule. ' +
          SCHEMA_RULE_GUIDE +
          ' A rule uses an empty nodePath. Put its own function in the same definition, as function.',
      },
      project_id: { type: 'string', description: 'Project that owns the Workspace.' },
      workspace_id: { type: 'string', description: 'Existing Repository Workspace.' },
      request_id: { type: 'string', description: 'Proposal idempotency key.' },
      operations: {
        type: 'array',
        items: { type: 'object' },
        description:
          'The steps in order. Each is one of five steps: {"set":place,"to":value}, {"add":value,"in":place,"name"?,"before"?,"after"?}, {"remove":place}, {"rename":place,"to":name}, {"move":place,"in"?,"name"?,"before"?,"after"?}. A place is a JSON Pointer such as /trip/days/[id=3]/city.',
      },
      why: { type: 'string', description: 'Optional concise rationale.' },
      source: {
        type: 'object',
        description:
          'Required for mode=draft: what led to this edit. A person checks it in Review and marks it as verified.',
        properties: {
          quote: {
            type: 'string',
            maxLength: 4000,
            description:
              'The exact words the person wrote in this conversation, or the exact passage from the page or file. Copy it; never paraphrase or invent it.',
          },
          url: {
            type: 'string',
            description:
              'http(s) link to that page, file or conversation. Only a link you were given or opened; leave it out otherwise.',
          },
          file: {
            type: 'object',
            description:
              'The saved project file that holds these words. T3X checks them and refuses the edit when they are not there. Find files with t3x_source_context.',
            properties: {
              material_id: { type: 'string' },
              page: {
                type: 'integer',
                minimum: 1,
                description: 'Page of the PDF, counted from 1. Not the number printed on the page.',
              },
              from_image: {
                type: 'boolean',
                description:
                  'Set true only when the words are inside a picture or chart on that page. T3X then cannot check them, and Reviews say so.',
              },
            },
            required: ['material_id'],
          },
        },
        required: ['quote'],
      },
      if_revision: { type: 'number', description: 'Optional positive Workspace revision.' },
    },
    required: ['project_id', 'workspace_id', 'request_id'],
  },
  annotations: { readOnlyHint: false, idempotentHint: true },
};

export const editHandler: ToolHandler = async (args) => {
  if (args.mode === undefined || args.mode === 'proposal')
    return proposeTransitionHandler({ ...args, kind: 'structured_yops' });
  if (
    args.mode !== 'draft' &&
    args.mode !== 'schema' &&
    args.mode !== 'initialize_draft' &&
    args.mode !== 'sync_preview' &&
    args.mode !== 'sync_adopt' &&
    args.mode !== 'sync_cancel' &&
    args.mode !== 'sync_discard' &&
    args.mode !== 'sync_resolve'
  )
    return fail('Unknown editing mode');
  for (const key of ['project_id', 'workspace_id', 'request_id'])
    if (typeof args[key] !== 'string' || !(args[key] as string).trim())
      return fail(`${key} is required`);
  if (
    !Number.isInteger(args.expected_workspace_revision) ||
    Number(args.expected_workspace_revision) < 1 ||
    (args.expected_ref_head !== null &&
      (typeof args.expected_ref_head !== 'string' ||
        !/^sha256:[a-f0-9]{64}$/.test(args.expected_ref_head)))
  )
    return fail('Current expected_workspace_revision and expected_ref_head are required');
  const common = {
    request_id: args.request_id as string,
    expected_workspace_revision: Number(args.expected_workspace_revision),
    expected_ref_head: args.expected_ref_head as string | null,
  };
  if (args.mode === 'sync_preview')
    return withTransitionApi((client) =>
      client.workspaces.authoring.prepareReconciliation(
        args.project_id as string,
        args.workspace_id as string,
        {
          expected_workspace_revision: common.expected_workspace_revision,
          expected_ref_head: common.expected_ref_head,
        }
      )
    );
  if (
    args.mode === 'sync_adopt' ||
    args.mode === 'sync_cancel' ||
    args.mode === 'sync_discard' ||
    args.mode === 'sync_resolve'
  ) {
    if (
      typeof args.preparation_digest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/.test(args.preparation_digest)
    )
      return fail('Synchronization decision requires preparation_digest from sync_preview');
    if (
      args.mode === 'sync_resolve' &&
      (!Array.isArray(args.resolutions) || !args.resolutions.length)
    )
      return fail('sync_resolve requires one resolution for every preview conflict');
    return withTransitionApi((client) =>
      client.workspaces.authoring.decideReconciliation(
        args.project_id as string,
        args.workspace_id as string,
        {
          ...common,
          preparation_digest: args.preparation_digest as string,
          action:
            args.mode === 'sync_adopt'
              ? 'adopt'
              : args.mode === 'sync_cancel'
                ? 'cancel'
                : args.mode === 'sync_discard'
                  ? 'discard'
                  : 'resolve',
          ...(args.mode === 'sync_resolve'
            ? {
                resolutions: args.resolutions as Array<
                  | { conflict_id: string; choice: 'base' | 'ours' | 'theirs' }
                  | { conflict_id: string; choice: 'custom'; value: TransitionProtocolValue }
                >,
              }
            : {}),
        }
      )
    );
  }
  if (args.mode === 'initialize_draft')
    return withTransitionApi((client) =>
      client.workspaces.authoring.initialize(
        args.project_id as string,
        args.workspace_id as string,
        {
          ...common,
          ...(args.legacy_document === undefined
            ? {}
            : { legacy_document: args.legacy_document as TransitionProtocolValue }),
        }
      )
    );
  if (args.mode === 'schema') {
    if (
      !Number.isInteger(args.expected_revision) ||
      Number(args.expected_revision) < 0 ||
      !args.schema_settings ||
      typeof args.schema_settings !== 'object' ||
      Array.isArray(args.schema_settings)
    )
      return fail('Schema save requires expected_revision and schema_settings');
    return withTransitionApi((client) =>
      client.workspaces.authoring.publishSchema(
        args.project_id as string,
        args.workspace_id as string,
        {
          ...common,
          expected_revision: Number(args.expected_revision),
          settings: args.schema_settings as AssistantSchemaSettingsInput,
        }
      )
    );
  }
  if (
    !Number.isInteger(args.expected_revision) ||
    Number(args.expected_revision) < 0 ||
    !Array.isArray(args.operations)
  )
    return fail('Draft save requires expected_revision and operations');
  const { quote } = (args.source ?? {}) as { quote?: unknown };
  if (typeof quote !== 'string' || !quote.trim())
    return fail(
      'Draft save requires source.quote: the exact words that led to this edit. Copy them from the person’s message, the web page or the file. Add source.url for a page or conversation, or source.file for a saved file.'
    );
  return withTransitionApi((client) =>
    client.workspaces.authoring.publish(args.project_id as string, args.workspace_id as string, {
      ...common,
      expected_revision: Number(args.expected_revision),
      operations: args.operations as TransitionProtocolValue[],
      ...(typeof args.why === 'string' ? { reason: args.why } : {}),
      source: args.source as ReportedChangeSourceInput,
    })
  );
};
