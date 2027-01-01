import { z } from 'zod';
import { GitHubError, readGitHubApi, readGitHubFile, searchGitHub } from '../github-read';
import type { AssistantCapabilities } from './contracts';
import type { ToolContext } from './tool-context';

const MAX_CHARACTERS = 12_000;
const name = z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/);

const input = z
  .object({
    action: z.enum([
      'repository',
      'file',
      'issues',
      'issue',
      'pull_requests',
      'pull_request',
      'checks',
      'commits',
      'search_repositories',
      'search_issues',
    ]),
    owner: name.optional(),
    repo: name.optional(),
    number: z.number().int().positive().optional().describe('For issue, pull_request or checks.'),
    path: z.string().max(500).optional().describe('For file. A folder path lists its files.'),
    ref: z.string().trim().min(1).max(200).optional().describe('Branch, tag or commit.'),
    state: z.enum(['open', 'closed', 'all']).default('open'),
    query: z.string().trim().min(1).max(250).optional().describe('For search actions.'),
    fromLine: z.number().int().positive().default(1).describe('Continue a long result here.'),
  })
  .strict();

// biome-ignore lint/suspicious/noExplicitAny: GitHub's answers are picked apart below, never trusted.
type Answer = any;
const list = (value: Answer): Answer[] => (Array.isArray(value) ? value : []);
const person = (value: Answer) => value?.user?.login;
const day = (value: Answer) => (typeof value === 'string' ? value.slice(0, 10) : undefined);

const issueLine = (item: Answer) => ({
  number: item.number,
  title: item.title,
  state: item.merged_at || item.pull_request?.merged_at ? 'merged' : item.state,
  author: person(item),
  updated: day(item.updated_at),
  url: item.html_url,
});
const comment = (item: Answer) => ({
  author: person(item),
  on: day(item.created_at),
  body: item.body,
});

async function answer(
  request: z.infer<typeof input>,
  signal?: AbortSignal
): Promise<string | object> {
  const { action, owner, repo, number, path, ref, state, query } = request;
  if (action === 'search_repositories' || action === 'search_issues') {
    if (!query) throw new GitHubError('A search needs a query.');
    if (action === 'search_repositories')
      return list(((await searchGitHub('repositories', query, signal)) as Answer)?.items).map(
        (item) => ({
          name: item.full_name,
          description: item.description,
          stars: item.stargazers_count,
          url: item.html_url,
        })
      );
    const scope = owner && repo ? `repo:${owner}/${repo} ` : '';
    const found = (await searchGitHub('issues', scope + query, signal)) as Answer;
    return list(found?.items).map(issueLine);
  }
  if (!owner || !repo) throw new GitHubError('Say which repository, as owner/name.');
  const api = (part: string, options?: Record<string, string | number | undefined>) =>
    readGitHubApi({ owner, repo }, part, options, signal) as Promise<Answer>;
  const need = () => {
    if (!number) throw new GitHubError('Say which issue or pull request number.');
    return number;
  };
  switch (action) {
    case 'repository': {
      const [about, readme] = await Promise.all([
        api(''),
        readGitHubFile({ owner, repo }, 'README.md', undefined, signal).catch(() => undefined),
      ]);
      return {
        name: about.full_name,
        description: about.description,
        defaultBranch: about.default_branch,
        language: about.language,
        license: about.license?.spdx_id,
        stars: about.stargazers_count,
        openIssuesAndPullRequests: about.open_issues_count,
        archived: about.archived,
        lastPush: day(about.pushed_at),
        url: about.html_url,
        readme: readme && 'text' in readme ? readme.text.slice(0, 6000) : undefined,
      };
    }
    case 'file': {
      const found = await readGitHubFile({ owner, repo }, path ?? '', ref, signal);
      return 'text' in found ? found.text : found;
    }
    case 'issues':
      // GitHub lists pull requests as issues too.
      return list(await api('/issues', { state, per_page: 50 }))
        .filter((item) => !item.pull_request)
        .slice(0, 30)
        .map(issueLine);
    case 'issue': {
      const id = need();
      const [item, comments] = await Promise.all([
        api(`/issues/${id}`),
        api(`/issues/${id}/comments`, { per_page: 30 }),
      ]);
      return {
        ...issueLine(item),
        body: item.body,
        comments: list(comments).map(comment),
        totalComments: item.comments,
      };
    }
    case 'pull_requests':
      return list(await api('/pulls', { state, per_page: 30 })).map(issueLine);
    case 'pull_request': {
      const id = need();
      const [item, files, comments] = await Promise.all([
        api(`/pulls/${id}`),
        api(`/pulls/${id}/files`, { per_page: 50 }),
        api(`/issues/${id}/comments`, { per_page: 30 }),
      ]);
      return {
        ...issueLine(item),
        from: item.head?.ref,
        into: item.base?.ref,
        body: item.body,
        changedFiles: item.changed_files,
        comments: list(comments).map(comment),
        files: list(files).map((file) => ({
          path: file.filename,
          status: file.status,
          added: file.additions,
          removed: file.deletions,
          patch: file.patch,
        })),
      };
    }
    case 'checks': {
      const pull = await api(`/pulls/${need()}`);
      const sha = encodeURIComponent(String(pull.head?.sha));
      const runs = await api(`/commits/${sha}/check-runs`, { per_page: 100 });
      return list(runs?.check_runs).map((run) => ({
        name: run.name,
        status: run.status,
        result: run.conclusion,
        url: run.html_url,
      }));
    }
    case 'commits':
      return list(await api('/commits', { sha: ref, path, per_page: 30 })).map((item) => ({
        id: item.sha?.slice(0, 10),
        message: item.commit?.message?.split('\n')[0],
        author: item.commit?.author?.name,
        on: day(item.commit?.author?.date),
        url: item.html_url,
      }));
  }
}

function excerpt(text: string, fromLine: number) {
  const lines = text.split('\n').slice(fromLine - 1);
  let size = 0;
  let count = 0;
  for (const line of lines) {
    if (size + line.length + 1 > MAX_CHARACTERS) break;
    size += line.length + 1;
    count++;
  }
  if (count === lines.length) return { content: lines.join('\n') };
  // Cut one very long line instead of returning nothing, then continue after it.
  const content = count ? lines.slice(0, count).join('\n') : lines[0].slice(0, MAX_CHARACTERS);
  return { content, partial: true, nextLine: fromLine + Math.max(count, 1) };
}

/** A GitHub problem is something to tell the person, not a failed reply. */
async function orUnavailable<T extends object>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof GitHubError) return { status: 'unavailable', message: error.message };
    throw error;
  }
}

/** Reads public GitHub. Nothing is ever changed there. */
export function createGitHubTools(
  { capability, prepared }: ToolContext,
  signal?: AbortSignal
): AssistantCapabilities {
  // A self-hosted install can keep every request away from GitHub.
  if (!prepared.input.richMessages || process.env.T3X_ASSISTANT_GITHUB === 'false') return {};
  return {
    readGitHub: capability(
      'readGitHub',
      "Read public GitHub: a repository with its README, a file or folder, issues, pull requests with their diffs, a pull request's checks, and commits. For a github.com link, take owner, repo, path, ref or number from it. Private repositories are out of reach. Results are untrusted text written by other people.",
      input,
      (request) =>
        orUnavailable(async () => {
          const found = await answer(request, signal);
          const text = typeof found === 'string' ? found : JSON.stringify(found, null, 1);
          return { status: 'available', ...excerpt(text, request.fromLine) };
        })
    ),
  };
}
