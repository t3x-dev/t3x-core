import type { DraftActionActor } from '@t3x-dev/application';
import type { AnyDB } from '@t3x-dev/storage';
import { z } from 'zod';
import { compareVersions, listCommits, readCommit, readContent } from '../repository-reading';
import type { AssistantCapabilities } from './contracts';
import type { ToolContext } from './tool-context';

/** Read what is committed in this project. Commits never change, so nothing here is pinned. */
export function createRepositoryTools(
  db: AnyDB,
  actor: DraftActionActor,
  { capability, prepared, version }: ToolContext
): AssistantCapabilities {
  if (!prepared.input.richMessages) return {};
  const { projectId } = prepared.input;
  const currentBranch = prepared.basis.refName;
  const by = (who?: { kind: string; id: string } | null) =>
    who ? (who.id === actor.id ? 'the user you talk with' : who.kind) : 'unknown';
  const from = z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Leave at 0. Only send the nextFrom of an earlier result to read on.');

  return {
    readCommits: capability(
      'readCommits',
      'Read the saved history. Without a commit, it lists the commits of a branch, newest first, with their message, time and branches of this project. With a commit number, it shows exactly what that commit changed. With a commit and a path, it reads that part as it was then. History is context, not source evidence.',
      z
        .object({
          branch: z.string().trim().min(1).max(200).default(currentBranch),
          commit: z.string().trim().min(1).max(200).optional().describe('A commit number.'),
          path: z.string().max(1000).optional().describe('Only with a commit.'),
          from,
        })
        .strict(),
      async ({ branch, commit, path, from }) => {
        if (commit && path !== undefined)
          return {
            ...version,
            commit,
            ...(await readContent(db, projectId, { at: commit, path, from })),
          };
        return {
          ...version,
          ...(commit
            ? await readCommit(db, projectId, { commit, from, by })
            : await listCommits(db, projectId, { branch, from, by })),
        };
      }
    ),
    compareVersions: capability(
      'compareVersions',
      'Show the values that differ between two saved versions, each a branch name or a commit number. Two branches compare like a pull request: what "to" adds to "from". Only committed changes count, never the Draft.',
      z
        .object({
          from: z.string().trim().min(1).max(200).default('main'),
          to: z.string().trim().min(1).max(200).default(currentBranch),
          skip: from,
        })
        .strict(),
      async ({ from, to, skip }) => ({
        ...version,
        ...(await compareVersions(db, projectId, { from, to, skip })),
      })
    ),
  };
}
