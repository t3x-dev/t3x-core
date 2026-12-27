import type { GitHubChange, GitHubFileEdit } from '@t3x-dev/api-client';
import { type AnyDB, claimGitHubChange, recordGitHubChange } from '@t3x-dev/storage';
import { GitHubError } from './github-error';
import { type GitHubCall, withGitHub } from './github-mcp';

type PullRequestChange = Extract<GitHubChange, { type: 'pull_request' }>;

const writeTools = {
  issue: ['issue_write'],
  comment: ['add_issue_comment'],
  pull_request: ['get_file_contents', 'create_branch', 'push_files', 'create_pull_request'],
} as const satisfies Record<GitHubChange['type'], readonly string[]>;

const missing = (error: unknown) =>
  error instanceof GitHubError && error.certain && /not found|404/i.test(error.message);

async function editedFile(
  call: GitHubCall,
  { owner, repo }: PullRequestChange,
  ref: string,
  edit: GitHubFileEdit
) {
  const target = { owner, repo, path: edit.path, ref: `refs/heads/${ref}` };
  if (edit.type === 'create') {
    try {
      const found = await call('get_file_contents', target);
      // A directory listing is a JSON array. Anything else without a file is a near-miss message.
      if (found.file !== undefined || found.text.trimStart().startsWith('['))
        throw new GitHubError(`${edit.path} already exists on ${ref}.`);
    } catch (error) {
      if (!missing(error)) throw error;
    }
    return { path: edit.path, content: edit.content };
  }
  const { file } = await call('get_file_contents', target);
  if (file === undefined) throw new GitHubError(`${edit.path} is not a text file on ${ref}.`);
  const pieces = file.split(edit.find);
  if (pieces.length !== 2)
    throw new GitHubError(
      pieces.length === 1
        ? `The text to change in ${edit.path} is not in ${ref}. The file may have changed.`
        : `The text to change in ${edit.path} appears more than once.`
    );
  return { path: edit.path, content: pieces.join(edit.replace) };
}

/** Builds complete files from the current branch, so an edit never relies on a partial read. */
export function editedFiles(call: GitHubCall, change: PullRequestChange, ref: string) {
  const paths = change.files.map((file) => file.path);
  if (new Set(paths).size !== paths.length)
    throw new GitHubError('Each file can be changed once per pull request.');
  return Promise.all(change.files.map((edit) => editedFile(call, change, ref, edit)));
}

type Step = (call: GitHubCall) => Promise<string>;

function stepsFor(change: GitHubChange): Step[] {
  const { owner, repo } = change;
  const text = async (result: ReturnType<GitHubCall>) => (await result).text;
  if (change.type === 'issue')
    return [
      (call) =>
        text(
          call('issue_write', {
            method: 'create',
            owner,
            repo,
            title: change.title,
            body: change.body,
          })
        ),
    ];
  if (change.type === 'comment')
    return [
      (call) =>
        text(
          call('add_issue_comment', { owner, repo, issue_number: change.number, body: change.body })
        ),
    ];
  const { base, head, title, body } = change;
  const open: Step = (call) =>
    text(call('create_pull_request', { owner, repo, title, body, head, base }));
  if (!change.files.length) return [open];
  return [
    async (call) => {
      // Check every edit before the first write, so a bad one leaves nothing behind.
      await editedFiles(call, change, base);
      return text(call('create_branch', { owner, repo, branch: head, from_branch: base }));
    },
    async (call) => {
      const files = await editedFiles(call, change, head);
      return text(call('push_files', { owner, repo, branch: head, files, message: title }));
    },
    open,
  ];
}

function linkIn(text: string): string | undefined {
  try {
    const value = JSON.parse(text);
    const url = value?.html_url ?? value?.url;
    if (typeof url === 'string' && new URL(url).protocol === 'https:') return url;
  } catch {}
}

/**
 * Runs one saved change after the person's click. Returns null when it is already
 * running, finished, or uncertain, so it can never write the same thing twice.
 */
export async function runGitHubChange(
  db: AnyDB,
  input: { turnHash: string; token: string; change: GitHubChange }
) {
  const claimed = await claimGitHubChange(db, input.turnHash);
  if (!claimed) return null;
  const save = (record: Partial<typeof claimed>) =>
    recordGitHubChange(db, input.turnHash, Object.assign(claimed, record));
  try {
    const steps = stepsFor(input.change);
    const text = await withGitHub(
      { token: input.token, tools: writeTools[input.change.type] },
      async (call) => {
        let last = '';
        for (const [index, step] of steps.entries()) {
          if (index < claimed.completed) continue;
          last = await step(call);
          await save({ completed: index + 1 });
        }
        return last;
      }
    );
    return await save({ state: 'done', url: linkIn(text) });
  } catch (error) {
    if (error instanceof GitHubError && error.certain)
      return save({ state: 'failed', message: error.message });
    return save({
      state: 'unknown',
      message: 'GitHub did not confirm this. Check GitHub before asking for it again.',
    });
  }
}
