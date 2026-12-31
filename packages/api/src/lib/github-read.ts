/** A GitHub problem to tell the person about. Messages never include a raw error. */
export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = 'GitHubError';
  }
}

/**
 * Reads public GitHub, without an account.
 *
 * Only GitHub's two public hosts, or the one the operator set, are ever contacted, and every path is
 * built here from encoded parts. GitHub allows 60 API requests an hour for each server address, so
 * answers are kept briefly, and files come from the host that does not count them.
 */
const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 1_500_000;
const CACHE_MS = 5 * 60_000;
const CACHE_ENTRIES = 100;

/** The operator can point at GitHub Enterprise. */
const customApi = () => process.env.T3X_GITHUB_API_URL?.trim().replace(/\/+$/, '');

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

function refusal({ status, headers }: Response): GitHubError {
  if (status === 404 || status === 451)
    return new GitHubError(
      'GitHub has nothing public at this address. It may not exist, or it may be private.',
      status
    );
  if (status === 429 || (status === 403 && headers.get('x-ratelimit-remaining') === '0')) {
    const minutes = Math.ceil(
      (Number(headers.get('x-ratelimit-reset')) * 1000 - Date.now()) / 60_000
    );
    return new GitHubError(
      `GitHub limits how much can be read without an account, and this server reached the limit. ${
        minutes > 0 && minutes <= 60
          ? `Try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
          : 'Try again later.'
      }`,
      status
    );
  }
  return new GitHubError('GitHub could not answer this request.', status);
}

async function read(url: string, signal?: AbortSignal): Promise<string> {
  const known = cache.get(url);
  if (known && known.expires > Date.now()) return known.text;
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let target = url;
    for (let hop = 0; ; hop++) {
      const response = await fetch(target, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 't3x',
        },
        // A renamed repository redirects. Follow it only within the same public host.
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location && hop < 2) {
        discard(response);
        const next = new URL(location, target);
        if (next.origin !== new URL(url).origin) throw refusal(response);
        target = next.href;
        continue;
      }
      if (!response.ok) {
        discard(response);
        throw refusal(response);
      }
      const text = await limitedText(response);
      cache.delete(url);
      cache.set(url, { expires: Date.now() + CACHE_MS, text });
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
  signal?: AbortSignal
): Promise<unknown> {
  return readJson(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${path}`,
    query,
    signal
  );
}

export async function searchGitHub(
  kind: 'repositories' | 'issues',
  q: string,
  signal?: AbortSignal
): Promise<unknown> {
  return readJson(`/search/${kind}`, { q, per_page: 15 }, signal);
}

async function readJson(
  path: string,
  query: Record<string, string | number | undefined>,
  signal?: AbortSignal
): Promise<unknown> {
  const url = new URL(`${customApi() || API}${path}`);
  for (const [name, value] of Object.entries(query))
    if (value !== undefined) url.searchParams.set(name, String(value));
  return JSON.parse(await read(url.href, signal));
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
  signal?: AbortSignal
): Promise<{ text: string } | { folder: string[] }> {
  const { owner, repo } = repository;
  const file = encodedPath(path);
  if (file && !customApi()) {
    const base = `${RAW}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    try {
      const text = await read(`${base}/${encodedPath(ref ?? 'HEAD')}/${file}`, signal);
      return { text: asText(text) };
    } catch (error) {
      // A folder has no raw file. Ask the API before saying that nothing is there.
      if (!(error instanceof GitHubError) || error.status !== 404) throw error;
    }
  }
  const listed = await readGitHubApi(repository, `/contents/${file}`, { ref }, signal);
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
