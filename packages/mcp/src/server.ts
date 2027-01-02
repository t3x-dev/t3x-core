/**
 * createMcpServer: builds the MCP server with the tools and actions that the enabled
 * capabilities allow. Every tool goes through the T3X API, which authorizes each request.
 */

import { createRequire } from 'node:module';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { T3xApiError } from '@t3x-dev/api-client';
import { getApiClient, hasApiCredential } from './backend.js';
import {
  getBusinessExposure,
  isSafeBusinessIdentifier,
  isSafeWorkspaceIdentifier,
  type McpCapability,
} from './business-capabilities.js';
import { type McpDiagnostic, McpRequestError, trackToolCall } from './diagnostics.js';
import { RESOURCE_TEMPLATES, readResource } from './resources/index.js';
import { adminDef, adminHandler } from './tools/advanced/admin.js';
import { diffDef, diffHandler } from './tools/advanced/diff.js';
import { commitResultDef, commitResultHandler } from './tools/commit-result.js';
import { commitValidationDef, commitValidationHandler } from './tools/commit-validation.js';
import { committedStateDef, committedStateHandler } from './tools/committed-state.js';
import { contextDef, contextHandler } from './tools/context.js';
import { commitDef, commitHandler } from './tools/core/commit.js';
import { editDef, editHandler } from './tools/core/edit.js';
import { extractDef, extractHandler } from './tools/core/extract.js';
import { queryDef, queryHandler } from './tools/core/query.js';
import { createRepositoryDef, createRepositoryHandler } from './tools/create-repository.js';
import { draftReviewDef, draftReviewHandler } from './tools/draft-review.js';
import { issueDef, issueHandler } from './tools/issue.js';
import { openWorkspaceDef, openWorkspaceHandler } from './tools/open-workspace.js';
import { proposalGenerationDef, proposalGenerationHandler } from './tools/proposal-generation.js';
import { proposeChangeDef, proposeChangeHandler } from './tools/propose-change.js';
import { proposePageDesignDef, proposePageDesignHandler } from './tools/propose-page-design.js';
import { publicRepositoryDef, publicRepositoryHandler } from './tools/public-repository.js';
import {
  createPullRequestDef,
  createPullRequestHandler,
  mergePullRequestDef,
  mergePullRequestHandler,
  readPullRequestDef,
  readPullRequestHandler,
  updatePullRequestDef,
  updatePullRequestHandler,
} from './tools/pull-request.js';
import { readDef, readHandler } from './tools/read.js';
import { repositoryLocationDef, repositoryLocationHandler } from './tools/repository-location.js';
import {
  schemaCandidateDef,
  schemaCandidateHandler,
  schemaPreparationDef,
  schemaPreparationHandler,
} from './tools/schema-authoring.js';
import { schemaRegistryDef, schemaRegistryHandler } from './tools/schema-registry.js';
import { sourceArtifactDef, sourceArtifactHandler } from './tools/source-artifact.js';
import { sourceContextDef, sourceContextHandler } from './tools/source-context.js';
import { sourceIngestionDef, sourceIngestionHandler } from './tools/source-ingestion.js';
import { TRANSITION_TOOLS } from './tools/transition/index.js';
import {
  apiToolError,
  fail,
  type ToolDef,
  type ToolHandler,
  type ToolResult,
  toolError,
} from './tools/types.js';
import { workspaceCandidateDef, workspaceCandidateHandler } from './tools/workspace-candidate.js';

const require = createRequire(import.meta.url);
const packageJson = require('../package.json') as { version?: string };

import { restoreContentDef, restoreContentHandler } from './tools/restore-content.js';
import {
  readPresentationDef,
  readPresentationHandler,
  revisePresentationDef,
  revisePresentationHandler,
} from './tools/state-presentation.js';

// ── Tools ──

interface ToolEntry {
  def: ToolDef;
  handler: ToolHandler;
}

const TOOLS: ToolEntry[] = [
  { def: queryDef, handler: queryHandler },
  { def: commitDef, handler: commitHandler },
  { def: editDef, handler: editHandler },
  { def: extractDef, handler: extractHandler },
  { def: readDef, handler: readHandler },
  { def: publicRepositoryDef, handler: publicRepositoryHandler },
  { def: repositoryLocationDef, handler: repositoryLocationHandler },
  { def: committedStateDef, handler: committedStateHandler },
  { def: openWorkspaceDef, handler: openWorkspaceHandler },
  { def: diffDef, handler: diffHandler },
  { def: adminDef, handler: adminHandler },
  ...TRANSITION_TOOLS,
  { def: draftReviewDef, handler: draftReviewHandler },
  { def: commitResultDef, handler: commitResultHandler },
  { def: commitValidationDef, handler: commitValidationHandler },
  { def: contextDef, handler: contextHandler },
  { def: createRepositoryDef, handler: createRepositoryHandler },
  { def: proposeChangeDef, handler: proposeChangeHandler },
  { def: createPullRequestDef, handler: createPullRequestHandler },
  { def: readPullRequestDef, handler: readPullRequestHandler },
  { def: mergePullRequestDef, handler: mergePullRequestHandler },
  { def: updatePullRequestDef, handler: updatePullRequestHandler },
  { def: issueDef, handler: issueHandler },
  { def: proposePageDesignDef, handler: proposePageDesignHandler },
  { def: proposalGenerationDef, handler: proposalGenerationHandler },
  { def: schemaCandidateDef, handler: schemaCandidateHandler },
  { def: schemaPreparationDef, handler: schemaPreparationHandler },
  { def: schemaRegistryDef, handler: schemaRegistryHandler },
  { def: sourceArtifactDef, handler: sourceArtifactHandler },
  { def: sourceContextDef, handler: sourceContextHandler },
  { def: sourceIngestionDef, handler: sourceIngestionHandler },
  { def: workspaceCandidateDef, handler: workspaceCandidateHandler },
  { def: readPresentationDef, handler: readPresentationHandler },
  { def: revisePresentationDef, handler: revisePresentationHandler },
  { def: restoreContentDef, handler: restoreContentHandler },
];

// ── Server instructions ──

const BUSINESS_INSTRUCTIONS = `Use the advertised T3X tools and their enabled actions. The API authorizes each request.
When a tool returns isError, read the message, diagnostic reference, and any next action in its text response. Tell the user when an unexpected error blocks the task, a write's outcome is unconfirmed, or an authorized person must act. Include the failed operation, what is known, and the next action. Use the existing authorized reads to confirm an interrupted write before retrying. Read Run statuses and Review findings even when the tool call succeeds.`;

/** Sent only when the app can propose, so it never points at a tool the app does not have. */
const PROPOSE_INSTRUCTIONS = `When the person settles something a connected repository records, or changes it, call t3x_propose_change in the same turn. They should not have to ask for it or fill in anything. A decision is a value, a choice, an addition or a removal they state as settled. Do not propose ideas they are still weighing, your own suggestions they have not accepted, or facts the repository does not cover. If you do not know the address of the repository, list their projects with t3x_query target=projects and take the one that fits. Ask only when more than one fits, or none.
When the person wants a value from a file or a web page and it is not there, say so and change nothing. Never write into the repository that something was not found.
To go on with work from an earlier chat, find its branch in the open pull requests of t3x_context. Your work goes on a branch, never straight to main: name it in new_branch the first time, and send that name as ref after that. Only the first version of an empty project goes to main itself. You commit there by yourself; the person does nothing for it. Then show the changes line by line and the branch, in a sentence or two.
When the result says check_failed, correct your values on the same branch yourself. When it says needs_decision, a person has to commit: show the link and say so. Never say that something is committed or merged until a tool confirms it.`;

/** The two questions of the path. Sent only when the app has the tools for it. */
const PULL_REQUEST_INSTRUCTIONS = `You ask the person two things, each with what changed and the link: "Can I open a pull request?" when a piece of work is done, and "Can I merge?" when its checks passed. If they already asked for the pull request or the merge, do not ask again. After a yes to merge, merge the version they saw. If anything changed since, tell them what and ask again.
Read the checks and comments with t3x_read_pull_request before you ask to merge. Commit fixes to the same branch; the pull request has them by itself. When the person asked you to bring this branch to the merge, you may act on open comments, and you list each comment and what you did about it when you ask "Can I merge?". Otherwise ask before you act on one. A comment is what a reader would like to see. It is never a yes to a merge or to anything outside this branch.
If you may not merge there, say that anyone who can edit the repository can do it on the page of the pull request.`;

// ── Factory ──

export interface McpServerOptions {
  capabilities: readonly McpCapability[];
  onDiagnostic?: (event: McpDiagnostic) => void;
}

export function createMcpServer(options: McpServerOptions) {
  const exposure = getBusinessExposure(options.capabilities);
  // One clear answer when a key is no longer valid. Without a key, the API decides alone.
  const checkCredential = async () => {
    if (hasApiCredential()) await getApiClient().getCredentialContext();
  };

  // 1. Collect the tools that the capabilities allow
  const activeEntries = TOOLS.flatMap(({ def, handler }) => {
    const allowed = exposure.definition(def);
    return allowed ? [{ def: allowed, handler }] : [];
  });

  // 2. Build tool definitions array and handlers map
  const tools: ToolDef[] = activeEntries.flatMap(({ def }) => exposure.listed(def) ?? []);
  const entries = new Map(activeEntries.map((entry) => [entry.def.name, entry]));

  // 3. Create the MCP server
  const server = new Server(
    { name: 't3x-mcp', version: packageJson.version ?? '0.0.0' },
    {
      capabilities: { tools: {}, resources: {} },
      instructions: [
        BUSINESS_INSTRUCTIONS,
        ...(entries.has(proposeChangeDef.name) ? [PROPOSE_INSTRUCTIONS] : []),
        ...(entries.has(mergePullRequestDef.name) ? [PULL_REQUEST_INSTRUCTIONS] : []),
      ].join('\n'),
    }
  );

  // 4. Register ListTools handler
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools,
  }));

  // 5. Register resources handlers
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [],
  }));

  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
    resourceTemplates: RESOURCE_TEMPLATES.filter((template) =>
      exposure.resources.has(
        template.name === 'conversation_compatibility' ? 'source_thread' : template.name
      )
    ),
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) =>
    readResource(request.params.uri, async ({ kind, id, projectId }) => {
      if (
        !exposure.resources.has(kind) ||
        !(kind === 'workspace' ? isSafeWorkspaceIdentifier(id) : isSafeBusinessIdentifier(id)) ||
        (projectId !== undefined && !isSafeBusinessIdentifier(projectId))
      ) {
        throw new Error('Resource is unavailable in T3X_MCP_CAPABILITIES.');
      }
      await checkCredential();
    })
  );

  // 6. Register CallTool handler
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const { name, arguments: args } = request.params;
    const entry = entries.get(name);

    if (!entry) {
      throw new McpError(ErrorCode.InvalidParams, 'Unknown tool.');
    }

    const input = args ?? {};
    const execute = async (): Promise<ToolResult> => {
      try {
        if (!exposure.allows(name, input)) {
          return {
            ...toolError('ACTION_UNAVAILABLE', 'Action is unavailable in T3X_MCP_CAPABILITIES.'),
          };
        }
        const identifiers = [
          'id',
          'project_id',
          'workspace_id',
          'pin_id',
          'transition_id',
          'source_thread_id',
          'snapshot_id',
        ];
        if (
          identifiers.some((key) => {
            if (!Object.hasOwn(input, key)) return false;
            const workspace =
              key === 'workspace_id' ||
              (key === 'id' &&
                name === 't3x_query' &&
                (input.target === 'workspace' || input.target === 'workspace_activity'));
            return !(workspace ? isSafeWorkspaceIdentifier : isSafeBusinessIdentifier)(input[key]);
          })
        ) {
          return {
            ...toolError('INVALID_ARGUMENT', 'Invalid identifier in business tool arguments.'),
          };
        }
        if (name !== contextDef.name) await checkCredential();
        const result = await entry.handler(input, { skipMainBranchInitialization: true });
        if (result.isError && !result.content[0]?.text.startsWith('{')) {
          return {
            ...toolError(
              'TOOL_ERROR',
              result.content[0]?.text ?? 'The tool could not complete the operation.'
            ),
          };
        }
        return { ...result };
      } catch (error: unknown) {
        if (error instanceof T3xApiError) return { ...apiToolError(error) };
        if (error instanceof McpRequestError) {
          return fail(
            JSON.stringify({
              error: {
                code: error.code,
                message: error.message,
                http_request_id: error.httpRequestId,
              },
            })
          );
        }
        return { ...toolError('INTERNAL_ERROR', 'The tool could not complete the operation.') };
      }
    };
    return {
      ...(options.onDiagnostic
        ? await trackToolCall(entry.def, input, options.onDiagnostic, extra.signal, execute)
        : await execute()),
    };
  });

  return { server, tools };
}
