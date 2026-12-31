import { getApiClient } from '../backend.js';

export type ResourceKind = 'project' | 'commit' | 'transition' | 'workspace' | 'source_thread';

interface ParsedResourceUri {
  kind: ResourceKind;
  id: string;
  projectId?: string;
}

export const RESOURCE_TEMPLATES = [
  {
    name: 'project',
    uriTemplate: 't3x://projects/{project_id}',
    description: 'Read a project by project_id.',
    mimeType: 'application/json',
  },
  {
    name: 'commit',
    uriTemplate: 't3x://projects/{project_id}/commits/{commit_digest}',
    description: 'Read a verified CommitV2 by project membership and digest.',
    mimeType: 'application/json',
  },
  {
    name: 'transition',
    uriTemplate: 't3x://projects/{project_id}/transitions/{transition_id}',
    description: 'Read a project-scoped Transition review view through authenticated API access.',
    mimeType: 'application/json',
  },
  {
    name: 'workspace',
    uriTemplate: 't3x://projects/{project_id}/workspaces/{workspace_id}',
    description: 'Read a persisted Repository Review Workspace through authenticated API access.',
    mimeType: 'application/json',
  },
  {
    name: 'source_thread',
    uriTemplate: 't3x://source-threads/{source_thread_id}',
    description: 'Read durable source-thread metadata by source_thread_id.',
    mimeType: 'application/json',
  },
  {
    name: 'conversation_compatibility',
    uriTemplate: 't3x://conversations/{conversation_id}',
    description: 'Compatibility alias for a source-thread resource.',
    mimeType: 'application/json',
  },
] as const;

function parseResourceUri(uri: string): ParsedResourceUri {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error(`Invalid resource URI: ${uri}`);
  }

  if (parsed.protocol !== 't3x:') {
    throw new Error(`Unsupported resource scheme: ${parsed.protocol}`);
  }

  const resourceType = parsed.hostname;
  const path = parsed.pathname.replace(/^\/+/, '');
  const id = decodeURIComponent(path);
  if (!id) {
    throw new Error(`Resource URI is missing an identifier: ${uri}`);
  }

  switch (resourceType) {
    case 'projects': {
      const segments = path.split('/').map(decodeURIComponent);
      if (segments.length === 3 && segments[1] === 'commits') {
        return { kind: 'commit', projectId: segments[0], id: segments[2] };
      }
      if (segments.length === 3 && segments[1] === 'transitions') {
        return { kind: 'transition', projectId: segments[0], id: segments[2] };
      }
      if (segments.length === 3 && segments[1] === 'workspaces') {
        return { kind: 'workspace', projectId: segments[0], id: segments[2] };
      }
      return { kind: 'project', id };
    }
    case 'source-threads':
    case 'conversations':
      return { kind: 'source_thread', id };
    default:
      throw new Error(`Unsupported resource URI: ${uri}`);
  }
}

function jsonTextContent(uri: string, data: unknown) {
  return {
    contents: [
      {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export async function readResource(
  uri: string,
  authorize?: (parsed: ParsedResourceUri) => Promise<unknown>
) {
  const parsed = parseResourceUri(uri);
  await authorize?.(parsed);

  const client = getApiClient();
  switch (parsed.kind) {
    case 'project':
      return jsonTextContent(uri, {
        kind: 'project',
        ...(await client.getProject(parsed.id)),
      });
    case 'commit':
      if (!parsed.projectId) throw new Error(`Commit resource is missing project scope: ${uri}`);
      return jsonTextContent(uri, {
        kind: 'commit',
        ...(await client.getCommit(parsed.projectId, parsed.id)),
      });
    case 'transition':
      if (!parsed.projectId)
        throw new Error(`Transition resource is missing project scope: ${uri}`);
      return jsonTextContent(uri, {
        kind: 'transition',
        ...(await client.inspectTransition(parsed.projectId, parsed.id)),
      });
    case 'workspace':
      if (!parsed.projectId) throw new Error(`Workspace resource is missing project scope: ${uri}`);
      return jsonTextContent(uri, {
        kind: 'workspace',
        ...(await client.workspaces.get(parsed.projectId, parsed.id)),
      });
    case 'source_thread':
      return jsonTextContent(uri, {
        kind: 'source_thread',
        ...(await client.sourceThreads.get(parsed.id)),
      });
    default: {
      const exhaustiveCheck: never = parsed.kind;
      throw new Error(`Unhandled resource kind: ${String(exhaustiveCheck)}`);
    }
  }
}
