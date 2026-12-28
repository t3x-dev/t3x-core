import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { GitHubError, KEY_REFUSED } from './github-error';

const DEFAULT_ENDPOINT = 'https://api.githubcopilot.com/mcp/';
const TIMEOUT_MS = 30_000;

export interface GitHubResult {
  text: string;
  /** Exact contents when the tool returned a text file. */
  file?: string;
}
export type GitHubCall = (tool: string, args: Record<string, unknown>) => Promise<GitHubResult>;

/** The operator can point at a GitHub Enterprise server. No request or model can. */
function endpoint() {
  return new URL(process.env.T3X_GITHUB_MCP_URL?.trim() || DEFAULT_ENDPOINT);
}

function describe(error: unknown, certain: boolean): GitHubError {
  if (error instanceof GitHubError) return error;
  const status = error instanceof StreamableHTTPError ? error.code : undefined;
  if (status === 401) return new GitHubError(KEY_REFUSED);
  if (status === 403) return new GitHubError('The GitHub key does not have permission for this.');
  if (status === 429) return new GitHubError('GitHub is limiting requests. Try again later.');
  return new GitHubError('GitHub did not answer. Try again in a moment.', { certain });
}

function resultOf(content: unknown): GitHubResult {
  const texts: string[] = [];
  let file: string | undefined;
  for (const part of Array.isArray(content) ? content : []) {
    if (part?.type === 'text' && typeof part.text === 'string') texts.push(part.text);
    // File contents arrive as an embedded resource. Binary files have no text.
    if (part?.type === 'resource' && typeof part.resource?.text === 'string')
      file = part.resource.text;
  }
  return { text: texts.join('\n'), ...(file === undefined ? {} : { file }) };
}

/** Opens one connection as this person, limited by GitHub's server to the named tools. */
export async function withGitHub<T>(
  { token, tools, signal }: { token: string; tools: readonly string[]; signal?: AbortSignal },
  run: (call: GitHubCall) => Promise<T>
): Promise<T> {
  const client = new Client({ name: 't3x', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(endpoint(), {
    requestInit: {
      headers: { Authorization: `Bearer ${token}`, 'X-MCP-Tools': tools.join(',') },
    },
  });
  try {
    try {
      await client.connect(transport, { timeout: TIMEOUT_MS, signal });
    } catch (error) {
      signal?.throwIfAborted();
      // No tool has been called yet, so nothing can have changed.
      throw describe(error, true);
    }
    return await run(async (tool, args) => {
      if (!tools.includes(tool)) throw new TypeError(`GitHub tool ${tool} is not allowed`);
      let result: Awaited<ReturnType<typeof client.callTool>>;
      try {
        result = await client.callTool({ name: tool, arguments: args }, undefined, {
          timeout: TIMEOUT_MS,
          signal,
        });
      } catch (error) {
        throw describe(error, false);
      }
      const answer = resultOf(result.content);
      if (result.isError)
        throw new GitHubError(
          `GitHub refused this: ${answer.text.slice(0, 500) || 'no reason given'}`
        );
      return answer;
    });
  } finally {
    await client.close().catch(() => undefined);
  }
}

/** Confirms that a token works and says whose it is. */
export async function readGitHubLogin(token: string): Promise<string> {
  const { text } = await withGitHub({ token, tools: ['get_me'] }, (call) => call('get_me', {}));
  let login: unknown;
  try {
    login = JSON.parse(text).login;
  } catch {}
  if (typeof login !== 'string' || !login)
    throw new GitHubError('GitHub did not say whose key this is.');
  return login;
}
