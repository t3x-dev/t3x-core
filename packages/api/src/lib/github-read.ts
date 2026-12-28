import { createHash } from 'node:crypto';
import { GitHubError, KEY_REFUSED } from './github-error';

/**
 * Reads GitHub. Public repositories need no key. With a person's own key it also sees
 * the private repositories that key covers.
 *
 * Only GitHub's two public hosts, or the one the operator set, are ever contacted, and every path is built here
 * from encoded parts. Without a key GitHub allows 60 API requests an hour for each server
 * address, so answers are kept briefly, and files come from the host that does not count them.
 */
const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 1_500_000;
const CACHE_MS = 5 * 60_000;
const CACHE_ENTRIES = 100;

/**
 * The operator can point at GitHub Enterprise. A key for one GitHub must never reach
 * another, so it is only used when reading and changing are set to the same place.
 */
function reading({ key }: GitHubReader) {
  const custom = process.env.T3X_GITHUB_API_URL?.trim();
  const sameGitHub = Boolean(custom) === Boolean(process.env.T3X_GITHUB_MCP_URL?.trim());
  return {
    api: (custom || API).replace(/\/+$/, ''),
    key: sameGitHub ? key : undefined,
    raw: !custom && !(sameGitHub && key),
  };
}

export interface GitHubReader {
  /** One person's own key. */
  key?: string;
  signal?: AbortSignal;
}

const cache = new Map<string, { expires: number; text: string }>();
export const clearGitHubCache = () => cache.clear();

async function limitedText(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new GitHubError('This is too large to read here.');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// Frees the connection. Nothing needs to wait for it.
function discard(response: Response) {
  response.body?.cancel().catch(() => undefined);
}

function refusal(response: Response, key?: string): GitHubError {
  const { status, headers } = response;
  if (status === 401 && key) return new GitHubError(KEY_REFUSED, { status });
  if (status === 404 || status === 451)
    return new GitHubError(
      key
        ? 'GitHub has nothing at this address that your key can read. Check the name, and that the key covers this repository.'
        : 'GitHub has nothing public at this address. It may not exist, or it may be private. To read private repositories, add a key in Settings, under GitHub.',
      { status }
    );
  if (status === 429 || (status === 403 && headers.get('x-ratelimit-remaining') === '0')) {
    const minutes = Math.ceil(
      (Number(headers.get('x-ratelimit-reset')) * 1000 - Date.now()) / 60_000
    );
    return new GitHubError(
      `${
        key
          ? 'GitHub limits how much one key can read, and yours reached the limit.'
          : 'GitHub limits how much can be read without a key, and this server reached the limit.'
      } ${
        minutes > 0 && minutes <= 60
          ? `Try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
          : 'Try again later.'
      }`,
      { status }
    );
  }
  return new GitHubError('GitHub could not answer this request.', { status });
}

async function read(url: string, { key, signal }: GitHubReader): Promise<string> {
  // What one key can see must never answer somebody else.
  const entry = `${key ? createHash('sha256').update(key).digest('hex') : 'public'} ${url}`;
  const known = cache.get(entry);
  if (known && known.expires > Date.now()) return known.text;
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let target = url;
    for (let hop = 0; ; hop++) {
      const response = await fetch(target, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 't3x',
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
        },
        // A renamed repository redirects. Follow it only within the same public host.
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location && hop < 2) {
        discard(response);
        const next = new URL(location, target);
        if (next.origin !== new URL(url).origin) throw refusal(response, key);
        target = next.href;
        continue;
      }
      if (!response.ok) {
        discard(response);
        throw refusal(response, key);
      }
      const text = await limitedText(response);
      cache.delete(entry);
      cache.set(entry, { expires: Date.now() + CACHE_MS, text });
      for (const oldest of cache.keys()) {
        if (cache.size <= CACHE_ENTRIES) break;
        cache.delete(oldest);
      }
      return text;
    }
  } catch (error) {
    if (error instanceof GitHubError) throw error;
    signal?.throwIfAborted();
    throw new GitHubError('GitHub did not answer. Try again in a moment.');
  }
}

function encodedPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.some((part) => part === '.' || part === '..'))
    throw new GitHubError('Use the full path of the file in its repository.');
  return parts.map(encodeURIComponent).join('/');
}

export interface Repository {
  owner: string;
  repo: string;
}

/** `path` is the part after the repository, already encoded. */
export async function readGitHubApi(
  { owner, repo }: Repository,
  path: string,
  query: Record<string, string | number | undefined> = {},
  reader: GitHubReader = {}
): Promise<unknown> {
  return readJson(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${path}`,
    query,
    reader
  );
}

export async function searchGitHub(
  kind: 'repositories' | 'issues',
  q: string,
  reader: GitHubReader = {}
): Promise<unknown> {
  return readJson(`/search/${kind}`, { q, per_page: 15 }, reader);
}

async function readJson(
  path: string,
  query: Record<string, string | number | undefined>,
  reader: GitHubReader = {}
): Promise<unknown> {
  const { api, key } = reading(reader);
  const url = new URL(`${api}${path}`);
  for (const [name, value] of Object.entries(query))
    if (value !== undefined) url.searchParams.set(name, String(value));
  return JSON.parse(await read(url.href, { ...reader, key }));
}

function asText(text: string): string {
  if (text.includes('\0')) throw new GitHubError('This file is not text.');
  return text;
}

/** A text file, or the names in a folder. */
export async function readGitHubFile(
  repository: Repository,
  path: string,
  ref: string | undefined,
  reader: GitHubReader = {}
): Promise<{ text: string } | { folder: string[] }> {
  const { owner, repo } = repository;
  const file = encodedPath(path);
  // With a key, one API request covers private files and folders alike.
  if (file && reading(reader).raw) {
    const base = `${RAW}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    try {
      const text = await read(`${base}/${encodedPath(ref ?? 'HEAD')}/${file}`, {
        signal: reader.signal,
      });
      return { text: asText(text) };
    } catch (error) {
      // A folder has no raw file. Ask the API before saying that nothing is there.
      if (!(error instanceof GitHubError) || error.status !== 404) throw error;
    }
  }
  const listed = await readGitHubApi(repository, `/contents/${file}`, { ref }, reader);
  if (!Array.isArray(listed)) {
    const found = listed as { encoding?: unknown; content?: unknown } | null;
    if (found?.encoding !== 'base64' || typeof found.content !== 'string')
      throw new GitHubError('This file cannot be read here. It may be too large.');
    return { text: asText(Buffer.from(found.content, 'base64').toString('utf8')) };
  }
  return {
    folder: listed.map((item) => (item?.type === 'dir' ? `${item.path}/` : String(item?.path))),
  };
}
