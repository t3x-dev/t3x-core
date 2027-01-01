import type { ResourceKind } from './resources/index.js';
import type { ToolDef } from './tools/types.js';

type OperationGate = {
  parameter: 'action' | 'mode' | 'outcome' | 'target';
  values: readonly string[];
  defaultValue?: string;
};

type ExposureRule = {
  tools?: readonly string[];
  operations?: Readonly<Record<string, OperationGate>>;
  resources?: readonly ResourceKind[];
};

const GROUPS = {
  context: { tools: ['t3x_context'] },
  repositories: {
    tools: ['t3x_resolve_repository', 't3x_public'],
    operations: {
      t3x_query: {
        parameter: 'target',
        values: ['project', 'projects', 'branches', 'pull_requests', 'issue', 'issues'],
      },
    },
    resources: ['project'],
  },
  'repositories:write': {
    operations: { t3x_admin: { parameter: 'action', values: ['create_project', 'create_branch'] } },
  },
  'repositories:create': {
    operations: { t3x_admin: { parameter: 'action', values: ['create_project'] } },
  },
  'branches:create': {
    operations: { t3x_admin: { parameter: 'action', values: ['create_branch'] } },
  },
  state: {
    tools: ['t3x_read', 't3x_committed_state', 't3x_diff', 't3x_read_state_presentation'],
    operations: { t3x_query: { parameter: 'target', values: ['commit', 'commits'] } },
    resources: ['commit'],
  },
  workspace: {
    operations: {
      t3x_query: { parameter: 'target', values: ['workspace', 'workspaces', 'workspace_activity'] },
    },
    resources: ['workspace'],
  },
  'workspace:write': {
    tools: ['t3x_open_workspace'],
    operations: {
      t3x_edit: {
        parameter: 'mode',
        values: [
          'draft',
          'initialize_draft',
          'sync_preview',
          'sync_adopt',
          'sync_cancel',
          'sync_discard',
          'sync_resolve',
        ],
      },
    },
  },
  'workspace:candidates:write': { tools: ['t3x_publish_candidate'] },
  schemas: {
    tools: ['t3x_schema_registry', 't3x_schema_preparation'],
    operations: { t3x_schema_candidate: { parameter: 'action', values: ['read', 'preview'] } },
  },
  'schemas:candidates:write': {
    operations: { t3x_schema_candidate: { parameter: 'action', values: ['save'] } },
  },
  'schemas:write': {
    operations: { t3x_edit: { parameter: 'mode', values: ['schema'] } },
  },
  sources: {
    tools: ['t3x_source_context', 't3x_source_artifact'],
    operations: {
      t3x_query: {
        parameter: 'target',
        values: [
          'source_thread',
          'source_threads',
          'source_evidence',
          'conversation',
          'conversations',
          'pin',
          'pins',
        ],
      },
    },
    resources: ['source_thread'],
  },
  'sources:write': {
    tools: ['t3x_extract'],
    operations: { t3x_admin: { parameter: 'action', values: ['create_pin', 'delete_pin'] } },
  },
  'sources:ingest': { tools: ['t3x_ingest_source'] },
  'sources:generate': { tools: ['t3x_generate_proposal'] },
  runs: { operations: { t3x_commit_validation: { parameter: 'action', values: ['read'] } } },
  'runs:trigger': {
    operations: { t3x_commit_validation: { parameter: 'action', values: ['run'] } },
  },
  'state:presentation:revise': { tools: ['t3x_revise_state_presentation'] },
  'pages:propose': { tools: ['t3x_propose_page_design'] },
  'state:restore': { tools: ['t3x_restore_content'] },
  transitions: {
    tools: ['inspect_transition', 't3x_commit_result'],
    operations: { t3x_draft_review: { parameter: 'action', values: ['read'] } },
    resources: ['transition'],
  },
  'transitions:prepare': {
    tools: ['propose_transition'],
    operations: {
      t3x_draft_review: { parameter: 'action', values: ['prepare'] },
      t3x_edit: { parameter: 'mode', values: ['proposal'], defaultValue: 'proposal' },
    },
  },
  'transitions:verify': { tools: ['verify_transition'] },
  'transitions:attach': { tools: ['attach_statement'] },
  'decision:accept': {
    operations: { decide_transition: { parameter: 'outcome', values: ['accepted'] } },
  },
  'decision:override': {
    operations: { decide_transition: { parameter: 'outcome', values: ['overridden'] } },
  },
  commit: { tools: ['commit_transition', 't3x_commit'] },
} as const satisfies Record<string, ExposureRule>;

export type McpCapability = keyof typeof GROUPS | 'read-only';

export function parseMcpCapabilities(value: string): McpCapability[] {
  const entries = value.split(',').map((entry) => entry.trim());
  return entries.map((entry) => {
    if (entry === 'read-only' || Object.hasOwn(GROUPS, entry)) return entry as McpCapability;
    throw new Error(`Unsupported T3X_MCP_CAPABILITIES value: ${entry || '(empty)'}.`);
  });
}

/**
 * Single steps of what one clear tool does now: t3x_propose_change saves, checks and commits, t3x_read
 * reads and compares, t3x_create_repository creates. An app that has those does not see these, because
 * one way is easier to choose correctly. They still answer, for a chat or a script that knows them.
 */
const SINGLE_STEPS = new Set([
  'propose_transition',
  'inspect_transition',
  'verify_transition',
  'attach_statement',
  'decide_transition',
  'commit_transition',
  't3x_commit',
  't3x_commit_result',
  't3x_commit_validation',
  't3x_draft_review',
  't3x_extract',
  't3x_generate_proposal',
  't3x_publish_candidate',
  't3x_source_artifact',
  't3x_restore_content',
  't3x_committed_state',
  't3x_diff',
  't3x_admin',
]);

/** Said before the enabled values of a tool with several actions. */
const PURPOSE: Record<string, string> = {
  t3x_query:
    'List projects, branches, pull requests, issues and commits, or open one of them by its id.',
  t3x_edit:
    'Settle an open Workspace Draft: bring it up to date with its branch (sync), or choose its Schema (schema). To change values, use t3x_propose_change.',
  t3x_schema_candidate:
    'Write a new version of the Schema as a proposal in a Workspace. A person adopts it there.',
};

export function getBusinessExposure(capabilities: readonly McpCapability[]) {
  const enabled = new Set(
    capabilities.flatMap((capability) =>
      capability === 'read-only' ? (['context', 'repositories', 'state'] as const) : [capability]
    )
  );
  const rules: ExposureRule[] = [...enabled].map((name) => GROUPS[name]);
  const tools = new Set(rules.flatMap((rule) => rule.tools ?? []));
  const resources = new Set(rules.flatMap((rule) => rule.resources ?? []));
  const operations = new Map<string, OperationGate>();
  for (const rule of rules) {
    for (const [name, gate] of Object.entries(rule.operations ?? {})) {
      const current = operations.get(name);
      operations.set(name, {
        parameter: gate.parameter,
        values: [...new Set([...(current?.values ?? []), ...gate.values])],
        defaultValue: current?.defaultValue ?? gate.defaultValue,
      });
    }
  }

  // One call that writes a Draft and freezes its Review needs both permissions.
  if (enabled.has('workspace:write') && enabled.has('transitions:prepare'))
    tools.add('t3x_propose_change');

  // The path from a branch to main is one piece: an app that can commit can also start a
  // repository, write an issue, and open, read, change and merge a pull request. Whether it may
  // merge is up to the owner of each repository.
  if (enabled.has('commit') && enabled.has('decision:accept'))
    for (const name of [
      't3x_create_pull_request',
      't3x_read_pull_request',
      't3x_merge_pull_request',
      't3x_update_pull_request',
      't3x_issue',
      't3x_create_repository',
    ])
      tools.add(name);

  const shorter = tools.has('t3x_propose_change') && tools.has('t3x_merge_pull_request');

  return {
    resources,
    /** What the app is shown. Every definition also works when it is called by name. */
    listed(def: ToolDef): ToolDef | undefined {
      if (!shorter) return def;
      if (SINGLE_STEPS.has(def.name)) return undefined;
      if (def.name !== 't3x_edit') return def;
      const mode = operations
        .get(def.name)
        ?.values.filter((value) => value === 'schema' || value.startsWith('sync_'));
      if (!mode?.length) return undefined;
      const { inputSchema } = def;
      return {
        ...def,
        description: `${PURPOSE[def.name]} Enabled mode values: ${mode.join(', ')}.`,
        inputSchema: {
          ...inputSchema,
          properties: { ...inputSchema.properties, mode: { type: 'string', enum: mode } },
          required: [...new Set([...(inputSchema.required ?? []), 'mode'])],
        },
      };
    },
    definition(def: ToolDef): ToolDef | undefined {
      if (tools.has(def.name)) return def;
      const gate = operations.get(def.name);
      if (!gate) return undefined;
      return {
        ...def,
        description: [
          ...(PURPOSE[def.name] ? [PURPOSE[def.name]] : []),
          `Enabled ${gate.parameter} values: ${gate.values.join(', ')}.`,
        ].join(' '),
        inputSchema: {
          ...def.inputSchema,
          properties: {
            ...def.inputSchema.properties,
            [gate.parameter]: { type: 'string', enum: [...gate.values] },
          },
          required:
            gate.defaultValue === undefined
              ? [...new Set([...(def.inputSchema.required ?? []), gate.parameter])]
              : def.inputSchema.required,
        },
        ...(def.name === 't3x_draft_review' && gate.values.length === 1 && gate.values[0] === 'read'
          ? { annotations: { readOnlyHint: true } }
          : {}),
      };
    },
    allows(name: string, args: Record<string, unknown>): boolean {
      if (tools.has(name)) return true;
      const gate = operations.get(name);
      if (!gate) return false;
      const value = args[gate.parameter] === undefined ? gate.defaultValue : args[gate.parameter];
      return typeof value === 'string' && gate.values.includes(value);
    },
  };
}

export function isSafeBusinessIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    value !== '.' &&
    value !== '..' &&
    !/[\s\p{Cc}/\\?#%]/u.test(value)
  );
}

export function isSafeWorkspaceIdentifier(value: unknown): value is string {
  if (isSafeBusinessIdentifier(value)) return true;
  const prefix = 'workspace_branch:';
  if (typeof value !== 'string' || !value.startsWith(prefix)) return false;
  const branch = value.slice(prefix.length);
  try {
    return branch.length > 0 && encodeURIComponent(decodeURIComponent(branch)) === branch;
  } catch {
    return false;
  }
}
