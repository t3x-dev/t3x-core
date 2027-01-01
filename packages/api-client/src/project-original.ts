import { z } from 'zod';

/** The public project that a copy came from, as long as its owner takes changes from everyone. */
export const ProjectOriginalSchema = z.object({
  /** `owner/name`. */
  name: z.string(),
  /** How many places the copy changed since it was made, without what the original has merged. */
  changes: z.number().int(),
  /** The open pull request that already holds changes of this copy. */
  pull_request: z.number().int().nullable(),
  /** That pull request has everything that the copy changed. */
  up_to_date: z.boolean(),
  /** The newest commit of the branch in the copy, and the commit its changes are counted from. */
  head: z.string(),
  base: z.string(),
  /** The branch in the original that the changes go on. */
  branch: z.string(),
  /** That branch is there already. Otherwise its name is a suggestion. */
  branch_exists: z.boolean(),
});
export type ProjectOriginal = z.infer<typeof ProjectOriginalSchema>;

export const SentChangesSchema = z.object({ name: z.string(), number: z.number().int() });
